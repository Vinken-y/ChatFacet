export function mountNative({ owner, css, panelCss = css, template, mountPanel, mountClientFonts }) {
  if (window.top !== window || globalThis.__scifacetDispose) return;
  const clientFonts = mountClientFonts?.();
  const pending = new Map();
  let nextId = 0;
  let settings = {};
  let toolbarSelection;
  let translation;
  let toastTimer;
  let scheduled = false;
  let panel;
  let panelController;
  let heartbeat;
  let checkingHeartbeat = false;
  let route = location.pathname;
  let observer;
  let disposed = false;

  const host = document.createElement("div");
  host.id = "scifacet-native-ui";
  const previous = document.getElementById(host.id);
  if (previous?.dataset.scifacetLive === "true") return;
  previous?.remove();
  host.dataset.scifacetLive = "true";
  if (owner) host.dataset.scifacetOwner = owner;
  host.dataset.scifacetHeartbeat = String(Date.now());
  const shadow = host.attachShadow({ mode: "closed" });
  const style = document.createElement("style");
  style.textContent = css;
  shadow.append(style);

  function node(tag, className, text) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text) el.textContent = text;
    return el;
  }

  function button(text, action, handler) {
    const el = node("button", "sf-overlay-button", text);
    el.type = "button";
    el.dataset.action = action;
    el.onclick = handler;
    return el;
  }

  function request(method, data = {}, stream) {
    const id = ++nextId;
    let entry;
    const promise = new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        pending.delete(id);
        globalThis.scifacetNativeRpc?.(JSON.stringify({ method: "cancel", id: ++nextId, data: { id } }));
        reject(new Error("ChatFacet 响应超时，请重试"));
      }, stream ? 120_000 : method === "heartbeat" ? 5000 : 18_000);
      entry = { resolve, reject, timeout, stream };
      pending.set(id, entry);
      try { globalThis.scifacetNativeRpc(JSON.stringify({ id, method, data })); }
      catch (error) { clearTimeout(timeout); pending.delete(id); reject(error); }
    });
    promise.cancel = () => {
      if (!pending.delete(id)) return;
      clearTimeout(entry.timeout);
      globalThis.scifacetNativeRpc?.(JSON.stringify({ method: "cancel", id: ++nextId, data: { id } }));
      entry.reject(new DOMException("已停止", "AbortError"));
    };
    return promise;
  }

  globalThis.__scifacetDeliver = ({ id, event, data }) => {
    if (event === "settings") {
      update(data);
      panelController?.apply(data);
      return;
    }
    if (event === "focused") return document.hasFocus();
    if (event === "pageOpen") return Boolean(panel?.isConnected);
    if (event === "openPanel") {
      if (location.pathname !== "/scifacet") document.dispatchEvent(new Event("scifacet-open-native-page"));
      attachPanel();
      return true;
    }
    const entry = pending.get(id);
    if (!entry) return;
    if (event === "delta" || event === "meta") {
      entry.stream?.(event, data);
      return;
    }
    pending.delete(id);
    clearTimeout(entry.timeout);
    if (event === "error") entry.reject(new Error(data));
    else entry.resolve(data);
  };

  const capsule = node("div", "sf-capsule");
  capsule.setAttribute("role", "toolbar");
  capsule.setAttribute("aria-label", "ChatFacet 划词工具");
  capsule.hidden = true;
  capsule.addEventListener("pointerdown", (event) => event.preventDefault());

  const copyLabel = "复制到 Word";
  let copyState;
  function setCopyLabel(label, detail = "") {
    const merged = menuItems.get(word);
    for (const control of [word, merged]) {
      const target = control === word ? word : control.firstElementChild;
      if (label === copyLabel) control.style.removeProperty("min-width");
      else if (control.isConnected && !control.style.minWidth) {
        const width = control.getBoundingClientRect().width;
        if (width) control.style.minWidth = width + "px";
      }
      target.textContent = label;
      control.title = detail;
    }
  }

  function resetCopy() {
    if (!copyState) return;
    clearTimeout(copyState.timer);
    copyState = undefined;
    setCopyLabel(copyLabel);
  }

  const word = button(copyLabel, "word", async () => {
    if (!toolbarSelection || word.hidden || copyState?.busy) return;
    const selected = readSelection("word");
    if (!selected) { notify("选区为空或内容过长，请重新选择", true); return; }
    resetCopy();
    const state = copyState = { busy: true, bounds: selected.bounds };
    state.timer = setTimeout(() => setCopyLabel("复制中…"), 150);
    try {
      const result = await request("selectionToWord", { text: selected.text, html: selected.html });
      if (state !== copyState) return;
      clearTimeout(state.timer);
      state.busy = false;
      const detail = [
        result.mathmlCount && result.mathmlCount + " 个可编辑公式",
        result.unconvertedFormulaCount && result.unconvertedFormulaCount + " 个公式保留原文"
      ].filter(Boolean).join("，");
      setCopyLabel("已复制", detail);
      state.timer = setTimeout(resetCopy, 1600);
    } catch (error) {
      if (state !== copyState) return;
      resetCopy();
      notify(error.message, true);
    }
  });
  word.setAttribute("aria-live", "polite");
  const translate = button("翻译", "translate", () => {
    if (!toolbarSelection) return;
    const selected = readSelection("translate");
    if (!selected) return;
    if (!nativePill) hideCapsule();
    showTranslation(selected);
  });
  capsule.append(word, translate);
  const toast = node("div", "sf-toast");
  toast.setAttribute("role", "status");
  toast.hidden = true;
  shadow.append(capsule, toast);

  const pageSelector = "#scifacet-native-page";
  const chatSelector = '[data-testid="conversation-view"]';
  const bodySelector = '[data-testid="agent-response"],[data-testid="user-message-content"]';
  const mathSelector = ".katex-display,.katex,math";

  function notify(message, error = false) {
    clearTimeout(toastTimer);
    toast.textContent = message;
    toast.dataset.error = String(error);
    toast.hidden = false;
    toastTimer = setTimeout(() => { toast.hidden = true; }, error ? 5200 : 2500);
  }

  function attachPanel() {
    const outlet = document.querySelector(pageSelector);
    if (!outlet || location.pathname !== "/scifacet") return;
    if (!panel) {
      panel = node("div");
      panel.id = "scifacet-native-content";
      panel.style.cssText = "display:block;height:100%;width:100%;min-width:0;";
      const content = panel.attachShadow({ mode: "closed" });
      const style = node("style");
      style.textContent = panelCss;
      const parsed = new DOMParser().parseFromString(template, "text/html");
      content.append(style, ...parsed.body.childNodes);
      panelController = mountPanel(content, request);
    }
    if (panel.parentNode !== outlet) outlet.append(panel);
  }

  function asElement(value) {
    return value?.nodeType === Node.ELEMENT_NODE ? value : value?.parentElement;
  }

  function highestMath(container) {
    let math = asElement(container)?.closest(mathSelector);
    while (math?.parentElement?.closest(mathSelector)) math = math.parentElement.closest(mathSelector);
    return math;
  }

  function readSelection(action) {
    const selection = window.getSelection();
    if (!selection?.rangeCount || selection.isCollapsed) return;
    const range = selection.getRangeAt(0).cloneRange();
    const bounds = [range.startContainer, range.startOffset, range.endContainer, range.endOffset];
    const start = asElement(range.startContainer);
    const end = asElement(range.endContainer);
    const conversation = start?.closest(chatSelector);
    if (!conversation || conversation !== end?.closest(chatSelector) ||
        (action && conversation !== toolbarSelection?.conversation) ||
        !start.closest(bodySelector) || !end.closest(bodySelector) ||
        start.closest("button,input,textarea,[contenteditable],a[role=button]") ||
        end.closest("button,input,textarea,[contenteditable],a[role=button]")) return;
    const startMath = highestMath(range.startContainer);
    const endMath = highestMath(range.endContainer);
    if (startMath) range.setStartBefore(startMath);
    if (endMath) range.setEndAfter(endMath);
    const rect = range.getBoundingClientRect();
    if (!rect.width && !rect.height) return;
    // Dragging, scrolling and resizing only need geometry. Read the current
    // text at click time and clone formula markup only for Word.
    if (!action) return { rect, conversation, bounds };
    const raw = selection.toString().trim();
    if (raw.length > 250_000) return;
    let text = raw;
    if (startMath && startMath === endMath) {
      text = startMath.querySelector('annotation[encoding="application/x-tex"]')?.textContent?.trim() || raw;
    }
    if (action === "translate") return { text, rect };
    const container = node("div");
    container.append(range.cloneContents());
    for (const el of container.querySelectorAll("button,input,textarea,script,style,iframe,video,audio,[aria-hidden=true]:not(.katex):not(.katex-html):not(.katex-html *)")) el.remove();
    for (const math of container.querySelectorAll(".katex[aria-hidden=true]")) math.removeAttribute("aria-hidden");
    const html = container.innerHTML;
    if ((!text && !container.querySelector("math,.katex")) || html.length > 1_200_000) return;
    return { html, text, bounds };
  }

  function position(element, rect, fromAbove) {
    const space = 8;
    const box = element.getBoundingClientRect();
    const maxLeft = Math.max(space, innerWidth - box.width - space);
    const left = Math.max(space, Math.min(rect.left, maxLeft));
    const above = rect.top - box.height - space;
    const below = rect.bottom + space;
    const preferAbove = fromAbove ? (above >= space || below + box.height > innerHeight) : below + box.height > innerHeight;
    const top = Math.min(Math.max(space, preferAbove ? above : below), Math.max(space, innerHeight - box.height - space));
    element.style.left = left + "px";
    element.style.top = top + "px";
  }

  // AGY renders this popup asynchronously, inside the selected conversation.
  const pillSelector = ".selection-quote-popup > .agy-selection-pill";
  let nativePill;
  let fallbackTimer;
  const menuStyle = node("style");
  menuStyle.textContent = `
    .selection-quote-popup:has(> .agy-selection-pill > [data-scifacet-action]) {
      width: max-content;
      margin-left: min(0px, calc(100% - var(--sf-menu-end, 0px)));
    }
    .agy-selection-pill:has(> [data-scifacet-action]) { flex-wrap: wrap; }
    .agy-selection-pill > [data-scifacet-action] { flex-grow: 1; }
  `;

  function nativeButton(action) {
    const item = node("button");
    item.type = "button";
    item.dataset.scifacetAction = action.dataset.action;
    if (action === word) item.setAttribute("aria-live", "polite");
    item.append(node("span", "text-sm whitespace-nowrap", action.textContent));
    item.addEventListener("click", (event) => {
      event.stopPropagation();
      // A page script must not trigger clipboard writes or translation.
      if (!event.isTrusted || action.hidden || !nativePill?.contains(item)) return;
      if (!toolbarSelection?.conversation.contains(item)) return;
      action.click();
    });
    return item;
  }
  const menuItems = new Map([[word, nativeButton(word)], [translate, nativeButton(translate)]]);

  // AGY calculates left using only its own buttons. Fit the expanded pill
  // within the same 8px gutters without overwriting React's inline left.
  function fitMenu() {
    const popup = nativePill?.parentElement;
    if (!popup) return;
    const end = (parseFloat(popup.style.left) || 0) + popup.offsetWidth + 8;
    if (popup.style.getPropertyValue("--sf-menu-end") !== end + "px") {
      popup.style.setProperty("--sf-menu-end", end + "px");
    }
  }
  const menuResize = typeof ResizeObserver === "function" ? new ResizeObserver(fitMenu) : null;
  const menuMove = new MutationObserver(fitMenu);

  function detachMenu() {
    if (!nativePill) return;
    menuMove.disconnect();
    menuResize?.disconnect();
    nativePill.parentElement?.style.removeProperty("--sf-menu-end");
    for (const item of menuItems.values()) item.remove();
    menuStyle.remove();
    nativePill = undefined;
  }

  function syncMenu() {
    const chat = toolbarSelection?.conversation;
    const quote = chat?.querySelector(pillSelector + ' > button[data-testid="selection-quote-button"]');
    const pill = quote?.parentElement;
    if (nativePill !== pill) detachMenu();
    if (!pill) return false;
    clearTimeout(fallbackTimer);
    fallbackTimer = undefined;
    capsule.hidden = true;
    if (!nativePill) {
      nativePill = pill;
      document.head.append(menuStyle);
      menuResize?.observe(pill.parentElement);
      menuMove.observe(pill.parentElement, { attributes: true, attributeFilter: ["style"] });
    }
    const sibling = pill.querySelector('[data-testid="selection-btw-button"]');
    const classes = sibling?.className || quote.className.replace(/\b(flex-1|min-w-0)\b/g, "") + " border-l border-border shrink-0";
    let previous = sibling || quote;
    for (const [action, item] of menuItems) {
      if (action.hidden) { item.remove(); continue; }
      if (item.className !== classes) item.className = classes;
      if (previous.nextElementSibling !== item) previous.after(item);
      previous = item;
    }
    fitMenu();
    return true;
  }

  function hideCapsule() {
    resetCopy();
    clearTimeout(fallbackTimer);
    fallbackTimer = undefined;
    detachMenu();
    capsule.hidden = true;
    toolbarSelection = undefined;
  }

  function handleSelection() {
    if (disposed || (!settings.wordCopyEnabled && !settings.translateEnabled)) { hideCapsule(); return; }
    const selected = readSelection();
    if (!selected || selected.rect.bottom < 0 || selected.rect.top > innerHeight) { hideCapsule(); return; }
    if (copyState && (word.hidden || copyState.bounds.some((value, i) => value !== selected.bounds[i]))) resetCopy();
    const sameMenu = nativePill?.isConnected && toolbarSelection?.conversation === selected.conversation;
    toolbarSelection = selected;
    if (sameMenu && [...menuItems].every(([action, item]) => action.hidden !== item.isConnected)) return;
    if (syncMenu()) return;
    if (!capsule.hidden) position(capsule, selected.rect, true);
    else if (!fallbackTimer) {
      fallbackTimer = setTimeout(() => {
        fallbackTimer = undefined;
        if (!toolbarSelection || syncMenu()) return;
        capsule.hidden = false;
        position(capsule, toolbarSelection.rect, true);
      }, 120);
    }
  }

  function schedule() {
    if (scheduled || disposed) return;
    if (!toolbarSelection && (window.getSelection()?.isCollapsed ||
        (!settings.wordCopyEnabled && !settings.translateEnabled))) return;
    scheduled = true;
    requestAnimationFrame(() => { scheduled = false; handleSelection(); });
  }

  const replyBoldStyle = node("style");
  replyBoldStyle.id = "scifacet-reply-bold-style";

  function updateReplyBoldColor() {
    const { replyBoldColorEnabled, replyBoldColor } = settings;
    const color = replyBoldColor === "accent" ? "var(--primary, #2457a6)" : replyBoldColor;
    if (!replyBoldColorEnabled || (replyBoldColor !== "accent" &&
        (typeof color !== "string" || !/^#[\da-f]{6}$/i.test(color)))) {
      replyBoldStyle.remove();
      return;
    }
    // Keep mixed runs with their native link, code and equation colors.
    const protectedContent = ":where(a,pre,code,math,.katex,button,[role=button])";
    const selector = '[data-testid="agent-response"] [data-markdown-root] :is(strong,b)'
      + ':not(:where(h1,h2,h3,h4,h5,h6) *):not(' + protectedContent + ' *):not(:has(' + protectedContent + '))';
    replyBoldStyle.textContent = selector + " {color:" + color + "}";
    if (!replyBoldStyle.isConnected) document.head.append(replyBoldStyle);
  }

  function update(prefs) {
    settings = prefs || {};
    updateReplyBoldColor();
    clientFonts?.apply(settings);
    word.hidden = !settings.wordCopyEnabled;
    translate.hidden = !settings.translateEnabled;
    if (translation && !settings.translateEnabled) closeTranslation();
    schedule();
  }

  function closeTranslation() {
    translation?.close();
    translation = undefined;
  }

  function showTranslation(selected) {
    if (!selected.text) { notify("选区没有可翻译的文本", true); return; }
    closeTranslation();
    const card = node("section", "sf-translation");
    card.setAttribute("aria-label", "ChatFacet 翻译");
    card.style.width = (settings.translateCardWidth || 430) + "px";
    const head = node("div", "sf-translation-head");
    const title = node("strong", "", "NextAI");
    let locked = Boolean(settings.translateAutoPin);
    let preferredPosition = locked ? settings.translatePinnedPosition : null;
    let drag;
    const pin = button(locked ? "取消固定" : "固定", "pin", () => {
      locked = !locked;
      pin.textContent = locked ? "取消固定" : "固定";
      pin.setAttribute("aria-pressed", String(locked));
      savePinPosition();
    });
    pin.setAttribute("aria-pressed", String(locked));
    const close = button("关闭", "close", closeTranslation);
    title.title = "拖动标题栏移动翻译窗";
    head.append(title);
    const actions = node("div", "sf-translation-controls");
    const mode = node("select");
    mode.setAttribute("aria-label", "处理模式");
    for (const [key, label] of [["translate", "翻译"], ["polishing", "润色"], ["summarize", "总结"], ["analyze", "解释"]]) mode.append(new Option(label, key));
    mode.value = settings.translateDefaultMode || "translate";
    const lang = node("select");
    lang.setAttribute("aria-label", "目标语言");
    for (const [key, label] of [["auto", "自动"], ["zh-Hans", "简体中文"], ["zh-Hant", "繁體中文"], ["en", "English"], ["ja", "日本語"], ["ko", "한국어"], ["fr", "Français"], ["de", "Deutsch"]]) lang.append(new Option(label, key));
    lang.value = settings.translateTargetLang || "auto";
    const meta = node("div");
    meta.dataset.meta = "";
    meta.setAttribute("role", "status");
    const output = node("div");
    output.dataset.output = "";
    let textSize = 12;
    let adjustedSize = false;
    const smaller = button("A−", "font-smaller", () => adjustFont(-1));
    const larger = button("A+", "font-larger", () => adjustFont(1));
    smaller.setAttribute("aria-label", "缩小译文字号");
    larger.setAttribute("aria-label", "放大译文字号");
    smaller.title = "缩小译文字号";
    larger.title = "放大译文字号";
    const fontControls = node("div", "sf-translation-fonts");
    fontControls.setAttribute("role", "group");
    fontControls.setAttribute("aria-label", "译文字号");
    fontControls.append(smaller, larger);
    head.append(fontControls, pin, close);

    function setFontSize(size) {
      textSize = Math.max(9, Math.min(Math.round(size), 30));
      output.style.fontSize = textSize + "px";
      smaller.disabled = textSize <= 9;
      larger.disabled = textSize >= 30;
    }

    function saveTranslationSettings(patch, failureMessage) {
      settings = { ...settings, ...patch };
      panelController?.apply(settings);
      void request("updateSettings", patch).catch(() => notify(failureMessage, true));
    }

    function adjustFont(change) {
      adjustedSize = true;
      setFontSize(textSize + change);
      saveTranslationSettings({ translateFontSize: textSize }, "译文字号保存失败");
    }

    setFontSize(settings.translateFontSize || 12);
    const source = node("details");
    source.append(node("summary", "", "原文"), node("div", "", selected.text));
    source.hidden = !settings.translateShowSource;

    let run;
    let complete = "";
    const stop = button("停止", "stop", () => {
      run?.cancel();
      meta.textContent = "已停止";
      stop.disabled = true;
    });
    const copy = button("复制", "copy", async () => {
      try { await request("copyText", { text: complete }); notify("已复制译文"); }
      catch (error) { notify(error.message, true); }
    });
    const rerun = button("重新处理", "rerun", start);
    actions.append(mode, lang, rerun, stop, copy);
    const content = node("div", "sf-translation-content");
    content.tabIndex = 0;
    content.setAttribute("role", "region");
    content.setAttribute("aria-label", "译文内容");
    content.append(output, source, meta);
    content.addEventListener("wheel", (event) => event.stopPropagation(), { passive: true });
    card.append(head, actions, content);
    shadow.append(card);
    if (!preferredPosition) {
      const { left, top, bottom } = selected.rect;
      const menuBottom = nativePill?.getBoundingClientRect().bottom || 0;
      position(card, { left, top, bottom: Math.max(bottom, menuBottom) }, false);
    }

    const viewport = window.visualViewport;
    function keepInView(left, top) {
      const width = viewport?.width || innerWidth;
      const height = viewport?.height || innerHeight;
      const minLeft = (viewport?.offsetLeft || 0) + 8;
      const minTop = (viewport?.offsetTop || 0) + 8;
      card.style.maxWidth = Math.max(1, width - 16 - Math.min(48, width * .12)) + "px";
      card.style.maxHeight = Math.max(1, height - 16 - Math.min(160, height * .25)) + "px";
      const rect = card.getBoundingClientRect();
      const maxLeft = Math.max(minLeft, minLeft + width - 16 - rect.width);
      const maxTop = Math.max(minTop, minTop + height - 16 - rect.height);
      card.style.left = Math.min(Math.max(left ?? rect.left, minLeft), maxLeft) + "px";
      card.style.top = Math.min(Math.max(top ?? rect.top, minTop), maxTop) + "px";
    }
    function savePinPosition() {
      const rect = card.getBoundingClientRect();
      preferredPosition = locked ? { left: Math.max(0, Math.round(rect.left)), top: Math.max(0, Math.round(rect.top)) } : null;
      saveTranslationSettings({ translateAutoPin: locked, translatePinnedPosition: preferredPosition }, "翻译窗位置保存失败");
    }

    const keepVisible = () => {
      const anchor = drag ? null : preferredPosition;
      keepInView(anchor?.left, anchor?.top);
    };
    const cardSize = typeof ResizeObserver === "function" ? new ResizeObserver(keepVisible) : null;
    cardSize?.observe(card);
    window.addEventListener("resize", keepVisible);
    viewport?.addEventListener("resize", keepVisible);
    viewport?.addEventListener("scroll", keepVisible);
    keepVisible();
    if (locked && !preferredPosition) savePinPosition();

    head.addEventListener("pointerdown", (event) => {
      if (event.button !== 0 || event.target.closest("button")) return;
      event.preventDefault();
      const rect = card.getBoundingClientRect();
      drag = { pointer: event.pointerId, x: event.clientX - rect.left, y: event.clientY - rect.top };
      head.setPointerCapture(event.pointerId);
      card.dataset.dragging = "true";
    });
    head.addEventListener("pointermove", (event) => {
      if (drag?.pointer === event.pointerId) keepInView(event.clientX - drag.x, event.clientY - drag.y);
    });
    head.addEventListener("lostpointercapture", (event) => {
      if (drag?.pointer !== event.pointerId) return;
      drag = undefined;
      delete card.dataset.dragging;
      if (locked && card.isConnected) savePinPosition();
    });

    translation = {
      pinned: () => locked,
      close() {
        run?.cancel();
        cardSize?.disconnect();
        window.removeEventListener("resize", keepVisible);
        viewport?.removeEventListener("resize", keepVisible);
        viewport?.removeEventListener("scroll", keepVisible);
        card.remove();
      }
    };

    async function start() {
      run?.cancel();
      complete = "";
      output.textContent = "";
      stop.disabled = false;
      copy.disabled = true;
      meta.textContent = "正在处理…";
      const current = request("translate", { text: selected.text, mode: mode.value, targetLang: lang.value }, (event, data) => {
        if (event === "meta") {
          meta.textContent = [data.provider, data.model].filter(Boolean).join(" / ");
          if (!adjustedSize && !settings.translateFontSize && Number.isFinite(data.fontSize)) setFontSize(data.fontSize);
        } else if (typeof data === "string") {
          complete += data;
          output.textContent = complete;
          copy.disabled = false;
        }
      });
      run = current;
      try {
        await current;
        if (run === current && !complete) meta.textContent = "服务商没有返回内容";
      } catch (error) {
        if (run === current && error.name !== "AbortError") meta.textContent = error.message;
      } finally {
        if (run === current) stop.disabled = true;
      }
    }

    void start();
  }

  function attachDocument() {
    if (disposed || !document.body) return;
    if (!host.isConnected) document.body.append(host);
    attachPanel();
    if (route !== location.pathname) {
      panelController?.closeFontMenu();
      route = location.pathname;
      hideCapsule();
      if (!translation?.pinned()) closeTranslation();
    }
  }

  function handleOutside(event) {
    const element = event.target;
    if (element === host || event.composedPath().includes(host)) return;
    if (translation && !translation.pinned()) closeTranslation();
  }

  function handleEscape(event) {
    if (event.key !== "Escape" || event.defaultPrevented) return;
    if (translation) closeTranslation();
    else hideCapsule();
  }

  function boot() {
    if (disposed || observer || !document.documentElement) return;
    attachDocument();
    observer = new MutationObserver((changes) => {
      if (!host.isConnected || route !== location.pathname || (location.pathname === "/scifacet" && !panel?.isConnected)) attachDocument();
      if (!toolbarSelection) return;
      if (nativePill && (!nativePill.isConnected || changes.some(change => change.target === nativePill))) {
        if (!syncMenu()) schedule();
      } else if (!nativePill && changes.some(change => Array.from(change.addedNodes).some(el =>
        el.nodeType === 1 && (el.matches(pillSelector) || el.querySelector(pillSelector))))) {
        syncMenu();
      }
    });
    observer.observe(document.documentElement, { childList: true, subtree: true });
    document.addEventListener("selectionchange", schedule);
    document.addEventListener("pointerup", schedule);
    document.addEventListener("pointerdown", handleOutside, true);
    document.addEventListener("keydown", handleEscape);
    window.addEventListener("scroll", schedule, true);
    window.addEventListener("resize", schedule);
    void request("settings").then(update).catch(() => {});
    heartbeat = setInterval(async () => {
      if (checkingHeartbeat || disposed) return;
      checkingHeartbeat = true;
      try {
        await request("heartbeat");
        host.dataset.scifacetHeartbeat = String(Date.now());
      }
      catch {
        if (!disposed) {
          globalThis.__scifacetDispose();
          document.dispatchEvent(new Event("scifacet-native-runtime-ended"));
        }
      } finally { checkingHeartbeat = false; }
    }, 5000);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot, { once: true });
  else boot();
  globalThis.__scifacetDispose = () => {
    disposed = true;
    observer?.disconnect();
    hideCapsule();
    document.removeEventListener("DOMContentLoaded", boot);
    document.removeEventListener("selectionchange", schedule);
    document.removeEventListener("pointerup", schedule);
    document.removeEventListener("pointerdown", handleOutside, true);
    document.removeEventListener("keydown", handleEscape);
    window.removeEventListener("scroll", schedule, true);
    window.removeEventListener("resize", schedule);
    closeTranslation();
    clearTimeout(toastTimer);
    for (const entry of pending.values()) {
      clearTimeout(entry.timeout);
      entry.reject(new DOMException("ChatFacet 已退出", "AbortError"));
    }
    pending.clear();
    clearInterval(heartbeat);
    panelController?.closeFontMenu();
    panel?.remove();
    replyBoldStyle.remove();
    clientFonts?.dispose();
    host.remove();
    delete globalThis.__scifacetDeliver;
    delete globalThis.__scifacetDispose;
  };
}
