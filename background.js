/**
 * Starhint MV3 Background Service Worker.
 * Manages tab navigation, open-domain detection, cross-navigation scroll restore,
 * unified Vomnibar search (marks, tabs, bookmarks, history), and previous-tab tracking.
 */
'use strict';

importScripts(
  'shared/constants.js',
  'shared/domain-utils.js',
  'shared/defaults.js',
  'shared/storage.js'
);

const { STORAGE_KEYS, SESSION_KEYS, MSG } = Starhint.Constants;
const { normalizeHttpUrl, getDomainKey, stripHash, pickNextDomainTab } = Starhint.DomainUtils;
const { DEFAULT_SETTINGS, mergeSettings } = Starhint.Defaults;
const { getSettings, getMarks, sortMarkKeys } = Starhint.Storage;

const memorySession = {
  pendingScrolls: {},
  lastTabByWindow: {}
};

async function sessionGet(key, fallback) {
  try {
    if (chrome.storage && chrome.storage.session) {
      const res = await chrome.storage.session.get([key]);
      return res[key] !== undefined ? res[key] : fallback;
    }
  } catch {
    // Fall back to in-memory cache
  }
  return fallback;
}

async function sessionSet(key, value) {
  try {
    if (chrome.storage && chrome.storage.session) {
      await chrome.storage.session.set({ [key]: value });
      return;
    }
  } catch {
    // Ignore session storage errors and use memory fallback
  }
}

async function getPendingScrolls() {
  const stored = await sessionGet(SESSION_KEYS.PENDING_SCROLLS, null);
  return stored && typeof stored === 'object' ? stored : memorySession.pendingScrolls;
}

async function savePendingScroll(tabId, payload) {
  const all = { ...(await getPendingScrolls()) };
  const now = Date.now();
  // Prune expired entries
  for (const [id, entry] of Object.entries(all)) {
    if (!entry || entry.expiresAt < now) delete all[id];
  }
  all[String(tabId)] = {
    url: stripHash(payload.url),
    scrollX: Math.max(0, Math.round(Number(payload.scrollX) || 0)),
    scrollY: Math.max(0, Math.round(Number(payload.scrollY) || 0)),
    expiresAt: now + 20000
  };
  memorySession.pendingScrolls = all;
  await sessionSet(SESSION_KEYS.PENDING_SCROLLS, all);
}

async function consumePendingScroll(tabId, currentUrl) {
  const all = { ...(await getPendingScrolls()) };
  const key = String(tabId);
  const entry = all[key];
  if (!entry) return null;

  if (entry.expiresAt < Date.now()) {
    delete all[key];
    memorySession.pendingScrolls = all;
    await sessionSet(SESSION_KEYS.PENDING_SCROLLS, all);
    return null;
  }

  const targetHost = getDomainKey(entry.url);
  const currentHost = getDomainKey(currentUrl);
  if (stripHash(currentUrl) === entry.url || (targetHost && targetHost === currentHost)) {
    delete all[key];
    memorySession.pendingScrolls = all;
    await sessionSet(SESSION_KEYS.PENDING_SCROLLS, all);
    return { scrollX: entry.scrollX, scrollY: entry.scrollY };
  }
  return null;
}

async function getPreviousTabMap() {
  const stored = await sessionGet(SESSION_KEYS.PREVIOUS_TAB, null);
  return stored && typeof stored === 'object' ? stored : memorySession.lastTabByWindow;
}

async function setPreviousTabMap(map) {
  memorySession.lastTabByWindow = map;
  await sessionSet(SESSION_KEYS.PREVIOUS_TAB, map);
}

chrome.runtime.onInstalled.addListener(async () => {
  const existing = await chrome.storage.local.get([STORAGE_KEYS.SETTINGS, STORAGE_KEYS.MARKS]);
  if (!existing[STORAGE_KEYS.SETTINGS]) {
    await chrome.storage.local.set({ [STORAGE_KEYS.SETTINGS]: mergeSettings(DEFAULT_SETTINGS) });
  }
  if (!existing[STORAGE_KEYS.MARKS]) {
    await chrome.storage.local.set({ [STORAGE_KEYS.MARKS]: {} });
  }
});

// Track previously active tab per window so `^` jumps back cleanly
chrome.tabs.onActivated.addListener(async (activeInfo) => {
  const winKey = String(activeInfo.windowId);
  const map = { ...(await getPreviousTabMap()) };
  const state = map[winKey] || { current: null, previous: null };
  if (state.current !== activeInfo.tabId) {
    map[winKey] = { current: activeInfo.tabId, previous: state.current };
    await setPreviousTabMap(map);
  }
});

// Push scroll restore after tab finishes loading (paired with content pull on boot)
chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (changeInfo.status !== 'complete' || !tab?.url) return;
  const pending = await getPendingScrolls();
  if (!pending[String(tabId)]) return;
  const scrollTarget = await consumePendingScroll(tabId, tab.url);
  if (!scrollTarget) return;
  try {
    await chrome.tabs.sendMessage(tabId, {
      type: MSG.RESTORE_SCROLL,
      ...scrollTarget
    });
  } catch {
    // Page may block content scripts or still be initializing
  }
});

async function getOpenDomainsMap() {
  const tabs = await chrome.tabs.query({});
  const domains = {};
  for (const tab of tabs) {
    const key = getDomainKey(tab.url || '');
    if (!key) continue;
    if (!domains[key]) domains[key] = [];
    domains[key].push({
      tabId: tab.id,
      windowId: tab.windowId,
      active: Boolean(tab.active),
      url: tab.url || '',
      title: tab.title || ''
    });
  }
  return domains;
}

async function handleNavigateMark(payload, senderTab) {
  const targetUrl = normalizeHttpUrl(payload?.url, true);
  if (!targetUrl) return { ok: false, error: 'Invalid target URL' };

  const settings = await getSettings();
  const newTab = Boolean(payload?.newTab);
  const mirrorPath = Boolean(payload?.mirrorPath);
  const switchToOpenTab = payload?.switchToOpenTab !== undefined
    ? Boolean(payload.switchToOpenTab)
    : settings.switchToOpenTab;
  const scrollX = Number(payload?.scrollX) || 0;
  const scrollY = Number(payload?.scrollY) || 0;
  const shouldRestoreScroll = !mirrorPath && (scrollX > 0 || scrollY > 0);
  const targetDomain = getDomainKey(targetUrl);
  const targetClean = stripHash(targetUrl);

  if (newTab) {
    const created = await chrome.tabs.create({
      url: targetUrl,
      active: true,
      windowId: senderTab?.windowId
    });
    if (shouldRestoreScroll && created?.id !== undefined) {
      await savePendingScroll(created.id, { url: targetUrl, scrollX, scrollY });
    }
    return { ok: true, mode: 'opened-tab', tabId: created.id, url: targetUrl };
  }

  // Optionally focus an already-open tab matching exact URL (or matching domain when not mirroring path)
  if (switchToOpenTab) {
    const windowTabs = senderTab?.windowId !== undefined
      ? await chrome.tabs.query({ windowId: senderTab.windowId })
      : await chrome.tabs.query({ currentWindow: true });

    let matched = windowTabs.find((tab) => tab.id !== senderTab?.id && stripHash(tab.url || '') === targetClean);
    if (!matched && !mirrorPath && targetDomain) {
      matched = windowTabs.find((tab) => tab.id !== senderTab?.id && getDomainKey(tab.url || '') === targetDomain);
    }

    if (matched && matched.id !== undefined) {
      await chrome.tabs.update(matched.id, { active: true });
      if (matched.windowId !== undefined) {
        await chrome.windows.update(matched.windowId, { focused: true }).catch(() => {});
      }
      return { ok: true, mode: 'switched-tab', tabId: matched.id, url: matched.url || targetUrl };
    }
  }

  const activeTabId = senderTab?.id ?? (await chrome.tabs.query({ active: true, currentWindow: true }))[0]?.id;
  if (activeTabId === undefined) {
    const created = await chrome.tabs.create({ url: targetUrl, active: true });
    return { ok: true, mode: 'opened-tab', tabId: created.id, url: targetUrl };
  }

  if (shouldRestoreScroll) {
    await savePendingScroll(activeTabId, { url: targetUrl, scrollX, scrollY });
  }
  await chrome.tabs.update(activeTabId, { url: targetUrl });
  return { ok: true, mode: 'navigated', tabId: activeTabId, url: targetUrl };
}

function scoreMatch(query, text) {
  if (!query) return 1;
  const hay = String(text || '').toLowerCase();
  const idx = hay.indexOf(query);
  if (idx === -1) return 0;
  if (idx === 0) return 10;
  if (hay[idx - 1] === ' ' || hay[idx - 1] === '/' || hay[idx - 1] === '.') return 7;
  return 4;
}

async function handleQueryVomnibar(payload) {
  const mode = payload?.mode || 'all'; // 'all' | 'bookmarks' | 'tabs'
  const rawQuery = String(payload?.query || '').trim();
  const q = rawQuery.toLowerCase();
  const items = [];

  // 1. Starhint Marks & Domain Rings
  if (mode === 'all') {
    const marks = await getMarks();
    for (const key of sortMarkKeys(Object.keys(marks))) {
      const ring = marks[key];
      const active = ring.entries[ring.activeIndex] || ring.entries[0];
      if (!active) continue;
      const allDomains = ring.entries.map((e) => e.domain).join(' ');
      const score = q
        ? Math.max(
            scoreMatch(q, key) * (q === key ? 3 : 0.4),
            scoreMatch(q, allDomains) * 2,
            scoreMatch(q, active.title) * 1.4,
            scoreMatch(q, active.label) * 1.5
          )
        : 8;
      if (q && score <= 0) continue;
      items.push({
        type: 'mark',
        score: score + 2,
        key,
        domainCount: ring.entries.length,
        title: active.label || active.title || active.domain,
        subtitle: ring.entries.length > 1
          ? `${active.domain} · ${ring.entries.length} domains (,${key} to cycle)`
          : active.url,
        url: active.url,
        domain: active.domain
      });
    }
  }

  // 2. Open Tabs
  if (mode === 'all' || mode === 'tabs') {
    const tabs = await chrome.tabs.query({});
    for (const tab of tabs) {
      if (!tab.url) continue;
      const score = q
        ? Math.max(scoreMatch(q, tab.title) * 1.6, scoreMatch(q, tab.url) * 1.2)
        : (mode === 'tabs' ? (tab.active ? 9 : 7) : 6);
      if (q && score <= 0) continue;
      items.push({
        type: 'tab',
        score,
        tabId: tab.id,
        windowId: tab.windowId,
        active: Boolean(tab.active),
        title: tab.title || tab.url,
        subtitle: tab.url,
        url: tab.url,
        domain: getDomainKey(tab.url)
      });
    }
  }

  // 3. Bookmarks
  if (mode === 'all' || mode === 'bookmarks') {
    try {
      const results = q
        ? await chrome.bookmarks.search(rawQuery)
        : await chrome.bookmarks.getRecent(mode === 'bookmarks' ? 30 : 12);
      for (const bm of results) {
        if (!bm.url || !normalizeHttpUrl(bm.url, false)) continue;
        const score = q
          ? Math.max(scoreMatch(q, bm.title) * 1.3, scoreMatch(q, bm.url))
          : 5;
        items.push({
          type: 'bookmark',
          score,
          title: bm.title || bm.url,
          subtitle: bm.url,
          url: bm.url,
          domain: getDomainKey(bm.url)
        });
      }
    } catch {
      // Ignore if bookmarks unavailable
    }
  }

  // 4. History
  if (mode === 'all' && q.length >= 1) {
    try {
      const history = await chrome.history.search({ text: rawQuery, maxResults: 18, startTime: 0 });
      for (const h of history) {
        if (!h.url || !normalizeHttpUrl(h.url, false)) continue;
        const score = Math.max(scoreMatch(q, h.title), scoreMatch(q, h.url) * 0.9) +
          Math.min(2, (h.visitCount || 0) * 0.08);
        items.push({
          type: 'history',
          score,
          title: h.title || h.url,
          subtitle: h.url,
          url: h.url,
          domain: getDomainKey(h.url)
        });
      }
    } catch {
      // Ignore history errors
    }
  }

  // Deduplicate exact URLs across bookmarks/history while preserving marks & tabs
  const seenUrls = new Set();
  const deduped = [];
  items.sort((a, b) => b.score - a.score);
  for (const item of items) {
    if (item.type === 'bookmark' || item.type === 'history') {
      const key = item.url;
      if (seenUrls.has(key)) continue;
      seenUrls.add(key);
    } else if (item.type === 'tab') {
      seenUrls.add(item.url);
    }
    deduped.push(item);
    if (deduped.length >= (mode === 'all' ? 18 : 28)) break;
  }

  return { ok: true, items: deduped };
}

async function handleTabAction(payload, senderTab) {
  const action = payload?.action;
  const tab = senderTab || (await chrome.tabs.query({ active: true, currentWindow: true }))[0];

  switch (action) {
    case 'prev':
    case 'next': {
      if (!tab) return { ok: false };
      const tabs = await chrome.tabs.query({ windowId: tab.windowId });
      if (tabs.length <= 1) return { ok: true };
      const idx = tabs.findIndex((t) => t.id === tab.id);
      const nextIdx = (idx + (action === 'next' ? 1 : -1) + tabs.length) % tabs.length;
      await chrome.tabs.update(tabs[nextIdx].id, { active: true });
      return { ok: true };
    }
    case 'new':
      await chrome.tabs.create({ active: true, windowId: tab?.windowId });
      return { ok: true };
    case 'close':
      if (tab?.id !== undefined) await chrome.tabs.remove(tab.id);
      return { ok: true };
    case 'restore':
      try {
        await chrome.sessions.restore();
        return { ok: true };
      } catch {
        return { ok: false, error: 'Nothing to restore' };
      }
    case 'duplicate':
      if (tab?.id !== undefined) await chrome.tabs.duplicate(tab.id);
      return { ok: true };
    case 'pin':
      if (tab?.id !== undefined) {
        const nextPin = !tab.pinned;
        await chrome.tabs.update(tab.id, { pinned: nextPin });
        return { ok: true, pinned: nextPin };
      }
      return { ok: false };
    case 'moveLeft':
    case 'moveRight': {
      if (!tab) return { ok: false };
      const tabs = await chrome.tabs.query({ windowId: tab.windowId });
      const targetIndex = Math.min(Math.max(0, tab.index + (action === 'moveRight' ? 1 : -1)), tabs.length - 1);
      await chrome.tabs.move(tab.id, { index: targetIndex });
      return { ok: true };
    }
    case 'previousActive': {
      if (!tab) return { ok: false };
      const map = await getPreviousTabMap();
      const prevId = map[String(tab.windowId)]?.previous;
      if (prevId !== undefined && prevId !== null) {
        try {
          await chrome.tabs.update(prevId, { active: true });
          return { ok: true };
        } catch {
          return { ok: false };
        }
      }
      return { ok: false };
    }
    case 'reloadBypass':
      if (tab?.id !== undefined) {
        await chrome.tabs.reload(tab.id, { bypassCache: true });
        return { ok: true };
      }
      return { ok: false };
    case 'focusTab': {
      const targetId = payload?.tabId;
      if (targetId === undefined) return { ok: false };
      const focused = await chrome.tabs.update(targetId, { active: true });
      if (focused?.windowId !== undefined) {
        await chrome.windows.update(focused.windowId, { focused: true }).catch(() => {});
      }
      return { ok: true };
    }
    default:
      return { ok: false, error: 'Unknown tab action' };
  }
}

async function handleCycleMarkDomainTab(letter, senderTab) {
  const marks = await getMarks();
  const ring = marks[letter];
  if (!ring || !ring.entries.length) {
    return { ok: false, error: 'no-mark' };
  }

  const activeEntry = ring.entries[ring.activeIndex] || ring.entries[0];
  const targetDomain = activeEntry.domain || getDomainKey(activeEntry.url);
  const currentTab = senderTab || (await chrome.tabs.query({ active: true, currentWindow: true }))[0];

  const allTabs = await chrome.tabs.query({});
  const nextTab = pickNextDomainTab(allTabs, currentTab?.id, targetDomain);

  if (nextTab && nextTab.id !== undefined) {
    if (nextTab.id !== currentTab?.id) {
      await chrome.tabs.update(nextTab.id, { active: true });
      if (nextTab.windowId !== undefined) {
        await chrome.windows.update(nextTab.windowId, { focused: true }).catch(() => {});
      }
    }
    return { ok: true, mode: 'switched-tab', tabId: nextTab.id, domain: targetDomain };
  }

  // No open tab matches the mark's domain yet — open the mark's saved URL directly
  return handleNavigateMark(
    {
      url: activeEntry.url,
      scrollX: activeEntry.scrollX,
      scrollY: activeEntry.scrollY,
      newTab: false,
      mirrorPath: false,
      switchToOpenTab: false
    },
    currentTab
  );
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || typeof message.type !== 'string') return false;

  const senderTab = sender?.tab;

  (async () => {
    switch (message.type) {
      case MSG.GET_TAB_CONTEXT: {
        const tab = senderTab || (await chrome.tabs.query({ active: true, currentWindow: true }))[0];
        return {
          ok: true,
          tabId: tab?.id ?? null,
          windowId: tab?.windowId ?? null,
          url: tab?.url || '',
          title: tab?.title || '',
          favIconUrl: tab?.favIconUrl || ''
        };
      }
      case MSG.GET_ACTIVE_TAB: {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        return {
          ok: true,
          tab: tab
            ? { id: tab.id, windowId: tab.windowId, url: tab.url || '', title: tab.title || '', favIconUrl: tab.favIconUrl || '' }
            : null
        };
      }
      case MSG.GET_OPEN_DOMAINS:
        return { ok: true, domains: await getOpenDomainsMap() };

      case MSG.OPEN_URL: {
        const target = normalizeHttpUrl(message.url, true);
        if (!target) return { ok: false, error: 'Blocked or invalid URL' };
        if (message.newTab) {
          await chrome.tabs.create({
            url: target,
            active: message.active !== false,
            windowId: senderTab?.windowId
          });
        } else if (senderTab?.id !== undefined) {
          await chrome.tabs.update(senderTab.id, { url: target });
        } else {
          const [active] = await chrome.tabs.query({ active: true, currentWindow: true });
          if (active?.id !== undefined) await chrome.tabs.update(active.id, { url: target });
          else await chrome.tabs.create({ url: target, active: true });
        }
        return { ok: true, url: target };
      }

      case MSG.NAVIGATE_MARK:
        return handleNavigateMark(message, senderTab);

      case MSG.CYCLE_MARK_DOMAIN_TAB:
        return handleCycleMarkDomainTab(message.letter, senderTab);

      case MSG.CONSUME_PENDING_SCROLL:
        if (!senderTab?.id) return { ok: true, scroll: null };
        return { ok: true, scroll: await consumePendingScroll(senderTab.id, message.url || senderTab.url || '') };

      case MSG.QUERY_VOMNIBAR:
        return handleQueryVomnibar(message);

      case MSG.TAB_ACTION:
        return handleTabAction(message, senderTab);

      case MSG.OPEN_OPTIONS: {
        const base = chrome.runtime.getURL('options/options.html');
        const target = message.section ? `${base}#${encodeURIComponent(message.section)}` : base;
        await chrome.tabs.create({ url: target, active: true });
        return { ok: true };
      }

      default:
        return { ok: false, error: 'Unhandled message type' };
    }
  })()
    .then(sendResponse)
    .catch((err) => sendResponse({ ok: false, error: String(err?.message || err) }));

  return true;
});
