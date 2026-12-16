import fs from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { createSettingsStore } from "../../lib/settings.mjs";
import { createActions } from "../../lib/actions.mjs";
import { startNativeHost } from "../../lib/cdp.mjs";
import { startWebUi } from "../../lib/web-ui.mjs";
import { agentRoot, bridgeFile, pluginData, settingsFile } from "../../lib/runtime-paths.mjs";
import { mountNative } from "../../ui/native.js";
import { mountPanel } from "../../ui/panel.js";
import { mountNavigation } from "../../ui/navigation.js";
import { mountClientFonts } from "../../ui/client-fonts.js";
import { mountFontWidgets } from "../../ui/font-widgets.js";

const preview = process.argv.includes("--preview");
const data = process.env.SCIFACET_DATA_DIR ?? (preview ? path.resolve("data", "preview") : pluginData);
const localToken = randomBytes(32).toString("hex");
const webToken = preview ? localToken : "";
const requestedPort = 0;

const store = createSettingsStore(settingsFile(data));
const actions = createActions(store);
const ui = (name) => fs.readFileSync(new URL("../../ui/" + name, import.meta.url), "utf8");
const source = (owner) => "(" + mountNative.toString() + ")({owner:" + JSON.stringify(owner) + ",css:" + JSON.stringify(ui("panel.css") + "\n" + ui("native.css"))
  + ",panelCss:" + JSON.stringify(ui("panel.css")) + ",template:" + JSON.stringify(ui("panel.html"))
  + ",mountPanel:(" + mountPanel.toString() + "),mountClientFonts:(" + mountClientFonts.toString() + ")})";
const host = startNativeHost({ actions, source, navigationSource: "(" + mountNavigation.toString() + ")((" + mountFontWidgets.toString() + "))" });
let web;
let quitting = false;
const descriptor = bridgeFile(data);

async function stop() {
  if (quitting) return;
  quitting = true;
  try {
    if (JSON.parse(fs.readFileSync(descriptor, "utf8")).pid === process.pid) fs.rmSync(descriptor, { force: true });
  } catch {}
  await Promise.allSettled([host.stop(), web?.close()]);
}

for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => { void stop().then(() => process.exit(0)); });
try {
  web = await startWebUi({ port: requestedPort, token: webToken, localToken, homeDir: agentRoot, host, actions, servePanel: preview });
  fs.mkdirSync(data, { recursive: true });
  const temporary = descriptor + "." + process.pid;
  try {
    fs.writeFileSync(temporary, JSON.stringify({ port: web.port, pid: process.pid, token: localToken }) + "\n", { mode: 0o600, flag: "wx" });
    fs.renameSync(temporary, descriptor);
  } finally { fs.rmSync(temporary, { force: true }); }
  console.log("ChatFacet Sidecar 已启动" + (preview ? "（开发预览）" : ""));
} catch (error) {
  await stop();
  throw error;
}
