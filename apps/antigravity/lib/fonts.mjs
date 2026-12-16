import { execFile } from "node:child_process";
import { promisify } from "node:util";

export const fontSettings = Object.freeze({
  interfaceFontEnglish: "", interfaceFontChinese: "",
  codeFontEnglish: "", codeFontChinese: "",
  terminalFontEnglish: "", terminalFontChinese: ""
});

export function isFontFamily(value) {
  return typeof value === "string" && value.length <= 120 && value === value.trim() &&
    !/[\x00-\x1f\x7f"\\{};,<>]/.test(value);
}

const exec = promisify(execFile);
let catalog;

export function listLocalFonts() {
  if (process.platform !== "win32") return Promise.resolve([]);
  if (!catalog) {
    const script = [
      "$ErrorActionPreference='Stop'",
      "[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)",
      "Add-Type -AssemblyName System.Drawing",
      "$fonts=[System.Drawing.Text.InstalledFontCollection]::new()",
      "try { $items=@($fonts.Families | ForEach-Object { @{name=$_.Name; label=$_.GetName(2052)} }); ConvertTo-Json -InputObject $items -Compress } finally { $fonts.Dispose() }"
    ].join("\n");
    catalog = exec("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script],
      { windowsHide: true, timeout: 8000, maxBuffer: 500_000 }).then(({ stdout }) => {
      const rows = JSON.parse(stdout);
      const unique = new Map();
      for (const { name, label } of rows) {
        if (name && isFontFamily(name)) unique.set(name, { name, label: isFontFamily(label) && label ? label : name });
      }
      return [...unique.values()].sort((a, b) => a.label.localeCompare(b.label, "zh-Hans"));
    }).catch((error) => {
      catalog = undefined;
      throw error;
    });
  }
  return catalog;
}
