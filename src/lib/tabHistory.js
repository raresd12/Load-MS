// The Back button inside the app (decision V1-N1). Every page the user opens is
// one browser history entry holding the page id and how far it was scrolled,
// so Back returns to the page before instead of leaving the app. Pure.

/** history.state for a page. */
export function buildTabState(tabId, scrollY = 0) {
  return { loadMsTab: tabId, scrollY: Math.max(0, Math.round(Number(scrollY) || 0)) };
}

/** { tabId, scrollY } of a history entry; an entry that is not ours opens the first page. */
export function readTabState(state, isValidTab, firstTabId) {
  if (!state || typeof state !== "object" || !isValidTab(state.loadMsTab)) {
    return { tabId: firstTabId, scrollY: 0 };
  }

  return { tabId: state.loadMsTab, scrollY: buildTabState(state.loadMsTab, state.scrollY).scrollY };
}
