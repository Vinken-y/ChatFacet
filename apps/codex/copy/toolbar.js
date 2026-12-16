// Codex 26.1212: selectedTextOverlay (JEFL) and segmented actions (nAIe).
function installCopyBar(converter, clipboard, Item) {
  const scope = '[data-app-action-timeline-scroll] [data-markdown-text-style="assistant-message"]';
  const menu = '[role="presentation"][class*="segmented-"]';
  const exclude = 'input,textarea,select,[contenteditable]:not([contenteditable=false]),button,[role=button],pre,[data-markdown-copy="code-block"],[inert]';
  const element = node => node?.nodeType === 1 ? node : node?.parentElement;
  const controls = new AbortController();
  const on = (el, type, fn, capture=false) => el.addEventListener(type, fn, {capture,signal:controls.signal});
  const button = document.createElement('button');
  button.type = 'button';
  button.dataset.localCodexCopy = '';
  button.setAttribute('aria-live','polite');
  const normal = '复制到 Word';
  let state, busy = false, dragging = false, queued=false, disposed=false, reset, limit, waiting=false;
  const mounts = new MutationObserver(records => {
    if (button.isConnected || !state) return;
    if (!waiting) return waitForMenu();
    if (records.some(r=>r.addedNodes.length)) attach();
  });
  function waitForMenu() {
    waiting=true;
    mounts.disconnect();
    clearTimeout(limit);
    // The native selection portal mounts under body. Don't watch the transcript.
    mounts.observe(document.body,{childList:true});
    limit = setTimeout(clear,850);
    attach();
  }
  const changed = new MutationObserver(clear);
  function clear() {
    clearTimeout(reset);
    clearTimeout(limit);
    mounts.disconnect();
    changed.disconnect();
    state = null;
    button.remove();
  }
  function same(s) {
    const sel = window.getSelection();
    if (!s || !s.owner.isConnected || sel?.rangeCount !== 1 || sel.isCollapsed) return false;
    const r = sel.getRangeAt(0);
    return r.startContainer === s.a && r.endContainer === s.b &&
      r.startOffset === s.start && r.endOffset === s.end &&
      s.owner.contains(s.a) && s.owner.contains(s.b);
  }
  function attach() {
    if (!same(state)) return clear();
    let bar, portal;
    for(const host of document.getElementsByClassName('z-floating-chat-annotation')){
      if (!host.classList.contains('fixed')) continue;
      const candidate=host.querySelector(menu);
      if (!candidate) {
        if (waiting) mounts.observe(host,{childList:true,subtree:true});
        continue;
      }
      if (bar) return;
      bar=candidate;
      portal=host;
    }
    if (!bar) return;
    if (bar.closest('[hidden],[inert],[aria-hidden=true],[data-text-file-editor-selection-toolbar],[data-page-selection-toolbar]') ||
        bar.querySelector('form,input,textarea,[data-local-codex-copy]')) return;
    const action = bar.querySelector('button[class*="action-"]');
    if (!action) {
      mounts.observe(bar,{childList:true,subtree:true});
      return;
    }
    // The preceding native divider has last:hidden. It reappears automatically.
    button.className = action.className;
    action.parentElement.append(button);
    waiting=false;
    mounts.disconnect();
    clearTimeout(limit);
    // The portal may be replaced while the selected range stays unchanged.
    // Observe just the menu and the direct children of its ancestors.
    mounts.observe(portal,{childList:true,subtree:true});
    for(let parent=portal.parentElement;parent;parent=parent.parentElement) {
      mounts.observe(parent,{childList:true});
      if(parent===document.body) break;
    }
  }
  function select() {
    const sel = window.getSelection();
    if (dragging || sel?.rangeCount !== 1 || sel.isCollapsed) return;
    const r = sel.getRangeAt(0);
    const a = element(r.startContainer), b = element(r.endContainer);
    const owner = a?.closest(scope);
    if (!owner || b?.closest(scope) !== owner || a.closest(exclude) || b.closest(exclude)) return;
    if (owner.closest('[aria-hidden=true]')) return;
    state = {owner, a:r.startContainer, b:r.endContainer, start:r.startOffset, end:r.endOffset};
    button.textContent = normal;
    button.title = '复制所选文字及完整公式，粘贴到 Word';
    // No text reads or HTML clones before a click. Bound the portal wait.
    changed.observe(element(r.commonAncestorContainer),{childList:true,characterData:true,subtree:true,
      attributes:true,attributeFilter:['data-math-source','data-tex','data-latex','data-math','data-math-display','data-formula','data-equation','display']});
    waitForMenu();
  }
  function schedule() {
    if (dragging || queued || disposed) return;
    // Let the native event handlers run first. No timer and no forced layout.
    queued=true;
    queueMicrotask(()=>{
      queued=false;
      if (disposed || dragging || same(state)) return;
      if (state) clear();
      select();
    });
  }
  on(document,'selectionchange',schedule);
  on(document,'pointerdown',e=>{
    if (button.contains(e.target)) return;
    dragging=true;
    if (state) clear();
  },true);
  on(document,'pointerup',e=>{
    if (button.contains(e.target)) return;
    dragging=false;
    schedule();
  },true);
  on(window,'blur',()=>{dragging=false;clear()});
  on(document,'pointercancel',()=>{dragging=false;clear()},true);
  on(document,'visibilitychange',clear);
  on(document,'keydown',e=>{if(e.key==='Escape')clear()},true);
  on(button,'pointerdown',e=>{e.preventDefault();e.stopPropagation()});
  on(button,'mousedown',e=>{e.preventDefault();e.stopPropagation()});
  on(button,'click',async e=>{
    e.preventDefault();
    e.stopPropagation();
    if (busy || !same(state)) return;
    const current = state;
    clearTimeout(reset);
    busy=true;
    let payload, retry=false;
    try {
      const range = converter.expand(window.getSelection().getRangeAt(0));
      if (!current.owner.contains(range.commonAncestorContainer)) throw Error('选区已改变');
      const fragment = converter.snapshot(range);
      payload = converter.prepare(fragment);
      if (current.retry || (payload.textOnly && typeof clipboard?.writeText==='function')) {
        await clipboard.writeText(payload.latex || payload.plainText);
      } else {
        const html = payload.rich();
        await clipboard.write([new Item({
          'text/html':new Blob([html],{type:'text/html'}),
          'text/plain':new Blob([payload.plainText],{type:'text/plain'})
        })]);
      }
      if (state === current) button.textContent = current.retry ? '已复制文本' : '已复制';
    } catch(err) {
      if (state !== current) return;
      retry = !!payload && !payload.textOnly && !current.retry && typeof clipboard?.writeText === 'function';
      button.textContent = retry ? (payload.latex ? '改复制 LaTeX' : '改复制纯文本') : '无法复制';
      button.title = retry ? 'Word 转换或写入失败。再次点击只复制文本' :
        payload ? '无法写入剪贴板' : err.message;
    } finally {
      busy=false;
      if (state === current) {
        current.retry=retry;
        reset=setTimeout(()=>{
          current.retry=false;
          button.textContent=normal;
          button.title='复制所选文字及完整公式，粘贴到 Word';
        },retry ? 6000 : 1600);
      }
    }
  });
  schedule();
  return ()=>{disposed=true;clear();controls.abort()};
}
