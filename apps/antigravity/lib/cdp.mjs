import fs from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const run = promisify(execFile);
const loopback = new Set(["127.0.0.1", "localhost", "[::1]"]);
const route = /^\/(?:$|c\/[\w-]+\/?$|(?:customizations|automations|scifacet|powertools|settings)(?:\/|$))/;
const binding = "scifacetNativeRpc";
const timeout = 5000;

export function verifiedTargets(rows, port) {
  return rows.filter((target) => {
    try {
      const page = new URL(target.url);
      const socket = new URL(target.webSocketDebuggerUrl);
      // AGY 2.40 serves its desktop UI over loopback HTTP on a dynamic port.
      const supported = page.protocol === "https:" || (page.protocol === "http:" && !!page.port);
      return target.type === "page" && supported && loopback.has(page.hostname) &&
        !page.username && !page.password && !socket.username && !socket.password &&
        route.test(page.pathname) && socket.protocol === "ws:" && socket.hostname === "127.0.0.1" &&
        Number(socket.port) === port && socket.pathname.startsWith("/devtools/page/");
    } catch {
      return false;
    }
  });
}

function connect(url, event, disconnect) {
  const socket = new WebSocket(url);
  const pending = new Map();
  let id = 0;
  socket.addEventListener("message", (message) => {
    let packet;
    try { packet = JSON.parse(message.data); } catch { return; }
    if (packet.id) {
      const waiter = pending.get(packet.id);
      if (!waiter) return;
      pending.delete(packet.id);
      clearTimeout(waiter.timer);
      if (packet.error) waiter.reject(new Error(packet.error.message));
      else waiter.resolve(packet.result);
    } else {
      event(packet);
    }
  });
  socket.addEventListener("close", () => {
    for (const waiter of pending.values()) {
      clearTimeout(waiter.timer);
      waiter.reject(new Error("调试连接已关闭"));
    }
    pending.clear();
    disconnect();
  }, { once: true });
  const ready = new Promise((resolve, reject) => {
    const timer = setTimeout(() => { socket.close(); reject(new Error("调试连接超时")); }, timeout);
    socket.addEventListener("open", () => { clearTimeout(timer); resolve(); }, { once: true });
    socket.addEventListener("error", () => { clearTimeout(timer); reject(new Error("调试连接失败")); }, { once: true });
  });
  return {
    ready,
    close: () => socket.close(),
    async send(method, params = {}) {
      await ready;
      if (socket.readyState !== WebSocket.OPEN) throw new Error("调试连接已关闭");
      return new Promise((resolve, reject) => {
        const requestId = ++id;
        const timer = setTimeout(() => {
          pending.delete(requestId);
          reject(new Error("调试命令超时"));
        }, timeout);
        pending.set(requestId, { resolve, reject, timer });
        try { socket.send(JSON.stringify({ id: requestId, method, params })); }
        catch (error) {
          clearTimeout(timer);
          pending.delete(requestId);
          reject(error);
        }
      });
    }
  };
}

function getPort(file) {
  try {
    const line = fs.readFileSync(file, "utf8").split(/\r?\n/, 1)[0];
    const port = Number(line);
    return /^\d+$/.test(line) && port > 0 && port <= 65535 ? port : 0;
  } catch {
    return 0;
  }
}

async function confirmOwner(port) {
  if (process.platform !== "win32") return false;
  const script = [
    "$rows=@(Get-NetTCPConnection -State Listen -LocalPort " + port + " -ErrorAction SilentlyContinue)",
    "if($rows.Count -ne 1 -or $rows[0].LocalAddress -ne '127.0.0.1'){exit 1}",
    "$owner=Get-Process -Id $rows[0].OwningProcess -ErrorAction SilentlyContinue",
    "if($owner.ProcessName -ne 'Antigravity'){exit 1}"
  ].join("\n");
  try {
    await run("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], { windowsHide: true, timeout: 6500 });
    return true;
  } catch {
    return false;
  }
}

export function startNativeHost({ actions, source, navigationSource, portFile, interval = 2400 }) {
  const file = portFile ?? process.env.SCIFACET_CDP_PORT_FILE ?? path.join(process.env.APPDATA || "", "Antigravity", "DevToolsActivePort");
  const clients = new Map();
  const worldName = "scifacet-native-" + randomBytes(12).toString("hex");
  let stopped = false;
  let timer;
  let currentProbe;
  let owner = { port: 0, expires: 0 };
  let diagnostic = "waiting-debugger";
  const status = () => ({
    diagnostic,
    windows: [...clients.values()].filter((client) => client.contexts.size > 0).length
  });

  function attach(target) {
    const contexts = new Set();
    const rendererWorlds = new Map();
    const work = new Map();
    let mounted = false;
    const client = {
      contexts,
      async sendTo(contextId, payload) {
        return socket.send("Runtime.evaluate", {
          contextId,
          expression: "globalThis.__scifacetDeliver?.(" + JSON.stringify(payload) + ")",
          returnByValue: true
        });
      },
      update() {
        for (const contextId of contexts) {
          void client.sendTo(contextId, { event: "settings", data: actions.settings() }).catch(() => {});
        }
      },
      async close() {
        for (const controller of work.values()) controller.abort();
        await Promise.allSettled([...contexts].map((contextId) => socket.send("Runtime.evaluate", {
          contextId, expression: "globalThis.__scifacetDispose?.()"
        })));
        if (client.ownsNavigation) await socket.send("Runtime.evaluate", {
          expression: "globalThis.__scifacetNavigationDispose?.()", awaitPromise: true
        }).catch(() => {});
        socket.close();
      }
    };

    function endContext(contextId) {
      contexts.delete(contextId);
      for (const [key, controller] of work) {
        if (key.startsWith(contextId + ":")) { controller.abort(); work.delete(key); }
      }
    }

    async function dispatch(contextId, message) {
      if (!message || typeof message.id !== "number" || typeof message.method !== "string") return;
      const key = contextId + ":" + message.id;
      if (message.method === "cancel") {
        work.get(contextId + ":" + message.data?.id)?.abort();
        return;
      }
      const post = (event, data) => client.sendTo(contextId, { id: message.id, event, data }).catch(() => {});
      if (message.method === "heartbeat") { await post("done", {}); return; }
      const allowed = new Set(["settings", "updateSettings", "nextaiStatus", "localFonts", "selectionToWord", "copyText", "translate"]);
      if (!allowed.has(message.method) || work.has(key) || work.size >= 8) return;
      const controller = new AbortController();
      work.set(key, controller);
      try {
        if (message.method === "translate") {
          await actions.translate(message.data, (event, data) => { void post(event, data); }, controller.signal);
          if (!controller.signal.aborted) await post("done", {});
        } else {
          const result = await actions[message.method](message.data);
          if (message.method === "updateSettings") publish();
          await post("done", result);
        }
      } catch (error) {
        if (!controller.signal.aborted) await post("error", error.message || "ChatFacet 无法完成操作");
      } finally {
        work.delete(key);
      }
    }

    let mainFrame;
    const socket = connect(target.webSocketDebuggerUrl, ({ method, params }) => {
      if (method === "Runtime.executionContextCreated" && params.context.auxData?.frameId === mainFrame) {
        if (/^scifacet-native-[a-f0-9]{24}$/.test(params.context.name)) {
          rendererWorlds.set(params.context.id, params.context.name);
        }
        if (params.context.name === worldName) contexts.add(params.context.id);
      }
      if (method === "Runtime.executionContextsCleared") {
        for (const contextId of contexts) endContext(contextId);
        rendererWorlds.clear();
        if (mounted) socket.close();
      }
      if (method === "Runtime.executionContextDestroyed") {
        const wasMounted = mounted && contexts.has(params.executionContextId);
        rendererWorlds.delete(params.executionContextId);
        endContext(params.executionContextId);
        if (wasMounted) socket.close();
      }
      if (method === "Runtime.bindingCalled" && params.name === binding && contexts.has(params.executionContextId) &&
          params.payload.length <= 3_000_000) {
        let message;
        try { message = JSON.parse(params.payload); } catch { return; }
        void dispatch(params.executionContextId, message);
      }
    }, () => {
      for (const controller of work.values()) controller.abort();
      if (clients.get(target.id) === client) clients.delete(target.id);
    });

    clients.set(target.id, client);
    return (async () => {
      try {
        const tree = await socket.send("Page.getFrameTree");
        mainFrame = tree.frameTree.frame.id;
        const origin = JSON.stringify(new URL(target.url).origin);
        const scope = (script) => "if (window.top === window && location.origin === " + origin + ") {" + script + "}";
        const inspection = await socket.send("Runtime.evaluate", {
          expression: scope(`(() => {
            if (typeof window.extensions !== "object" || typeof window.electronNative !== "object") return null;
            const host = document.querySelector('#scifacet-native-ui[data-scifacet-live=true]');
            return { occupied: !!host, owner: host?.dataset.scifacetOwner, heartbeat: Number(host?.dataset.scifacetHeartbeat || 0) };
          })()`),
          returnByValue: true
        });
        const state = inspection.result.value;
        if (!state) throw new Error("目标已离开 Antigravity 主界面");
        if (state.occupied && Date.now() - state.heartbeat < 20_000) {
          await client.close();
          return;
        }
        await socket.send("Runtime.enable");
        if (state.occupied) {
          const generations = [...rendererWorlds].filter(([, name]) => !state.owner || name === state.owner);
          for (const [contextId] of generations) {
            await socket.send("Runtime.evaluate", {
              contextId, expression: scope("globalThis.__scifacetDispose?.()"), returnByValue: true
            }).catch(() => {});
          }
          const remaining = await socket.send("Runtime.evaluate", {
            expression: scope("Boolean(document.querySelector('#scifacet-native-ui[data-scifacet-live=true]'))"), returnByValue: true
          });
          if (remaining.result.value !== false) { await client.close(); return; }
          await socket.send("Runtime.evaluate", {
            expression: scope("globalThis.__scifacetNavigationDispose?.()"), awaitPromise: true
          }).catch(() => {});
        }
        await socket.send("Runtime.addBinding", { name: binding, executionContextName: worldName });
        const navigationResult = await socket.send("Runtime.evaluate", { expression: scope(navigationSource), returnByValue: true });
        if (navigationResult.exceptionDetails) throw new Error("ChatFacet 导航无法挂载");
        client.ownsNavigation = true;
        const frame = await socket.send("Page.createIsolatedWorld", { frameId: mainFrame, worldName });
        contexts.add(frame.executionContextId);
        const result = await socket.send("Runtime.evaluate", { contextId: frame.executionContextId, expression: scope(source(worldName)), returnByValue: true });
        if (result.exceptionDetails) throw new Error("界面增强无法挂载");
        mounted = true;
        diagnostic = "connected";
      } catch (error) {
        diagnostic = "attach-failed";
        console.warn("ChatFacet 挂载失败", error.message);
        await client.close();
        if (clients.get(target.id) === client) clients.delete(target.id);
      }
    })();
  }

  function publish() {
    for (const client of clients.values()) client.update();
  }

  async function discover() {
    const port = getPort(file);
    if (!port) { diagnostic = "waiting-debugger"; return; }
    if (owner.port !== port || owner.expires < Date.now()) {
      if (!await confirmOwner(port)) { diagnostic = "unverified-debugger"; return; }
      owner = { port, expires: Date.now() + 60_000 };
    }
    try {
      const response = await fetch("http://127.0.0.1:" + port + "/json/list", { signal: AbortSignal.timeout(4000) });
      if (!response.ok) throw new Error("调试端点不可访问");
      const targets = verifiedTargets(await response.json(), port);
      if (stopped) return;
      const targetIds = new Set(targets.map((target) => target.id));
      await Promise.allSettled([...clients].filter(([id]) => !targetIds.has(id)).map(async ([id, client]) => {
        clients.delete(id);
        await client.close();
      }));
      diagnostic = clients.size ? "connected" : "waiting-window";
      await Promise.allSettled(targets.filter((target) => !clients.has(target.id)).map(attach));
    } catch {
      diagnostic = "waiting-debugger";
    }
  }

  function tick() {
    if (stopped) return;
    currentProbe = discover().catch(() => { diagnostic = "waiting-debugger"; }).finally(() => {
      if (!stopped) timer = setTimeout(tick, interval);
    });
  }

  tick();
  return {
    status,
    publish,
    async openPanel() {
      const windows = [...clients.values()].flatMap((client) => [...client.contexts].map((id) => [client, id]));
      if (!windows.length) throw new Error("请先打开 AGY 的会话窗口");
      let pair = windows[0];
      for (const item of windows) {
        const response = await item[0].sendTo(item[1], { event: "focused" }).catch(() => null);
        if (response?.result?.value === true) { pair = item; break; }
      }
      const response = await pair[0].sendTo(pair[1], { event: "openPanel" });
      if (response.result?.value !== true) throw new Error("无法打开 ChatFacet，当前窗口没有就绪");
      for (let attempt = 0; attempt < 12; ++attempt) {
        const probe = await pair[0].sendTo(pair[1], { event: "pageOpen" }).catch(() => null);
        if (probe?.result?.value === true) return { opened: true };
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      throw new Error("当前 AGY 版本的原生导航无法打开 ChatFacet");
    },
    async stop() {
      stopped = true;
      clearTimeout(timer);
      await currentProbe;
      await Promise.allSettled([...clients.values()].map((client) => client.close()));
      clients.clear();
    }
  };
}
