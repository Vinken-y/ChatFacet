export function mountFontWidgets() {
  const selector = ".xterm,.monaco-editor,.monaco-diff-editor";
  const restored = new Map();
  const widgetCache = new WeakMap();
  let observer;
  let frame = 0;
  let revision = 0;
  let closed = false;

  function widgetFor(element) {
    const cached = widgetCache.get(element);
    if (cached) return cached;
    const terminal = element.classList.contains("xterm");
    const scanned = new Set();
    const fibers = new Set();

    function find(value, depth) {
      if (!value || typeof value !== "object" || value instanceof Node || scanned.has(value)) return;
      scanned.add(value);
      if (terminal) {
        if (typeof value.write === "function" && typeof value.refresh === "function" && value.element === element &&
            typeof value.options?.fontFamily === "string") return value;
      } else if (typeof value.updateOptions === "function" && typeof value.getRawOptions === "function" &&
                 (value.getDomNode?.() === element || value.getContainerDomNode?.() === element)) {
        return value;
      }
      if (!depth) return;
      for (const [key, descriptor] of Object.entries(Object.getOwnPropertyDescriptors(value)).slice(0, 48)) {
        if (!/^(?:current|terminal|term|xterm|editor|instance|value|ref|[0-9]+|\w*(?:terminal|editor|ref))$/i.test(key)) continue;
        const candidate = find(descriptor.value, depth - 1);
        if (candidate) return candidate;
      }
    }

    for (let node = element, parents = 0; node && parents < 7; node = node.parentElement, ++parents) {
      const key = Object.keys(node).find((name) => name.startsWith("__reactFiber$"));
      for (let fiber = key && node[key], visited = 0; fiber && visited < 18; fiber = fiber.return, ++visited) {
        if (fibers.has(fiber)) continue;
        fibers.add(fiber);
        let candidate;
        for (let hook = fiber.memoizedState, depth = 0; hook && depth < 48; hook = hook.next, ++depth) {
          candidate = find(hook.memoizedState, 3);
          if (candidate) break;
        }
        candidate ||= find(fiber.memoizedProps, 2);
        if (candidate) {
          widgetCache.set(element, candidate);
          return candidate;
        }
      }
    }
  }

  function state(widget, element, terminal) {
    const previous = restored.get(widget);
    if (previous) return previous;
    const read = () => terminal ? widget.options.fontFamily : widget.getRawOptions().fontFamily;
    const original = read();
    const write = (fontFamily) => {
      if (terminal) {
        widget.options.fontFamily = fontFamily;
        widget.clearTextureAtlas?.();
        widget.refresh(0, Math.max(0, widget.rows - 1));
      } else {
        widget.updateOptions({ fontFamily });
      }
    };
    const record = { element, original, read, write };
    restored.set(widget, record);
    return record;
  }

  function restore(record) {
    if (!record.element.isConnected) return;
    try { record.write(record.original); } catch { /* The widget can be disposed during navigation. */ }
  }

  async function apply() {
    const current = ++revision;
    const root = document.documentElement;
    if (!root) return;
    const style = getComputedStyle(root);
    const aliases = {
      code: style.getPropertyValue("--scifacet-code-aliases").trim(),
      terminal: style.getPropertyValue("--scifacet-terminal-aliases").trim()
    };
    const sample = { English: "Ag09", Chinese: "科学文本" };
    const pending = Object.values(aliases).flatMap((value) => value.split(",").filter(Boolean)).map((name) => {
      const language = name.split("-").at(-1);
      return document.fonts?.load("13px " + name, sample[language]);
    });
    await Promise.allSettled(pending);
    if (closed || revision !== current) return;

    for (const [widget, record] of restored) {
      if (!record.element.isConnected) restored.delete(widget);
    }
    for (const element of document.querySelectorAll(selector)) {
      const terminal = element.classList.contains("xterm");
      const role = terminal ? "terminal" : "code";
      if (!aliases[role] && !restored.size) continue;
      try {
        const widget = widgetFor(element);
        if (!widget) continue;
        if (!aliases[role]) {
          const record = restored.get(widget);
          if (record) { restore(record); restored.delete(widget); }
          continue;
        }
        const record = state(widget, element, terminal);
        const fallback = record.original || (terminal ? "monospace" : '"Google Sans Code", Consolas, monospace');
        const choice = aliases[role] + "," + fallback;
        if (record.read() !== choice) record.write(choice);
      } catch { /* A closed tab will be initialized independently when it reopens. */ }
    }
  }

  function schedule() {
    ++revision;
    if (closed || frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      void apply();
    });
  }

  function boot() {
    if (closed || observer || !document.body) return;
    observer = new MutationObserver((records) => {
      if (!document.getElementById("scifacet-client-fonts") && !restored.size) return;
      if (records.some((record) => [...record.addedNodes, ...record.removedNodes].some((node) =>
        node.nodeType === Node.ELEMENT_NODE && (node.matches(selector) || node.querySelector(selector))))) schedule();
    });
    observer.observe(document.body, { childList: true, subtree: true });
    document.addEventListener("scifacet-client-fonts-changed", schedule);
    schedule();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot, { once: true });
  else boot();
  return () => {
    closed = true;
    ++revision;
    cancelAnimationFrame(frame);
    observer?.disconnect();
    document.removeEventListener("DOMContentLoaded", boot);
    document.removeEventListener("scifacet-client-fonts-changed", schedule);
    for (const record of restored.values()) restore(record);
    restored.clear();
  };
}
