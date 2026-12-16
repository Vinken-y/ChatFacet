import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { LANGUAGES, MODES } from "./preferences.mjs";
import { fontSettings, isFontFamily } from "./fonts.mjs";

export const defaults = Object.freeze({
  wordCopyEnabled: false,
  translateEnabled: false,
  translateDefaultMode: "translate",
  translateTargetLang: "auto",
  translateAutoPin: false,
  translatePinnedPosition: null,
  translateShowSource: true,
  translateFontSize: 0,
  translateCardWidth: 430,
  removeBoldFormatting: true,
  matchWordFormatting: true,
  replyBoldColorEnabled: false,
  replyBoldColor: "#2457a6",
  ...fontSettings
});

const ranges = { translateFontSize: [0, 30], translateCardWidth: [300, 750] };

export function isPreference(name, value) {
  if (!Object.hasOwn(defaults, name) || typeof value !== typeof defaults[name]) return false;
  if (name === "translatePinnedPosition") {
    return value === null || (!Array.isArray(value) && Object.keys(value).length === 2 &&
      [value.left, value.top].every((point) => Number.isFinite(point) && point >= 0 && point <= 32768));
  }
  if (Object.hasOwn(fontSettings, name)) return isFontFamily(value);
  if (name === "translateDefaultMode") return MODES.includes(value);
  if (name === "translateTargetLang") return LANGUAGES.includes(value);
  if (name === "replyBoldColor") return value === "accent" || /^#[\da-f]{6}$/i.test(value);
  if (typeof value === "number") {
    const [min, max] = ranges[name];
    return Number.isFinite(value) && value >= min && value <= max;
  }
  return true;
}

function readPreferences(file) {
  let text;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
  const data = JSON.parse(text.replace(/^\uFEFF/, ""));
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("设置文件格式无效");
  return data;
}

export function createSettingsStore(file) {
  let settings = { ...defaults, ...Object.fromEntries(Object.entries(readPreferences(file) || {}).filter(([name, value]) => isPreference(name, value))) };
  return {
    get: () => ({ ...settings }),
    save(patch) {
      if (!patch || typeof patch !== "object" || Array.isArray(patch)) throw new Error("设置内容无效");
      const entries = Object.entries(patch);
      if (entries.some(([name, value]) => !isPreference(name, value))) throw new Error("设置值无效");
      const next = { ...settings, ...patch };
      if (!next.translateAutoPin) next.translatePinnedPosition = null;
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const temporary = file + "." + randomUUID() + ".tmp";
      try {
        fs.writeFileSync(temporary, JSON.stringify(next, null, 2) + "\n", { flag: "wx" });
        fs.renameSync(temporary, file);
      } finally {
        fs.rmSync(temporary, { force: true });
      }
      settings = next;
      return { ...settings };
    }
  };
}
