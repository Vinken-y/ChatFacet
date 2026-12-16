import { convertHtmlSelectionToWord, convertPlainSelectionToWord } from "../core/markdown-to-word.mjs";
import { writeWordClipboard } from "../core/win-clipboard.mjs";
import { getNextAIConfigPath, loadNextAIConfig, resolveProviderSpec, streamTranslate } from "../core/nextai-translator.mjs";
import { LANGUAGES, MODES } from "./preferences.mjs";
import { listLocalFonts } from "./fonts.mjs";

const maxText = 250_000;
const maxHtml = 1_200_000;

function checked(input, field, max) {
  const value = input?.[field] ?? "";
  if (typeof value !== "string" || value.length > max) throw new Error("内容超出处理上限");
  return value;
}

function wordOptions(prefs) {
  return {
    removeBoldFormatting: prefs.removeBoldFormatting,
    matchWordFormatting: prefs.matchWordFormatting
  };
}

function counts(result) {
  return {
    formulaCount: result.formulaCount,
    mathmlCount: result.mathmlCount,
    unconvertedFormulaCount: result.unconvertedFormulaCount
  };
}

function selectionResult(html, text, options) {
  const rich = html ? convertHtmlSelectionToWord(html, options) : null;
  if (rich?.plainText || rich?.mathmlCount) return rich;
  if (!text.trim()) throw new Error("选区没有可复制的内容");
  return convertPlainSelectionToWord(text, options);
}

export function createActions(store, {
  writeClipboard = writeWordClipboard,
  translator = streamTranslate,
  configPath = getNextAIConfigPath()
} = {}) {
  return {
    settings: () => store.get(),
    updateSettings: (patch) => store.save(patch),
    localFonts: listLocalFonts,
    nextaiStatus() {
      try {
        const spec = resolveProviderSpec(loadNextAIConfig(configPath));
        return { ok: true, provider: spec.providerName, model: spec.model };
      } catch {
        return { ok: false, error: "尚未找到可用的 NextAI Translator 配置" };
      }
    },
    async selectionToWord(input) {
      const prefs = store.get();
      if (!prefs.wordCopyEnabled) throw new Error("划词复制已关闭");
      const html = checked(input, "html", maxHtml);
      const text = checked(input, "text", maxText);
      const result = selectionResult(html, text, wordOptions(prefs));
      await writeClipboard(result);
      return counts(result);
    },
    async copyText(input) {
      const text = checked(input, "text", maxText);
      if (!text.trim()) throw new Error("没有可复制的内容");
      await writeClipboard({ plainText: text, html: null });
      return {};
    },
    async translate(input, events, signal) {
      const prefs = store.get();
      if (!prefs.translateEnabled) throw new Error("划词翻译已关闭");
      const text = checked(input, "text", maxText);
      const mode = input?.mode ?? prefs.translateDefaultMode;
      const targetLang = input?.targetLang ?? prefs.translateTargetLang;
      if (!MODES.includes(mode) || !LANGUAGES.includes(targetLang)) throw new Error("翻译选项无效");
      try {
        await translator({ text, mode, targetLang, configPath, signal,
          onMeta: (meta) => events("meta", meta),
          onDelta: (delta) => events("delta", delta)
        });
      } catch {
        if (signal?.aborted) return;
        throw new Error("NextAI 请求失败，请检查服务商配置和网络连接");
      }
    }
  };
}
