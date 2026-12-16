import { mountPanel } from "./panel.js";

async function api(method, data = {}) {
  const options = { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(data) };
  const sidecar = globalThis.sidecar;
  const request = sidecar?.fetch
    ? sidecar.fetch("/api/" + method, options)
    : fetch("/api/" + method, { ...options, headers: { ...options.headers, "x-sidecar-token": new URLSearchParams(location.search).get("token") || "" } });
  const response = await request;
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "ChatFacet 操作失败");
  return result;
}

const panel = mountPanel(document, api);
const runtime = document.querySelector("[data-runtime]");
async function poll() {
  try {
    const value = await api("runtimeStatus");
    runtime.textContent = value.windows
      ? "已连接 AGY 聊天界面"
      : ({ "waiting-debugger": "等待 AGY 本机调试接口", "unverified-debugger": "AGY 本机调试接口验证失败", "waiting-window": "等待 AGY 主窗口" }[value.diagnostic] || "正在连接 AGY 聊天界面");
  } catch { runtime.textContent = "ChatFacet 后台暂时不可用"; }
}
void panel.ready;
void poll();
const timer = setInterval(poll, 3200);
window.addEventListener("pagehide", () => clearInterval(timer), { once: true });
