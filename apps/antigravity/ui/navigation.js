// The router discovery and route registration follow Agy Powertools (MIT).
export function mountNavigation(mountFontWidgets) {
  const path = "/scifacet";
  const routeId = "/manager-layout/manager-landing-layout" + path;
  const entryId = "scifacet-native-entry";
  const outletId = "scifacet-native-page";
  const openEvent = "scifacet-open-native-page";
  const stopEvent = "scifacet-native-runtime-ended";
  const navSelector = '[data-testid="sidebar-navigation-items"]';
  if (globalThis.__scifacetNavigationDispose) return true;
  const disposeWidgets = mountFontWidgets?.();
  let router;
  let parent;
  let route;
  let entry;
  let observer;
  let priorPath = "/customizations";

  function findRouter(anchor) {
    const key = Object.keys(anchor).find((property) => property.startsWith("__reactFiber$"));
    for (let child = anchor[key]; child; child = child.return) {
      const value = child.memoizedProps?.value;
      if (child.tag === 10 && typeof value?.navigate === "function" && typeof value?.buildRouteTree === "function") return value;
    }
  }

  function page() {
    return globalThis.React.createElement("main", {
      id: outletId,
      className: "h-full w-full min-h-0 min-w-0 overflow-hidden",
      "aria-label": "ChatFacet",
      "data-testid": outletId
    });
  }

  function loadRoutes() {
    router.routeTree = null;
    router.update({ routeTree: router.options.routeTree });
  }

  async function navigate() {
    if (!router || location.pathname === path) return;
    priorPath = location.pathname;
    await router.navigate({ to: path });
  }

  function createEntry() {
    const link = document.createElement("a");
    link.id = entryId;
    link.href = path;
    link.className = "flex w-full items-center justify-start h-8 min-w-0 gap-1.5 px-2 py-1 rounded-lg text-secondary-foreground hover:bg-sidebar-muted transition-colors duration-150";
    link.style.fontSize = "12px";
    const svg = "http://www.w3.org/2000/svg";
    const icon = document.createElementNS(svg, "svg");
    icon.setAttribute("viewBox", "0 0 24 24");
    icon.setAttribute("width", "17");
    icon.setAttribute("height", "17");
    icon.setAttribute("fill", "none");
    icon.setAttribute("stroke", "currentColor");
    icon.setAttribute("stroke-width", "1.7");
    icon.setAttribute("stroke-linecap", "round");
    icon.setAttribute("stroke-linejoin", "round");
    icon.setAttribute("aria-hidden", "true");
    icon.style.flex = "none";
    const shape = document.createElementNS(svg, "path");
    shape.setAttribute("d", "M9 3h6m-5 0v7l-5 8.2a1.8 1.8 0 0 0 1.55 2.8h10.9A1.8 1.8 0 0 0 19 18.2L14 10V3M8 15h8");
    icon.append(shape);
    const title = document.createElement("span");
    title.className = "truncate";
    title.textContent = "ChatFacet";
    link.append(icon, title);
    link.addEventListener("click", (event) => {
      if (event.button !== 0 || event.ctrlKey || event.shiftKey || event.metaKey || event.altKey) return;
      event.preventDefault();
      void navigate().catch(() => {});
    });
    return link;
  }

  function reconcile() {
    // Streaming replies mutate the chat continuously. A connected entry
    // needs work only when the active page changes or the sidebar remounts.
    const active = location.pathname === path;
    if (entry?.isConnected && entry.hasAttribute("aria-current") === active) return true;
    const navigation = document.querySelector(navSelector);
    const anchor = navigation?.querySelector('a[href="/customizations"], a[href="/automations"]');
    if (!anchor || !globalThis.React || typeof globalThis.createFileRoute !== "function") return false;
    if (!route) {
      router = findRouter(anchor);
      parent = router?.routesById?.["/manager-layout/manager-landing-layout"];
      if (!parent || router.routesById[routeId] || !Array.isArray(parent.children)) return false;
      route = globalThis.createFileRoute(path)({ getParentRoute: () => parent, path, component: page });
      parent.addChildren([...parent.children, route]);
      loadRoutes();
      if (location.pathname === path) void router.load();
    }
    if (!entry?.isConnected) {
      document.getElementById(entryId)?.remove();
      entry = createEntry();
      navigation.append(entry);
    }
    if (active) entry.setAttribute("aria-current", "page");
    else entry.removeAttribute("aria-current");
    entry.classList.toggle("bg-sidebar-muted", active);
    entry.classList.toggle("text-foreground", active);
    return true;
  }

  function onOpen() { void navigate().catch(() => {}); }

  function boot() {
    if (observer || !document.documentElement) return;
    observer = new MutationObserver(reconcile);
    observer.observe(document.documentElement, { childList: true, subtree: true });
    reconcile();
    document.addEventListener(openEvent, onOpen);
    document.addEventListener(stopEvent, globalThis.__scifacetNavigationDispose);
  }
  globalThis.__scifacetNavigationDispose = async () => {
    disposeWidgets?.();
    observer?.disconnect();
    document.removeEventListener("DOMContentLoaded", boot);
    document.removeEventListener(openEvent, onOpen);
    document.removeEventListener(stopEvent, globalThis.__scifacetNavigationDispose);
    if (route && location.pathname === path) {
      await router.navigate({ to: priorPath === path ? "/customizations" : priorPath, replace: true }).catch(() => {});
    }
    entry?.remove();
    if (route) {
      parent.addChildren(parent.children.filter((child) => child !== route));
      loadRoutes();
    }
    delete globalThis.__scifacetNavigationDispose;
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot, { once: true });
  else boot();
  return true;
}
