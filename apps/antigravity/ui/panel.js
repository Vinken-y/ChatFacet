export function mountPanel(root, api) {
  const fields = [...root.querySelectorAll("input[name], select[name]")];
  const status = root.querySelector("[data-status]");
  const provider = root.querySelector("[data-provider]");
  const search = root.querySelector("[data-settings-search]");
  const categories = [...root.querySelectorAll("[data-category]")];
  const groups = [...root.querySelectorAll("[data-group]")];
  const empty = root.querySelector("[data-search-empty]");
  const colorPresets = [...root.querySelectorAll("[data-color-preset]")];
  const customColor = root.querySelector("[data-custom-color]");
  const fontControls = [...root.querySelectorAll("[data-font-setting]")];
  const menu = root.querySelector("#sf-font-menu");
  const fontSearch = root.querySelector("[data-font-search]");
  const fontOptions = root.querySelector("[data-font-options]");
  let activeFont;
  let fonts = [];
  const fontStatus = root.querySelector("[data-font-status]");
  let fontCatalog;
  let selectedCategory = "selection";
  let current = {};
  let saveQueue = Promise.resolve();

  function show(message, error = false) {
    status.textContent = message;
    status.dataset.error = String(error);
  }

  function options(name, values) {
    const select = root.querySelector('[name="' + name + '"]');
    for (const [value, label] of values) select.append(new Option(label, value));
  }

  options("translateDefaultMode", [["translate", "翻译"], ["polishing", "润色"], ["summarize", "总结"], ["analyze", "解释"]]);
  options("translateTargetLang", [["auto", "自动（中↔英）"], ["zh-Hans", "简体中文"], ["zh-Hant", "繁體中文"], ["en", "English"], ["ja", "日本語"], ["ko", "한국어"], ["fr", "Français"], ["de", "Deutsch"]]);

  function apply(prefs) {
    current = prefs;
    const color = prefs.replyBoldColor?.toLowerCase() ?? "#2457a6";
    const preset = colorPresets.find((button) => button.dataset.colorPreset === color);
    for (const button of colorPresets) button.setAttribute("aria-pressed", String(button === preset));
    customColor.dataset.selected = String(!preset);
    const hex = color === "accent" ? "#2457a6" : color;
    customColor.style.setProperty("--sf-selected-color", hex);
    for (const field of fields) {
      if (field.type === "checkbox") field.checked = Boolean(prefs[field.name]);
      else if (field.type === "color") field.value = hex;
      else field.value = prefs[field.name] ?? "";
    }
    refreshFontLabels();
  }

  async function refreshProvider() {
    provider.textContent = "正在读取配置…";
    try {
      const result = await api("nextaiStatus");
      provider.textContent = result.ok ? [result.provider, result.model].filter(Boolean).join(" / ") : result.error;
    } catch {
      provider.textContent = "无法读取 NextAI 配置";
    }
  }

  function filterSettings() {
    const query = search.value.trim().toLocaleLowerCase();
    let found = 0;
    for (const group of groups) {
      let matches = 0;
      const category = categories.find((item) => item.dataset.category === group.dataset.group);
      for (const row of group.querySelectorAll("[data-setting-row]")) {
        row.hidden = Boolean(query && !(category.textContent + " " + row.textContent).toLocaleLowerCase().includes(query));
        if (!row.hidden) ++matches;
      }
      group.hidden = query ? matches === 0 : group.dataset.group !== selectedCategory;
      category.setAttribute("aria-selected", String(!query && category.dataset.category === selectedCategory));
      if (!group.hidden) found += matches;
    }
    empty.hidden = found > 0;
  }

  function positionFontMenu() {
    if (!activeFont) return;
    const rect = activeFont.getBoundingClientRect();
    if (!rect.width || !menu.isConnected) {
      closeFontMenu();
      return;
    }
    const gap = 5;
    const pad = 8;
    const width = Math.min(Math.max(rect.width, 188), innerWidth - pad * 2);
    const below = innerHeight - rect.bottom - gap - pad;
    const above = rect.top - gap - pad;
    const opensAbove = below < 212 && above > below;
    menu.style.width = width + "px";
    menu.style.left = Math.min(Math.max(pad, rect.left), innerWidth - width - pad) + "px";
    menu.style.setProperty("--sf-font-list-height", Math.max(55, Math.min(176, (opensAbove ? above : below) - 46)) + "px");
    menu.style.top = opensAbove ? "auto" : rect.bottom + gap + "px";
    menu.style.bottom = opensAbove ? innerHeight - rect.top + gap + "px" : "auto";
  }

  function showFontOptions() {
    if (!activeFont) return;
    const term = fontSearch.value.trim();
    const query = term.toLocaleLowerCase();
    const matching = fonts.filter(({ name, label }) =>
      !query || name.toLocaleLowerCase().includes(query) || label.toLocaleLowerCase().includes(query));
    const choices = query ? matching.slice() : [{ name: "", label: "跟随客户端" }, ...matching];
    if (term && !fonts.some(({ name }) => name.toLocaleLowerCase() === query)) {
      choices.push({ name: term, label: "使用「" + term + "」" });
    }
    const selected = current[activeFont.dataset.fontSetting] || "";
    const fragment = document.createDocumentFragment();
    for (const { name, label } of choices) {
      const option = document.createElement("button");
      option.type = "button";
      option.className = "sf-font-option";
      option.tabIndex = -1;
      option.dataset.fontOption = name;
      option.setAttribute("role", "option");
      option.setAttribute("aria-selected", String(name === selected));
      const text = document.createElement("span");
      text.textContent = label;
      option.append(text);
      const check = document.createElement("span");
      check.className = "sf-font-check";
      check.textContent = "✓";
      check.setAttribute("aria-hidden", "true");
      option.append(check);
      fragment.append(option);
    }
    fontOptions.replaceChildren(fragment);
    fontOptions.scrollTop = 0;
  }

  function loadFonts() {
    if (!menu || fontCatalog) return;
    fontStatus.hidden = false;
    fontStatus.textContent = "正在读取本机字体…";
    fontCatalog = api("localFonts").then((rows) => {
      fonts = rows;
      refreshFontLabels();
      showFontOptions();
      fontStatus.textContent = rows.length ? "" : "可以在菜单中手动输入字体名称。";
      fontStatus.hidden = Boolean(rows.length);
    }).catch(() => {
      fontCatalog = undefined;
      fontStatus.textContent = "暂时无法读取本机字体。可在菜单中手动输入。";
    });
  }

  function refreshFontLabels() {
    for (const control of fontControls) {
      const name = current[control.dataset.fontSetting] || "";
      const label = fonts.find((font) => font.name === name)?.label || name;
      control.dataset.fontValue = name;
      control.querySelector("span").textContent = label || "跟随客户端";
      control.title = label || "跟随客户端";
    }
  }

  function resetFontMenu() {
    activeFont?.setAttribute("aria-expanded", "false");
    activeFont = undefined;
    root.querySelector(".sf-panel").removeEventListener("scroll", positionFontMenu);
    window.removeEventListener("resize", positionFontMenu);
  }

  function closeFontMenu() {
    if (activeFont) menu.hidePopover();
    resetFontMenu();
  }

  function openFontMenu(button) {
    if (activeFont === button) {
      closeFontMenu();
      return;
    }
    activeFont?.setAttribute("aria-expanded", "false");
    activeFont = button;
    button.setAttribute("aria-expanded", "true");
    fontSearch.value = "";
    showFontOptions();
    if (!menu.matches(":popover-open")) menu.showPopover();
    positionFontMenu();
    root.querySelector(".sf-panel").addEventListener("scroll", positionFontMenu, { passive: true });
    window.addEventListener("resize", positionFontMenu, { passive: true });
    fontSearch.focus({ preventScroll: true });
    loadFonts();
  }

  function chooseFont(option) {
    if (!activeFont || !option) return;
    const control = activeFont;
    savePreference(control.dataset.fontSetting, option.dataset.fontOption);
    closeFontMenu();
    control.focus({ preventScroll: true });
  }

  for (const control of fontControls) control.onclick = () => openFontMenu(control);
  menu.addEventListener("beforetoggle", (event) => {
    if (event.newState === "closed") resetFontMenu();
  });
  fontSearch.oninput = showFontOptions;
  fontOptions.addEventListener("wheel", (event) => event.stopPropagation(), { passive: true });
  fontOptions.onclick = (event) => chooseFont(event.target.closest("[data-font-option]"));
  menu.onkeydown = (event) => {
    if (event.isComposing) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      const control = activeFont;
      closeFontMenu();
      control?.focus({ preventScroll: true });
      return;
    }
    const rows = [...fontOptions.children];
    const index = rows.indexOf(event.target);
    let target;
    if (event.key === "ArrowDown") target = rows[Math.min(index + 1, rows.length - 1)];
    else if (event.key === "ArrowUp") target = index <= 0 ? fontSearch : rows[index - 1];
    else if (event.key === "Home" && index >= 0) target = rows[0];
    else if (event.key === "End" && index >= 0) target = rows.at(-1);
    else if (event.key === "Enter" && event.target === fontSearch && rows.length) {
      event.preventDefault();
      chooseFont(rows[0]);
    }
    if (!target) return;
    event.preventDefault();
    target.focus({ preventScroll: true });
    if (target !== fontSearch) target.scrollIntoView({ block: "nearest" });
  };

  for (const category of categories) {
    category.onclick = () => {
      closeFontMenu();
      selectedCategory = category.dataset.category;
      search.value = "";
      filterSettings();
      if (selectedCategory === "fonts") loadFonts();
    };
  }
  search.oninput = filterSettings;
  root.querySelector('[data-command="provider"]').onclick = refreshProvider;

  function savePreference(name, value) {
    saveQueue = saveQueue.then(async () => {
      try {
        apply(await api("updateSettings", { [name]: value }));
        show("设置已保存");
      } catch (error) {
        apply(current);
        show(error.message, true);
      }
    });
  }

  for (const field of fields) {
    field.disabled = true;
    field.onchange = () => {
      const value = field.type === "checkbox" ? field.checked : field.type === "number" ? field.valueAsNumber : field.value;
      savePreference(field.name, field.type === "text" ? value.trim() : value);
    };
  }
  for (const button of colorPresets) {
    button.onclick = () => savePreference("replyBoldColor", button.dataset.colorPreset);
  }

  const ready = api("settings").then((prefs) => {
    apply(prefs);
    for (const field of fields) field.disabled = false;
    for (const button of colorPresets) button.disabled = false;
    for (const control of fontControls) control.disabled = false;
  }).catch((error) => show(error.message, true));
  void refreshProvider();
  return { apply, ready, closeFontMenu };
}
