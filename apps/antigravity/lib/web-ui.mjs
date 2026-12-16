import { createServer } from "node:http";
import { timingSafeEqual } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const text = (name) => fs.readFileSync(new URL("../ui/" + name, import.meta.url), "utf8");

function authorized(secret, provided) {
  const expected = Buffer.from(secret || "");
  const actual = Buffer.from(typeof provided === "string" ? provided : "");
  return expected.length > 0 && expected.length === actual.length && timingSafeEqual(expected, actual);
}

async function readBody(request) {
  const max = 2_000_000;
  let size = 0;
  const buffers = [];
  for await (const bytes of request) {
    size += bytes.length;
    if (size > max) throw new Error("内容超出处理上限");
    buffers.push(bytes);
  }
  const value = JSON.parse(Buffer.concat(buffers).toString("utf8") || "{}");
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("请求格式无效");
  return value;
}

export async function startWebUi({ port, token, localToken, homeDir, host, actions, servePanel = true }) {
  const preloadFile = path.join(process.env.ANTIGRAVITY_APP_DATA_DIR || homeDir, "lib", "node_modules", "sidecar_sdk", "preload.js");
  const preload = fs.existsSync(preloadFile) ? fs.readFileSync(preloadFile, "utf8") : "";
  const template = text("panel.html");
  const css = text("panel.css");
  const sources = new Map([
    ["/", ["text/html", '<!doctype html><html lang="zh-CN" data-scifacet-document><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ChatFacet</title><link rel="stylesheet" href="/panel.css"><script src="/preload.js"></script><script type="module" src="/sidecar.js"></script></head><body><output data-runtime aria-live="polite" style="display:block;padding:8px 16px 0;font:12px Segoe UI,sans-serif"></output>' + template + '</body></html>']],
    ["/panel.css", ["text/css", css]],
    ["/panel.js", ["application/javascript", text("panel.js")]],
    ["/sidecar.js", ["application/javascript", text("sidecar.js")]],
    ["/preload.js", ["application/javascript", preload]]
  ]);
  const operations = {
    runtimeStatus: () => host.status(),
    settings: () => actions.settings(),
    updateSettings: (data) => {
      const saved = actions.updateSettings(data);
      host.publish();
      return saved;
    },
    nextaiStatus: () => actions.nextaiStatus(),
    localFonts: () => actions.localFonts(),
    openPanel: () => host.openPanel(),
    toggleSelection: (data) => {
      const current = actions.settings();
      const enable = typeof data.enabled === "boolean" ? data.enabled : !(current.wordCopyEnabled || current.translateEnabled);
      const saved = actions.updateSettings(enable ? { wordCopyEnabled: true } : { wordCopyEnabled: false, translateEnabled: false });
      host.publish();
      return { enabled: saved.wordCopyEnabled || saved.translateEnabled };
    }
  };
  const internalOnly = new Set(["openPanel", "toggleSelection"]);
  let active = 0;
  const server = createServer(async (request, response) => {
    const send = (status, type, value) => {
      response.writeHead(status, {
        "content-type": type + "; charset=utf-8",
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
        "referrer-policy": "no-referrer"
      });
      response.end(value);
    };
    const json = (status, value) => send(status, "application/json", JSON.stringify(value));
    let address;
    try { address = new URL(request.url, "http://127.0.0.1"); }
    catch { return json(400, { error: "请求地址无效" }); }
    if (servePanel && request.method === "GET" && sources.has(address.pathname)) return send(200, ...sources.get(address.pathname));
    const method = address.pathname.startsWith("/api/") ? address.pathname.slice(5) : "";
    if (request.method !== "POST" || !Object.hasOwn(operations, method)) return json(404, { error: "没有这个操作" });
    const local = authorized(localToken, request.headers["x-scifacet-local-token"]);
    const sidecar = authorized(token, request.headers["x-sidecar-token"]);
    if ((!local && !sidecar) || (internalOnly.has(method) && !local)) return json(401, { error: "ChatFacet 校验失败" });
    if (active >= 8) return json(429, { error: "ChatFacet 正在处理其他操作" });
    ++active;
    try { return json(200, await operations[method](await readBody(request))); }
    catch (error) { return json(400, { error: error.message || "操作失败" }); }
    finally { --active; }
  });
  server.requestTimeout = 30_000;
  server.headersTimeout = 10_000;
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", resolve);
  });
  return {
    port: server.address().port,
    close: () => new Promise((resolve) => {
      server.close(resolve);
      server.closeAllConnections();
    })
  };
}
