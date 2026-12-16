export function mountClientFonts() {
  const definitions = [
    { role: "interface", fallback: '--font-sans', defaults: '"Google Sans Flex", "Google Sans", "Segoe UI", system-ui, sans-serif' },
    { role: "code", fallback: '--editor-font-family', defaults: '"Google Sans Code", Consolas, ui-monospace, monospace' },
    { role: "terminal", defaults: 'monospace' }
  ];
  const ranges = {
    English: "U+0000-024F,U+1E00-1EFF,U+2000-206F",
    Chinese: "U+2E80-2EFF,U+2F00-2FDF,U+3000-303F,U+3100-312F,U+31A0-31BF,U+3400-4DBF,U+4E00-9FFF,U+F900-FAFF,U+FE10-FE1F,U+FE30-FE4F,U+FF00-FFEF,U+20000-323AF"
  };
  const style = document.createElement("style");
  style.id = "scifacet-client-fonts";
  let previous = "";
  let original;

  function apply(settings) {
    const signature = JSON.stringify(definitions.map(({ role }) => [settings[role + "FontEnglish"], settings[role + "FontChinese"]]));
    if (previous === signature) return;
    previous = signature;
    const originalStyle = getComputedStyle(document.body);
    original ||= Object.fromEntries(definitions.map(({ role, fallback, defaults }) =>
      [role, (fallback && originalStyle.getPropertyValue(fallback).trim()) || defaults]));
    const faces = [];
    const base = [];
    const rules = [];
    const firstFamilies = {};
    for (const { role } of definitions) {
      const aliases = [];
      for (const [language, range] of Object.entries(ranges)) {
        const family = settings[role + "Font" + language];
        if (typeof family !== "string" || !family || family.length > 120 || /[\x00-\x1f\x7f"\\{};,<>]/.test(family)) continue;
        const alias = "ChatFacet-" + role + "-" + language;
        const options = [family, family + " Regular", family + " Book"].map((name) => "local(" + JSON.stringify(name) + ")").join(",");
        faces.push("@font-face{font-family:" + alias + ";src:" + options + ";unicode-range:" + range + ";font-display:swap}");
        aliases.push(alias);
      }
      if (!aliases.length) continue;
      firstFamilies[role] = aliases;
      base.push("--scifacet-" + role + "-aliases:" + aliases.join(",") + ";");
      if (role !== "terminal") base.push("--scifacet-" + role + "-font:" + [...aliases, original[role]].join(",") + ";");
    }
    const protectedSurface = ':not(:where(.xterm,.monaco-editor,.katex,math,.google-symbols,.codicon,[class*="material-symbols"],[class*="material-icons"],[data-sf-font-native]) *)';
    if (firstFamilies.interface) {
      rules.push("html:root body{--font-sans:var(--scifacet-interface-font)!important;font-family:var(--scifacet-interface-font)!important}");
      rules.push("html:root body :where(.font-sans,button,input,select,textarea,[contenteditable=true]):not(:where(.xterm,.monaco-editor,.katex,math,.google-symbols,.codicon,[class*=\"material-symbols\"],[class*=\"material-icons\"],[data-sf-font-native]))" +
        protectedSurface + "{font-family:var(--scifacet-interface-font)!important}");
    }
    if (firstFamilies.code) {
      rules.push("html:root,html:root body{--font-mono:var(--scifacet-code-font)!important;--editor-font-family:var(--scifacet-code-font)!important;--vscode-editor-font-family:var(--scifacet-code-font)!important}");
      rules.push("html:root body :where(pre,code,kbd,samp,.font-mono,.code-block)" + protectedSurface +
        "{font-family:var(--scifacet-code-font)!important}");
    }
    if (!faces.length) {
      style.remove();
      original = undefined;
    } else {
      style.textContent = faces.join("\n") + "\nhtml:root{" + base.join("") + "}\n" + rules.join("\n");
      if (!style.isConnected) document.head.append(style);
    }
    document.dispatchEvent(new Event("scifacet-client-fonts-changed"));
  }

  function dispose() {
    style.remove();
    document.dispatchEvent(new Event("scifacet-client-fonts-changed"));
  }
  return { apply, dispose };
}
