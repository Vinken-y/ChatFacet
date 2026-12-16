import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createServer } from "node:http";
import { JSDOM } from "jsdom";
import { createSettingsStore } from "../lib/settings.mjs";
import { createActions } from "../lib/actions.mjs";
import { startWebUi } from "../lib/web-ui.mjs";
import { verifiedTargets } from "../lib/cdp.mjs";
import { mountPanel } from "../ui/panel.js";
import { mountNative } from "../ui/native.js";
import { mountNavigation } from "../ui/navigation.js";
import { buildCfHtmlBytes, extractCfHtmlFragment, nativeClipboardChunks } from "../core/win-clipboard.mjs";

test("native writer preserves CF_HTML offsets, Unicode and sequence checks", () => {
  const text = "溶液 🧪 H₂O\nD₀";
  const fragment = "<p>溶液 🧪 H<sub>2</sub>O <math><mi>D</mi></math></p>";
  const rich = buildCfHtmlBytes(fragment);
  const [header, plain, html] = nativeClipboardChunks(text, rich, 0);
  assert.deepEqual([0, 4, 8, 12].map(i => header.readUInt32LE(i)), [text.length * 2, rich.length, 1, 0]);
  assert.equal(plain.toString("utf16le"), text);
  assert.equal(extractCfHtmlFragment(html.toString("utf8")), fragment);
  const [plainHeader] = nativeClipboardChunks(text, Buffer.alloc(0));
  assert.equal(plainHeader.readUInt32LE(4), 0);
  assert.equal(plainHeader.readUInt32LE(8), 0);
});

test("streaming replies skip sidebar queries but route changes and remounts work", async () => {
  const dom = new JSDOM('<nav data-testid="sidebar-navigation-items"><a href="/customizations"></a></nav><article></article>',
    { url: "https://127.0.0.1/c/qa", runScripts: "outside-only" });
  const { window } = dom;
  const { document } = window;
  const flush = () => new Promise(resolve => window.setTimeout(resolve, 0));
  try {
    const parent = { children: [], addChildren(children) { this.children = children; } };
    const router = { routesById: { "/manager-layout/manager-landing-layout": parent }, options: {},
      update() {}, navigate() {}, buildRouteTree() {} };
    window.React = {};
    window.createFileRoute = () => route => route;
    document.querySelector("a").__reactFiber$test = { tag: 10, memoizedProps: { value: router } };
    let scans = 0;
    const query = document.querySelector.bind(document);
    document.querySelector = selector => { if (selector.includes("sidebar-navigation-items")) scans++; return query(selector); };
    window.eval("(" + mountNavigation.toString() + ")()");
    await flush();
    const entry = document.getElementById("scifacet-native-entry");
    assert.ok(entry);
    const before = scans;
    for (let i = 0; i < 5; ++i) { query("article").append("text"); await flush(); }
    assert.equal(scans, before);
    window.history.pushState({}, "", "/scifacet");
    query("article").replaceChildren();
    await flush();
    assert.equal(entry.getAttribute("aria-current"), "page");
    entry.remove();
    await flush();
    assert.ok(document.getElementById("scifacet-native-entry"));
    window.history.pushState({}, "", "/c/qa");
    await window.__scifacetNavigationDispose();
    assert.equal(parent.children.length, 0);
  } finally { window.close(); }
});

const fixture = '<span class="katex"><span class="katex-mathml"><math xmlns="http://www.w3.org/1998/Math/MathML"><semantics><mrow><msub><mi>D</mi><mn>0</mn></msub></mrow><annotation encoding="application/x-tex">D_0</annotation></semantics></math></span><span class="katex-html" aria-hidden="true">D0</span></span>';
const paths = (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "scifacet-test-"));
  // Test artifacts stay under the temporary directory for inspection.
  return dir;
};

test("new installs start off, persist all supported settings and reject invalid patches", (t) => {
  const file = path.join(paths(t), "settings.json");
  const store = createSettingsStore(file);
  assert.equal(store.get().wordCopyEnabled, false);
  assert.equal(store.get().translateEnabled, false);
  assert.equal(store.get().replyBoldColorEnabled, false);
  store.save({ translateEnabled: true, wordCopyEnabled: true, translateDefaultMode: "analyze",
    translateTargetLang: "fr", translateAutoPin: true, translateShowSource: false, translateCardWidth: 475, translateFontSize: 16,
    removeBoldFormatting: false, matchWordFormatting: false, replyBoldColorEnabled: true, replyBoldColor: "#3344aa" });
  assert.deepEqual(createSettingsStore(file).get(), store.get());
  for (const bad of [{ translateDefaultMode: "invalid" }, { translateFontSize: 32 }, { invalid: true }, { showCopyLatex: true }, { fontSize: NaN }, { replyBoldColor: "#112233; color:red" }]) {
    assert.throws(() => store.save(bad), /设置值无效/);
  }
  assert.deepEqual(createSettingsStore(file).get(), store.get());
  store.save({ replyBoldColor: "accent" });
  assert.equal(createSettingsStore(file).get().replyBoldColor, "accent");
  const anchor = { left: 142, top: 64 };
  store.save({ translateAutoPin: true, translatePinnedPosition: anchor });
  assert.deepEqual(createSettingsStore(file).get().translatePinnedPosition, anchor);
  assert.throws(() => store.save({ translatePinnedPosition: { left: 12, top: Infinity } }), /设置值无效/);
  store.save({ translateAutoPin: false });
  assert.equal(createSettingsStore(file).get().translatePinnedPosition, null);
});

test("Word copy preserves quoted inline equations, standalone equations and scientific subscripts", async (t) => {
  const store = createSettingsStore(path.join(paths(t), "settings.json"));
  const written = [];
  const actions = createActions(store, {
    writeClipboard: async (result) => written.push(result)
  });
  await assert.rejects(actions.selectionToWord({ html: fixture, text: "D_0" }), /已关闭/);
  store.save({ wordCopyEnabled: true, replyBoldColorEnabled: true, replyBoldColor: "#3344aa" });
  assert.equal((await actions.selectionToWord({ html: "<blockquote>Goes to " + fixture + " and H₂O.</blockquote>", text: "Goes to D0" })).mathmlCount, 1);
  assert.equal((await actions.selectionToWord({ html: fixture, text: "D_0" })).mathmlCount, 1);
  assert.match(written[0].html, /<sub>/i);
  assert.doesNotMatch(written[0].html, /#3344aa|rgb\(51,\s*68,\s*170\)/i);
  assert.equal(actions.markdownToWord, undefined);
  assert.equal(actions.clipboardToWord, undefined);
});

test("all four NextAI modes use configured provider and propagate streamed chunks", async (t) => {
  const dir = paths(t);
  const config = path.join(dir, "nextai.json");
  const seen = [];
  const fixtureServer = createServer(async (req, res) => {
    let body = "";
    for await (const bytes of req) body += bytes;
    seen.push({ path: req.url, auth: req.headers.authorization, ...JSON.parse(body) });
    res.setHeader("content-type", "text/event-stream");
    res.write('data: {"choices":[{"delta":{"content":"first"}}]}\n\n');
    setTimeout(() => res.end('data: {"choices":[{"delta":{"content":" second"}}]}\n\ndata: [DONE]\n\n'), 25);
  });
  await new Promise((resolve) => fixtureServer.listen(0, "127.0.0.1", resolve));
  t.after(() => fixtureServer.close());
  fs.writeFileSync(config, JSON.stringify({
    provider: "OpenAI", apiKeys: "synthetic-key", apiURL: "http://127.0.0.1:" + fixtureServer.address().port,
    apiURLPath: "/v1/chat/completions", apiModel: "fixture-model"
  }));
  const store = createSettingsStore(path.join(dir, "settings.json"));
  const actions = createActions(store, { configPath: config });
  await assert.rejects(actions.translate({ text: "Battery." }, () => {}), /已关闭/);
  store.save({ translateEnabled: true });
  assert.equal(actions.nextaiStatus().ok, true);
  for (const mode of ["translate", "polishing", "summarize", "analyze"]) {
    const events = [];
    await actions.translate({ text: "Proton diffusion changes.", mode, targetLang: "zh-Hans" }, (event, value) => events.push([event, value]));
    assert.equal(events[0][0], "meta");
    assert.equal(events[0][1].mode, mode);
    assert.equal(events[0][1].targetLang, "zh-Hans");
    assert.equal(events.filter(([event]) => event === "delta").map(([, value]) => value).join(""), "first second");
  }
  assert.deepEqual(seen.map((item) => item.auth), Array(4).fill("Bearer synthetic-key"));
  assert.equal(new Set(seen.map((item) => item.messages[0].content)).size, 4);
});

test("translation cancellation is followed by no error or data from the action", async (t) => {
  const store = createSettingsStore(path.join(paths(t), "settings.json"));
  store.save({ translateEnabled: true });
  const events = [];
  const abort = new AbortController();
  const actions = createActions(store, { translator: (request) => new Promise((_, reject) => {
    request.onDelta("part");
    request.signal.addEventListener("abort", () => reject(new Error("stopped")), { once: true });
  }) });
  const request = actions.translate({ text: "Diffusion" }, (event, value) => events.push([event, value]), abort.signal);
  abort.abort();
  await request;
  assert.deepEqual(events, [["delta", "part"]]);
});

test("sidecar web UI only accepts authorized API calls and validates allowed operations", async (t) => {
  const store = createSettingsStore(path.join(paths(t), "settings.json"));
  const web = await startWebUi({
    port: 0, token: "sidecar-token", localToken: "local-token", homeDir: paths(t),
    host: { status: () => ({ windows: 1 }), publish() {}, openPanel: () => ({ opened: true }) },
    actions: createActions(store)
  });
  t.after(() => web.close());
  const origin = "http://127.0.0.1:" + web.port;
  const post = (name, key, value, data = {}) => fetch(origin + "/api/" + name, { method: "POST",
    headers: { "content-type": "application/json", [key]: value }, body: JSON.stringify(data) });
  const html = await (await fetch(origin)).text();
  assert.doesNotMatch(html, /自由转换/);
  assert.match(html, /框内划词/);
  assert.match(html, /ChatFacet/);
  assert.equal((await post("settings", "x-sidecar-token", "wrong")).status, 401);
  assert.equal((await post("settings", "x-sidecar-token", "sidecar-token")).status, 200);
  assert.equal((await post("openPanel", "x-sidecar-token", "sidecar-token")).status, 401);
  assert.equal((await post("openPanel", "x-scifacet-local-token", "local-token")).status, 200);
  assert.equal((await post("updateSettings", "x-sidecar-token", "sidecar-token", { unrecognized: true })).status, 400);
  assert.equal((await post("constructor", "x-scifacet-local-token", "local-token")).status, 404);
});

test("only loopback AGY views and their matching debug socket can be attached", () => {
  const target = { type: "page", url: "https://127.0.0.1/c/abc", webSocketDebuggerUrl: "ws://127.0.0.1:34567/devtools/page/id" };
  const localHttp = { ...target, url: "http://127.0.0.1:58048/?project=fixture" };
  const chatHttp = { ...target, url: "http://localhost:58048/c/abc" };
  assert.deepEqual(verifiedTargets([localHttp, chatHttp,
    { ...target, url: "http://127.0.0.1/" },
    { ...target, url: "http://untrusted.test:58048/c/abc" },
    { ...target, url: "http://someone@127.0.0.1:58048/" },
    { ...target, url: "file:///c/abc" },
    { ...localHttp, type: "iframe" }
  ], 34567), [localHttp, chatHttp]);
  assert.deepEqual(verifiedTargets([target,
    { ...target, url: "https://untrusted.test/c/abc" }, { ...target, url: "https://127.0.0.1/download" },
    { ...target, type: "iframe" }, { ...target, webSocketDebuggerUrl: target.webSocketDebuggerUrl.replace("34567", "7777") }
  ], 34567), [target]);
});

test("renderer opens the full page, submits selection with complete formula HTML, then cleans up", async () => {
  const dom = new JSDOM('<html><body><nav data-testid="conversation-list-sidebar"></nav><div data-testid="conversation-view"><div data-testid="agent-response"><blockquote>Line ' + fixture + ' end</blockquote></div></div></body></html>', {
    url: "https://127.0.0.1/c/fixture", runScripts: "outside-only", pretendToBeVisual: true
  });
  const { window } = dom;
  try {
    const captures = [];
    const shadows = new Map();
    const realAttach = window.Element.prototype.attachShadow;
    window.Element.prototype.attachShadow = function (options) { const shadow = realAttach.call(this, options); shadows.set(this.id, shadow); return shadow; };
    window.Range.prototype.getBoundingClientRect = () => ({ left: 110, top: 110, bottom: 134, width: 90, height: 24 });
    const prefs = { wordCopyEnabled: true, translateEnabled: true, replyBoldColorEnabled: true, replyBoldColor: "#3344aa" };
    window.scifacetNativeRpc = (raw) => {
      const request = JSON.parse(raw);
      captures.push(request);
      const data = request.method === "settings" ? prefs : request.method === "nextaiStatus" ? { ok: true, model: "fixture" } : { mathmlCount: 1 };
      queueMicrotask(() => window.__scifacetDeliver({ id: request.id, event: "done", data }));
    };
    const template = fs.readFileSync(new URL("../ui/panel.html", import.meta.url), "utf8");
    window.eval("(" + mountNative.toString() + ")({template:" + JSON.stringify(template) + ",css:'',mountPanel:(" + mountPanel.toString() + ")})");
    await new Promise((resolve) => window.requestAnimationFrame(resolve));
    window.document.addEventListener("scifacet-open-native-page", () => {
      window.history.pushState({}, "", "/scifacet");
      const outlet = window.document.createElement("main");
      outlet.id = "scifacet-native-page";
      window.document.body.append(outlet);
    });
    assert.equal(window.__scifacetDeliver({ event: "openPanel" }), true);
    assert.equal(window.__scifacetDeliver({ event: "pageOpen" }), true);
    assert.ok(shadows.get("scifacet-native-content").querySelector('[data-group="selection"]'));
    const styleId = "#scifacet-reply-bold-style";
    const boldStyle = window.document.head.querySelector(styleId);
    assert.match(boldStyle.textContent, /\[data-markdown-root\].*#3344aa/);
    window.__scifacetDeliver({ event: "settings", data: { ...prefs, replyBoldColorEnabled: false } });
    assert.equal(window.document.head.querySelector(styleId), null);
    window.__scifacetDeliver({ event: "settings", data: { ...prefs, replyBoldColor: "#556677" } });
    assert.match(window.document.head.querySelector(styleId).textContent, /#556677/);
    window.__scifacetDeliver({ event: "settings", data: { ...prefs, replyBoldColor: "accent" } });
    assert.match(window.document.head.querySelector(styleId).textContent, /var\(--primary/);
    window.__scifacetDeliver({ event: "settings", data: { ...prefs, replyBoldColor: "#556677" } });
    window.document.querySelector("#scifacet-native-page").remove();
    window.history.pushState({}, "", "/c/fixture");
    const shadow = shadows.get("scifacet-native-ui");
    let clones = 0;
    const cloneContents = window.Range.prototype.cloneContents;
    window.Range.prototype.cloneContents = function () { clones++; return cloneContents.call(this); };
    const math = window.document.querySelector(".katex-html").firstChild;
    const range = window.document.createRange();
    range.setStart(math, 0);
    range.setEnd(math, 2);
    window.getSelection().addRange(range);
    window.document.dispatchEvent(new window.Event("selectionchange"));
    const capsule = shadow.querySelector(".sf-capsule");
    const waitForFallback = () => new Promise((resolve) => window.setTimeout(resolve, 190));
    const nextFrame = () => new Promise((resolve) => window.requestAnimationFrame(resolve));
    await waitForFallback();
    assert.equal(capsule.hidden, false);

    const popup = window.document.createElement("div");
    popup.className = "selection-quote-popup";
    popup.innerHTML = '<div class="agy-selection-pill"><button data-testid="selection-quote-button">引用</button><button data-testid="selection-btw-button" class="border-l">侧边对话</button></div>';
    const chat = window.document.querySelector('[data-testid="conversation-view"]');
    const labels = () => Array.from(chat.querySelectorAll(".agy-selection-pill button"), item => item.textContent);
    const original = popup.querySelector("button");
    let calls = 0;
    original.onclick = () => calls++;
    chat.append(popup);
    await nextFrame();
    assert.equal(capsule.hidden, true);
    assert.deepEqual(labels(), ["引用", "侧边对话", "复制到 Word", "翻译"]);
    original.click();
    assert.equal(calls, 1);
    popup.querySelector('[data-scifacet-action="translate"]').click();
    assert.ok(!captures.some(entry => entry.method === "translate"));
    window.__scifacetDeliver({ event: "settings", data: { ...prefs, wordCopyEnabled: false } });
    await nextFrame();
    assert.deepEqual(labels(), ["引用", "侧边对话", "翻译"]);
    window.__scifacetDeliver({ event: "settings", data: { ...prefs, translateEnabled: false, wordCopyEnabled: false } });
    await nextFrame();
    assert.deepEqual(labels(), ["引用", "侧边对话"]);
    assert.equal(capsule.hidden, true);
    window.__scifacetDeliver({ event: "settings", data: prefs });
    await nextFrame();
    const replacement = window.document.createElement("div");
    replacement.className = "agy-selection-pill";
    replacement.innerHTML = '<button data-testid="selection-quote-button">引用</button>';
    popup.replaceChildren(replacement);
    await nextFrame();
    assert.deepEqual(labels(), ["引用", "复制到 Word", "翻译"]);
    assert.equal(capsule.hidden, true);
    popup.remove();
    await waitForFallback();
    assert.equal(capsule.hidden, false);
    assert.equal(clones, 0);
    const copyButton = shadow.querySelector('[data-action="word"]');
    copyButton.click();
    copyButton.click();
    assert.equal(clones, 1);
    assert.equal(copyButton.textContent, "复制到 Word");
    const copy = captures.find((entry) => entry.method === "selectionToWord");
    assert.doesNotMatch(copy.data.html, /#556677|scifacet-reply-bold-style/);
    assert.match(copy.data.html, /<math/);
    assert.equal(copy.data.text, "D_0");
    await nextFrame();
    assert.equal(capsule.hidden, false);
    assert.equal(copyButton.textContent, "已复制");
    assert.equal(copyButton.title, "1 个可编辑公式");
    assert.equal(shadow.querySelector(".sf-toast").hidden, true);
    chat.append(popup);
    window.document.dispatchEvent(new window.Event("selectionchange"));
    await nextFrame();
    assert.deepEqual(labels(), ["引用", "已复制", "翻译"]);
    range.setStart(math, 1);
    window.document.dispatchEvent(new window.Event("selectionchange"));
    await nextFrame();
    assert.deepEqual(labels(), ["引用", "复制到 Word", "翻译"]);
    window.scifacetNativeRpc = (raw) => captures.push(JSON.parse(raw));
    copyButton.click();
    const delayed = captures.at(-1);
    range.setStart(math, 0);
    window.document.dispatchEvent(new window.Event("selectionchange"));
    await nextFrame();
    window.__scifacetDeliver({ id: delayed.id, event: "done", data: { mathmlCount: 1 } });
    await nextFrame();
    assert.equal(copyButton.textContent, "复制到 Word");
    copyButton.click();
    window.__scifacetDeliver({ id: captures.at(-1).id, event: "error", data: "模拟写入失败" });
    await nextFrame();
    assert.equal(copyButton.textContent, "复制到 Word");
    assert.equal(shadow.querySelector(".sf-toast").textContent, "模拟写入失败");
    window.__scifacetDispose();
    assert.deepEqual(labels(), ["引用"]);
    assert.equal(popup.style.getPropertyValue("--sf-menu-end"), "");
    assert.equal(window.document.querySelector("#scifacet-native-ui"), null);
    assert.equal(window.document.head.querySelector(styleId), null);
    assert.equal(window.document.querySelector("#scifacet-native-entry"), null);
  } finally { window.close(); }
});
