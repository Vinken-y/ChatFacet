import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const DEFAULT_CONFIG_PATH = path.join(
  process.env.APPDATA || path.join(os.homedir(), "AppData", "Roaming"),
  "xyz.yetone.apps.openai-translator",
  "config.json"
);

export const LANGUAGE_LABELS = Object.freeze({
  auto: "自动 (中↔英)",
  "zh-Hans": "简体中文",
  "zh-Hant": "繁體中文",
  en: "English",
  ja: "日本語",
  ko: "한국어",
  fr: "Français",
  de: "Deutsch"
});

export const MODE_LABELS = Object.freeze({
  translate: "翻译",
  polishing: "润色",
  summarize: "总结",
  analyze: "解释"
});

export function getNextAIConfigPath() {
  return process.env.NEXTAI_CONFIG_PATH || DEFAULT_CONFIG_PATH;
}

export function loadNextAIConfig(configPath = getNextAIConfigPath()) {
  if (!fs.existsSync(configPath)) {
    throw new Error(`未找到 NextAI Translator 配置文件: ${configPath}`);
  }
  const raw = fs.readFileSync(configPath, "utf8");
  const parsed = JSON.parse(raw);
  if (!parsed || typeof parsed !== "object") {
    throw new Error("NextAI Translator 配置文件格式无效");
  }
  return parsed;
}

export function detectTextLanguage(text) {
  const sample = String(text || "").trim();
  if (!sample) return "en";
  let cjk = 0;
  let kana = 0;
  let hangul = 0;
  let latin = 0;
  for (const ch of sample) {
    const code = ch.codePointAt(0);
    if ((code >= 0x3040 && code <= 0x30ff) || (code >= 0x31f0 && code <= 0x31ff)) {
      kana += 1;
    } else if (code >= 0xac00 && code <= 0xd7af) {
      hangul += 1;
    } else if (
      (code >= 0x4e00 && code <= 0x9fff) ||
      (code >= 0x3400 && code <= 0x4dbf)
    ) {
      cjk += 1;
    } else if ((code >= 0x41 && code <= 0x5a) || (code >= 0x61 && code <= 0x7a)) {
      latin += 1;
    }
  }
  if (kana >= 2 && kana * 4 >= cjk) return "ja";
  if (hangul >= 2 && hangul >= cjk) return "ko";
  const total = cjk + latin;
  if (total === 0) return "en";
  return cjk / total >= 0.25 ? "zh-Hans" : "en";
}

export function resolveTargetLanguage(text, requestedLang, cfg = {}) {
  const defaultTarget = cfg.defaultTargetLanguage || "zh-Hans";
  const writingTarget = cfg.writingTargetLanguage || "en";
  if (requestedLang && requestedLang !== "auto") {
    return requestedLang;
  }
  const detected = detectTextLanguage(text);
  if (detected === "zh-Hans" && (defaultTarget === "zh-Hans" || defaultTarget === "zh-CN")) {
    return writingTarget === "zh-Hans" ? "en" : writingTarget;
  }
  return defaultTarget;
}

function firstApiKey(raw) {
  if (!raw || typeof raw !== "string") return "";
  return raw
    .split(/[\r\n,]+/)
    .map((s) => s.trim())
    .find(Boolean) || "";
}

function joinApiUrl(baseUrl, urlPath, fallbackPath) {
  const base = String(baseUrl || "").trim().replace(/\/+$/, "");
  const suffix = String(urlPath || fallbackPath || "").trim();
  if (!suffix) return base;
  const normalizedSuffix = suffix.startsWith("/") ? suffix : `/${suffix}`;
  if (base.endsWith("/v1") && normalizedSuffix.startsWith("/v1/")) {
    return base + normalizedSuffix.slice(3);
  }
  if (base.endsWith(normalizedSuffix)) {
    return base;
  }
  return base + normalizedSuffix;
}

export function resolveProviderSpec(cfg) {
  const providerRaw = String(cfg.provider || "OpenAI").trim();
  const providerKey = providerRaw.toLowerCase();

  if (providerKey === "deepseek") {
    const apiKey = firstApiKey(cfg.deepSeekAPIKey);
    if (!apiKey) throw new Error("NextAI 配置中缺少 DeepSeek API Key");
    const url = joinApiUrl(
      cfg.deepSeekAPIURL || "https://api.deepseek.com",
      cfg.deepSeekAPIURLPath || "/chat/completions",
      "/chat/completions"
    );
    return {
      kind: "openai-compatible",
      providerName: "DeepSeek",
      model: cfg.deepSeekAPIModel || "deepseek-chat",
      url,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`
      },
      thinkingEnabled: Boolean(cfg.thinkingEnabled)
    };
  }

  if (providerKey === "groq") {
    const apiKey = firstApiKey(cfg.groqAPIKey);
    if (!apiKey) throw new Error("NextAI 配置中缺少 Groq API Key");
    return {
      kind: "openai-compatible",
      providerName: "Groq",
      model: cfg.groqAPIModel || "llama-3.3-70b-versatile",
      url: joinApiUrl(
        cfg.groqAPIURL || "https://api.groq.com",
        cfg.groqAPIURLPath || "/openai/v1/chat/completions",
        "/openai/v1/chat/completions"
      ),
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`
      }
    };
  }

  if (providerKey === "ollama") {
    return {
      kind: "openai-compatible",
      providerName: "Ollama",
      model: cfg.ollamaAPIModel || "llama3",
      url: joinApiUrl(
        cfg.ollamaAPIURL || "http://127.0.0.1:11434",
        "/v1/chat/completions",
        "/v1/chat/completions"
      ),
      headers: {
        "Content-Type": "application/json"
      }
    };
  }

  if (providerKey === "litellm") {
    const apiKey = firstApiKey(cfg.liteLLMAPIKey);
    const headers = { "Content-Type": "application/json" };
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
    return {
      kind: "openai-compatible",
      providerName: "LiteLLM",
      model: cfg.liteLLMAPIModel || cfg.customModelName || "gpt-4o-mini",
      url: joinApiUrl(
        cfg.liteLLMAPIURL || "http://localhost:4000",
        "/v1/chat/completions",
        "/v1/chat/completions"
      ),
      headers
    };
  }

  if (providerKey === "claude" || providerKey === "anthropic") {
    const apiKey = firstApiKey(cfg.claudeAPIKey);
    if (!apiKey) throw new Error("NextAI 配置中缺少 Claude API Key");
    return {
      kind: "claude",
      providerName: "Claude",
      model: cfg.claudeAPIModel || "claude-3-5-sonnet-latest",
      url: joinApiUrl(
        cfg.claudeAPIURL || "https://api.anthropic.com",
        cfg.claudeAPIURLPath || "/v1/messages",
        "/v1/messages"
      ),
      headers: {
        "Content-Type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01"
      }
    };
  }

  if (providerKey === "gemini") {
    const apiKey = firstApiKey(cfg.geminiAPIKey);
    if (!apiKey) throw new Error("NextAI 配置中缺少 Gemini API Key");
    const model = cfg.geminiAPIModel || "gemini-2.5-flash";
    const base = String(cfg.geminiAPIURL || "https://generativelanguage.googleapis.com").replace(/\/+$/, "");
    return {
      kind: "gemini",
      providerName: "Gemini",
      model,
      url: `${base}/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse&key=${encodeURIComponent(apiKey)}`,
      headers: {
        "Content-Type": "application/json"
      }
    };
  }

  // Default: OpenAI / OpenAI-compatible custom endpoint (e.g. aihubmix / custom proxy)
  const apiKey = firstApiKey(cfg.apiKeys || cfg.openAIAPIKey);
  if (!apiKey) throw new Error(`NextAI 配置中缺少 ${providerRaw} 的 API Key`);
  const model =
    cfg.apiModel === "custom"
      ? cfg.customModelName || "gpt-4o-mini"
      : cfg.apiModel || cfg.customModelName || "gpt-4o-mini";
  return {
    kind: "openai-compatible",
    providerName: providerRaw || "OpenAI",
    model,
    url: joinApiUrl(
      cfg.apiURL || "https://api.openai.com",
      cfg.apiURLPath || "/v1/chat/completions",
      "/v1/chat/completions"
    ),
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`
    }
  };
}

export function buildTranslationPrompt(text, mode = "translate", targetLang = "zh-Hans") {
  const langName = LANGUAGE_LABELS[targetLang] || targetLang;
  const cleanText = String(text || "").trim();

  switch (mode) {
    case "polishing":
      return {
        system:
          "You are a professional writing editor. Polish and improve the clarity, fluency, and tone of the user's text while preserving its original meaning, technical terms, and formatting. Output only the polished text without extra commentary.",
        user: `Please polish the following text (keep its language or match ${langName} if requested):\n\n${cleanText}`
      };
    case "summarize":
      return {
        system: `You are a concise summarization assistant. Summarize the core points of the user's text in ${langName} using clear, brief bullet points or a short paragraph. Do not add filler.`,
        user: `Summarize the following text in ${langName}:\n\n${cleanText}`
      };
    case "analyze":
      return {
        system: `You are a helpful academic and language assistant. Explain the meaning, key terms, grammar, or technical logic of the user's text clearly and concisely in ${langName}.`,
        user: `Explain and analyze the following text in ${langName}:\n\n${cleanText}`
      };
    case "translate":
    default:
      return {
        system:
          `You are a professional translator like NextAI Translator. Translate the user's text accurately and naturally into ${langName}. Preserve technical terms, chemical formulas, code identifiers, numbers, and paragraph structure. Output ONLY the translation without explanations, quotes, or prefixes.`,
        user: cleanText
      };
  }
}

async function consumeSseStream(response, onEvent, signal) {
  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8");
  let buffer = "";

  try {
    while (true) {
      if (signal?.aborted) break;
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      let newlineIdx;
      while ((newlineIdx = buffer.indexOf("\n")) !== -1) {
        const rawLine = buffer.slice(0, newlineIdx);
        buffer = buffer.slice(newlineIdx + 1);
        const line = rawLine.trim();
        if (!line || line.startsWith(":")) continue;
        if (!line.startsWith("data:")) continue;
        const data = line.slice(5).trim();
        if (!data || data === "[DONE]") continue;
        onEvent(data);
      }
    }
    const tail = buffer.trim();
    if (tail.startsWith("data:")) {
      const data = tail.slice(5).trim();
      if (data && data !== "[DONE]") onEvent(data);
    }
  } finally {
    try {
      reader.releaseLock();
    } catch {}
  }
}

export async function streamTranslate({
  text,
  mode = "translate",
  targetLang = "auto",
  configPath,
  signal,
  onMeta,
  onDelta
}) {
  const cleanText = String(text || "").trim();
  if (!cleanText) {
    throw new Error("未检测到可翻译的文本");
  }

  const cfg = loadNextAIConfig(configPath);
  const spec = resolveProviderSpec(cfg);
  const resolvedLang = resolveTargetLanguage(cleanText, targetLang, cfg);
  const detectedLang = detectTextLanguage(cleanText);
  const resolvedMode = MODE_LABELS[mode] ? mode : cfg.defaultTranslateMode || "translate";

  if (onMeta) {
    onMeta({
      provider: spec.providerName,
      model: spec.model,
      detectedLang,
      targetLang: resolvedLang,
      mode: resolvedMode,
      fontSize: Number(cfg.fontSize) || 13
    });
  }

  const prompt = buildTranslationPrompt(cleanText, resolvedMode, resolvedLang);
  let body;
  if (spec.kind === "claude") {
    body = {
      model: spec.model,
      max_tokens: 2048,
      stream: true,
      system: prompt.system,
      messages: [{ role: "user", content: prompt.user }]
    };
  } else if (spec.kind === "gemini") {
    body = {
      systemInstruction: { parts: [{ text: prompt.system }] },
      contents: [{ role: "user", parts: [{ text: prompt.user }] }],
      generationConfig: { temperature: 0.2 }
    };
  } else {
    body = {
      model: spec.model,
      stream: true,
      temperature: resolvedMode === "translate" ? 0.2 : 0.4,
      messages: [
        { role: "system", content: prompt.system },
        { role: "user", content: prompt.user }
      ]
    };
  }

  const response = await fetch(spec.url, {
    method: "POST",
    headers: spec.headers,
    body: JSON.stringify(body),
    signal
  });

  if (!response.ok) {
    let errDetail = "";
    try {
      const errText = await response.text();
      try {
        const parsed = JSON.parse(errText);
        errDetail = parsed?.error?.message || parsed?.message || errText;
      } catch {
        errDetail = errText;
      }
    } catch {}
    const shortDetail = String(errDetail || "").replace(/\s+/g, " ").trim().slice(0, 180);
    throw new Error(
      `${spec.providerName} 请求失败 (HTTP ${response.status})${shortDetail ? `: ${shortDetail}` : ""}`
    );
  }

  if (!response.body) {
    throw new Error(`${spec.providerName} 未返回流式响应`);
  }

  let fullText = "";
  await consumeSseStream(
    response,
    (dataStr) => {
      let payload;
      try {
        payload = JSON.parse(dataStr);
      } catch {
        return;
      }
      let delta = "";
      if (spec.kind === "claude") {
        if (payload?.type === "content_block_delta" && payload?.delta?.type === "text_delta") {
          delta = payload.delta.text || "";
        }
      } else if (spec.kind === "gemini") {
        const parts = payload?.candidates?.[0]?.content?.parts;
        if (Array.isArray(parts)) {
          delta = parts.map((p) => p?.text || "").join("");
        }
      } else {
        const choice = payload?.choices?.[0];
        delta = choice?.delta?.content ?? choice?.message?.content ?? "";
      }
      if (delta) {
        fullText += delta;
        if (onDelta) onDelta(delta);
      }
    },
    signal
  );

  return {
    text: fullText,
    provider: spec.providerName,
    model: spec.model,
    detectedLang,
    targetLang: resolvedLang,
    mode: resolvedMode
  };
}
