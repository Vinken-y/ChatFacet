function installChatFacet(deps,version,initiallyOn) {
  const toggle=document.createElement('button');
  toggle.type='button';
  toggle.dataset.chatfacetToggle='';
  toggle.textContent='ChatFacet';
  toggle.setAttribute('aria-label','ChatFacet');
  const style=document.createElement('style');
  style.textContent=[
    'button[data-chatfacet-toggle]{box-sizing:border-box;display:inline-flex;align-items:center;',
    'justify-content:center;flex:none;height:22px;padding:0 9px;margin:0 0 0 3px;',
    'font:inherit;font-size:12px;font-weight:500;letter-spacing:.02em;line-height:1;',
    'color:var(--color-text-tertiary,inherit);cursor:pointer;background:transparent;',
    'border:0;border-radius:6px;-webkit-app-region:no-drag;}',
    'button[data-chatfacet-toggle]:hover{color:var(--color-text,inherit)}',
    'button[data-chatfacet-toggle][aria-pressed="true"]{background:#fff;color:#171717;',
    'box-shadow:0 0 0 1px rgba(0,0,0,.14) inset;}',
    'button[data-chatfacet-toggle]:focus-visible{outline:2px solid currentColor;outline-offset:1px}'
  ].join('\n');
  let stop=null,disposed=false,neighbor;
  const header=new MutationObserver(()=>{
    if(disposed || (toggle.isConnected && neighbor?.isConnected &&
       toggle.previousElementSibling===neighbor)) return;
    mount();
  });
  function mount() {
    header.disconnect();
    neighbor=document.querySelector('#application-menu-trigger-help-menu')?.closest('[role=menubar]');
    if (neighbor) {
      neighbor.after(toggle);
      // Watch direct child changes only, including replacement of a title bar.
      for(let parent=neighbor.parentElement;parent;parent=parent.parentElement){
        header.observe(parent,{childList:true});
        if (parent===document.body) break;
      }
    } else {
      toggle.remove();
      // The title bar can be temporarily absent during a route change.
      header.observe(document.body,{childList:true,subtree:true});
    }
  }
  function setEnabled(value) {
    if (disposed) return;
    if (value && !stop) stop=installCopyBar(createConverter(deps),navigator.clipboard,globalThis.ClipboardItem);
    if (!value && stop) {
      stop();
      stop=null;
      deps.releaseKatex();
    }
    toggle.setAttribute('aria-pressed',String(!!stop));
    toggle.title=stop?'ChatFacet 已开启，点击关闭':'ChatFacet 已关闭，点击开启';
  }
  function remove() {
    if (disposed) return;
    setEnabled(false);
    disposed=true;
    header.disconnect();
    toggle.onclick=null;
    toggle.remove();
    style.remove();
  }
  toggle.onclick=e=>{e.stopPropagation();setEnabled(!stop)};
  try {
    document.head.append(style);
    mount();
    setEnabled(initiallyOn);
  } catch(err) {remove();throw err}
  return {version,remove,get enabled(){return !!stop}};
}
