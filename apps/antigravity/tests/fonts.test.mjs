import { test } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { fontSettings, isFontFamily } from "../lib/fonts.mjs";
import { mountClientFonts } from "../ui/client-fonts.js";
import { mountFontWidgets } from "../ui/font-widgets.js";

const pause = () => new Promise(resolve => setTimeout(resolve, 45));
const prefs = (values) => ({ ...fontSettings, ...values });

test("font family validation accepts local names and rejects CSS input", () => {
  assert.equal(isFontFamily(""), true);
  assert.equal(isFontFamily("微软雅黑"), true);
  assert.equal(isFontFamily("JetBrainsMono NFM"), true);
  for (const name of [" Noto Sans SC", 'bad";color:red', "x\\q", "x\ny", "x".repeat(121), null]) {
    assert.equal(isFontFamily(name), false);
  }
});

test("client uses separate script font faces and can remove the styling", () => {
  const dom = new JSDOM('<body style="--font-sans:system-ui;--editor-font-family:monospace"></body>', { runScripts: "outside-only" });
  const { window } = dom;
  try {
    const fonts = window.eval("(" + mountClientFonts.toString() + ")()");
    fonts.apply(prefs({
      interfaceFontChinese: "Microsoft YaHei UI", interfaceFontEnglish: "Arial",
      codeFontEnglish: "Consolas", terminalFontChinese: "Noto Sans SC"
    }));
    const style = window.document.querySelector("#scifacet-client-fonts");
    assert.match(style.textContent, /ChatFacet-interface-English.*local\("Arial"\).*U\+0000-024F/);
    assert.match(style.textContent, /ChatFacet-interface-Chinese.*local\("Microsoft YaHei UI"\).*U\+4E00-9FFF/);
    assert.match(style.textContent, /--scifacet-code-font:ChatFacet-code-English,monospace/);
    assert.match(style.textContent, /--scifacet-terminal-aliases:ChatFacet-terminal-Chinese/);
    fonts.apply(prefs({}));
    assert.equal(style.isConnected, false);
    fonts.apply(prefs({ interfaceFontEnglish: "Georgia" }));
    fonts.dispose();
    assert.equal(style.isConnected, false);
  } finally { window.close(); }
});

test("terminal and editor receive their own font settings and restore their original families", async () => {
  const dom = new JSDOM('<body><section id="panel"><div class="xterm"></div><div class="monaco-editor"></div></section></body>',
    { runScripts: "outside-only", pretendToBeVisual: true });
  const { window } = dom;
  let dispose;
  try {
    const terminal = window.document.querySelector(".xterm");
    const editor = window.document.querySelector(".monaco-editor");
    const panel = window.document.getElementById("panel");
    const fakeTerm = { element: terminal, options: { fontFamily: "monospace" }, rows: 10, write() {},
      refreshes: 0, refresh() { ++this.refreshes; } };
    const fakeEditor = { currentFont: "Consolas", getDomNode: () => editor,
      getRawOptions() { return { fontFamily: this.currentFont }; },
      updateOptions(patch) { this.currentFont = patch.fontFamily; } };
    panel["__reactFiber$test"] = { memoizedState: {
      memoizedState: { current: fakeTerm },
      next: { memoizedState: { editor: fakeEditor } }
    }};
    const fonts = window.eval("(" + mountClientFonts.toString() + ")()");
    dispose = window.eval("(" + mountFontWidgets.toString() + ")()");
    fonts.apply(prefs({ terminalFontEnglish: "Cascadia Mono", codeFontChinese: "Noto Sans SC" }));
    await pause();
    assert.equal(fakeTerm.options.fontFamily, "ChatFacet-terminal-English,monospace");
    assert.equal(fakeEditor.currentFont, "ChatFacet-code-Chinese,Consolas");
    assert.equal(fakeTerm.refreshes, 1);
    fonts.apply(prefs({ terminalFontChinese: "Microsoft YaHei UI" }));
    await pause();
    assert.equal(fakeTerm.options.fontFamily, "ChatFacet-terminal-Chinese,monospace");
    assert.equal(fakeEditor.currentFont, "Consolas");
    dispose();
    dispose = undefined;
    assert.equal(fakeTerm.options.fontFamily, "monospace");
    fonts.dispose();
  } finally {
    dispose?.();
    window.close();
  }
});
