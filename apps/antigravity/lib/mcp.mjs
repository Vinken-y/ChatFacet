import fs from "node:fs";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { bridgeFile } from "./runtime-paths.mjs";

const server = new McpServer({ name: "scifacet-native", version: "0.4.9" });
const result = (text) => ({ content: [{ type: "text", text }] });

async function call(method, data) {
  let info;
  try {
    info = JSON.parse(fs.readFileSync(bridgeFile(), "utf8"));
    if (!Number.isInteger(info.port) || info.port < 1 || info.port > 65535 || !/^[a-f0-9]{64}$/.test(info.token)) throw new Error();
    process.kill(info.pid, 0);
  } catch { throw new Error("ChatFacet Sidecar 尚未在 Antigravity 中启动"); }
  let response;
  try {
    response = await fetch("http://127.0.0.1:" + info.port + "/api/" + method, {
      method: "POST",
      headers: { "content-type": "application/json", "x-scifacet-local-token": info.token },
      body: JSON.stringify(data),
      signal: AbortSignal.timeout(20_000),
      redirect: "error"
    });
  } catch { throw new Error("无法连接 ChatFacet Sidecar"); }
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.error || "ChatFacet 操作失败");
  return payload;
}

server.registerTool("scifacet_open", {
  title: "打开 ChatFacet",
  description: "在 AGY 原生窗口打开 ChatFacet 的设置页。"
}, async () => {
  await call("openPanel", {});
  return result("已打开 ChatFacet");
});

server.registerTool("scifacet_toggle_selection", {
  title: "切换 ChatFacet 划词工具",
  description: "切换 AGY 划词工具。开启时启用 Word 复制，关闭时同时关闭 Word 复制和 NextAI 翻译。",
  inputSchema: { enabled: z.boolean().optional() }
}, async (input) => {
  const state = await call("toggleSelection", input);
  return result(state.enabled ? "划词工具已开启" : "划词工具已关闭");
});

await server.connect(new StdioServerTransport());
