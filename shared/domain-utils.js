/**
 * Pure URL, domain normalization, mirror-path swapping, mark-ring math,
 * exclusion pattern matching, and hint-code allocation utilities.
 * Zero browser dependencies so Node tests exercise the exact production code.
 */
(function (root) {
  'use strict';

  const ALLOWED_PROTOCOLS = new Set(['http:', 'https:']);

  /**
   * Generates a compact unique ID without requiring external libraries.
   */
  function createId() {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
    return 'sh_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 10);
  }

  /**
   * Parses and validates a navigable http/https URL.
   * Accepts bare domains like "gitlab.com/org/repo" when allowBareDomain is true.
   */
  function normalizeHttpUrl(rawUrl, allowBareDomain = false) {
    const trimmed = String(rawUrl || '').trim();
    if (!trimmed) return null;

    let candidate = trimmed;
    if (allowBareDomain) {
      if (/^(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(candidate)) {
        candidate = 'http://' + candidate;
      } else if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(candidate)) {
        candidate = 'https://' + candidate;
      }
    }

    try {
      const parsed = new URL(candidate);
      if (!ALLOWED_PROTOCOLS.has(parsed.protocol)) return null;
      if (!parsed.hostname) return null;
      return parsed.toString();
    } catch {
      return null;
    }
  }

  /**
   * Returns a normalized domain key used to group entries inside a mark ring.
   * Strips leading "www." so www.github.com and github.com merge cleanly,
   * while preserving meaningful subdomains (gist.github.com, old.reddit.com, docs.google.com)
   * and ports for local development servers (localhost:3000 vs localhost:5173).
   */
  function getDomainKey(rawUrl) {
    const normalized = normalizeHttpUrl(rawUrl, true);
    if (!normalized) return '';
    try {
      const parsed = new URL(normalized);
      const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
      return parsed.port ? `${host}:${parsed.port}` : host;
    } catch {
      return '';
    }
  }

  /**
   * Returns a canonical origin (scheme + host + optional port) for mirror-path swapping.
   */
  function getOrigin(rawUrl) {
    const normalized = normalizeHttpUrl(rawUrl, true);
    if (!normalized) return '';
    try {
      return new URL(normalized).origin;
    } catch {
      return '';
    }
  }

  /**
   * Canonical page URL ignoring the hash fragment (used to match local scroll restores).
   */
  function stripHash(rawUrl) {
    const normalized = normalizeHttpUrl(rawUrl, false);
    if (!normalized) return String(rawUrl || '').trim();
    try {
      const parsed = new URL(normalized);
      parsed.hash = '';
      return parsed.toString();
    } catch {
      return normalized;
    }
  }

  /**
   * Builds a short readable path label for compact ring cards.
   */
  function getPathPreview(rawUrl, maxLen = 34) {
    const normalized = normalizeHttpUrl(rawUrl, true);
    if (!normalized) return '';
    try {
      const parsed = new URL(normalized);
      const path = (parsed.pathname || '/') + (parsed.search || '');
      if (path === '/') return '/';
      if (path.length <= maxLen) return path;
      return path.slice(0, maxLen - 1) + '…';
    } catch {
      return '';
    }
  }

  /**
   * Computes the target URL when navigating or cycling to an entry.
   * When mirrorPath is true and currentUrl is http/https, swaps only the
   * origin/domain while preserving the current page's path, query, and hash.
   */
  function resolveEntryTargetUrl(entry, currentUrl, mirrorPath = false) {
    if (!entry || !entry.url) return '';
    const entryUrl = normalizeHttpUrl(entry.url, true);
    if (!entryUrl) return '';
    if (!mirrorPath) return entryUrl;

    const currentNormalized = normalizeHttpUrl(currentUrl, false);
    if (!currentNormalized) return entryUrl;

    try {
      const targetParsed = new URL(entryUrl);
      const currentParsed = new URL(currentNormalized);
      targetParsed.pathname = currentParsed.pathname;
      targetParsed.search = currentParsed.search;
      targetParsed.hash = currentParsed.hash;
      return targetParsed.toString();
    } catch {
      return entryUrl;
    }
  }

  /**
   * Computes the "go up one path segment" URL (gu) or site root URL (gU).
   */
  function getParentUrl(rawUrl, toRoot = false) {
    const normalized = normalizeHttpUrl(rawUrl, false);
    if (!normalized) return '';
    try {
      const parsed = new URL(normalized);
      if (toRoot) {
        return parsed.origin + '/';
      }
      if (parsed.hash) {
        parsed.hash = '';
        return parsed.toString();
      }
      if (parsed.search) {
        parsed.search = '';
        return parsed.toString();
      }
      const trimmedPath = parsed.pathname.replace(/\/+$/, '');
      if (!trimmedPath || trimmedPath === '') {
        return parsed.origin + '/';
      }
      const lastSlash = trimmedPath.lastIndexOf('/');
      parsed.pathname = lastSlash <= 0 ? '/' : trimmedPath.slice(0, lastSlash + 1);
      return parsed.toString();
    } catch {
      return normalized;
    }
  }

  /**
   * Safely validates a favicon URL (blocks javascript:, data:text/html, etc.).
   */
  function sanitizeFaviconUrl(rawUrl) {
    const trimmed = String(rawUrl || '').trim();
    if (!trimmed) return '';
    if (trimmed.startsWith('data:image/')) return trimmed;
    return normalizeHttpUrl(trimmed, false) || '';
  }

  /**
   * Normalizes a single mark entry object.
   */
  function normalizeMarkEntry(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const url = normalizeHttpUrl(raw.url, true);
    if (!url) return null;
    const domain = getDomainKey(raw.domain || url);
    if (!domain) return null;
    return {
      id: typeof raw.id === 'string' && raw.id ? raw.id : createId(),
      domain,
      url,
      title: typeof raw.title === 'string' ? raw.title.trim().slice(0, 200) : '',
      label: typeof raw.label === 'string' ? raw.label.trim().slice(0, 60) : '',
      scrollX: Number.isFinite(Number(raw.scrollX)) ? Math.max(0, Math.round(Number(raw.scrollX))) : 0,
      scrollY: Number.isFinite(Number(raw.scrollY)) ? Math.max(0, Math.round(Number(raw.scrollY))) : 0,
      favicon: sanitizeFaviconUrl(raw.favicon),
      updatedAt: Number.isFinite(Number(raw.updatedAt)) ? Number(raw.updatedAt) : Date.now()
    };
  }

  /**
   * Normalizes a mark ring object keyed by letter.
   */
  function normalizeRing(key, rawRing) {
    if (!/^[a-zA-Z]$/.test(String(key || ''))) return null;
    if (!rawRing || typeof rawRing !== 'object') return null;

    const rawEntries = Array.isArray(rawRing.entries) ? rawRing.entries : [];
    const seenDomains = new Set();
    const entries = [];

    for (const candidate of rawEntries) {
      const normalized = normalizeMarkEntry(candidate);
      if (!normalized) continue;
      if (seenDomains.has(normalized.domain)) continue;
      seenDomains.add(normalized.domain);
      entries.push(normalized);
    }

    if (entries.length === 0) return null;

    const rawActive = Number(rawRing.activeIndex);
    const activeIndex = Number.isInteger(rawActive) && rawActive >= 0 && rawActive < entries.length
      ? rawActive
      : 0;

    return {
      key: String(key),
      mirrorPath: Boolean(rawRing.mirrorPath),
      activeIndex,
      updatedAt: Number.isFinite(Number(rawRing.updatedAt)) ? Number(rawRing.updatedAt) : Date.now(),
      entries
    };
  }

  /**
   * Adds or updates a domain entry inside a ring (pure, returns a new ring + status).
   * Re-marking on the same domain updates its URL/scroll/title in place.
   * Marking on a new domain appends it to the ring's domain list.
   */
  function upsertDomainEntry(existingRing, key, rawEntry) {
    const entry = normalizeMarkEntry(rawEntry);
    if (!entry) {
      return { ring: existingRing || null, action: 'invalid', index: -1, entry: null };
    }

    const base = existingRing && Array.isArray(existingRing.entries)
      ? {
          key,
          mirrorPath: Boolean(existingRing.mirrorPath),
          activeIndex: Number.isInteger(existingRing.activeIndex) ? existingRing.activeIndex : 0,
          updatedAt: Date.now(),
          entries: existingRing.entries.map((item) => ({ ...item }))
        }
      : {
          key,
          mirrorPath: false,
          activeIndex: 0,
          updatedAt: Date.now(),
          entries: []
        };

    const existingIndex = base.entries.findIndex((item) => item.domain === entry.domain);
    let action = 'added';
    let index = -1;

    if (existingIndex >= 0) {
      const prev = base.entries[existingIndex];
      base.entries[existingIndex] = {
        ...entry,
        id: prev.id,
        label: entry.label || prev.label || '',
        favicon: entry.favicon || prev.favicon || ''
      };
      index = existingIndex;
      action = 'updated';
    } else {
      base.entries.push(entry);
      index = base.entries.length - 1;
      action = base.entries.length === 1 ? 'created' : 'added';
    }

    base.activeIndex = index;
    base.updatedAt = Date.now();
    return { ring: base, action, index, entry: base.entries[index] };
  }

  /**
   * Computes the initial candidate index when pressing ,<letter>.
   * - If the current tab's domain is in the ring, steps to the next domain (or previous if direction < 0).
   * - Otherwise, if only 1 domain exists, selects index 0.
   * - Otherwise, steps from activeIndex in the requested direction.
   */
  function getNextCycleIndex(ring, currentUrl, direction = 1) {
    if (!ring || !Array.isArray(ring.entries) || ring.entries.length === 0) return -1;
    const len = ring.entries.length;
    if (len === 1) return 0;

    const currentDomain = getDomainKey(currentUrl);
    const step = direction < 0 ? -1 : 1;

    if (currentDomain) {
      const currentIdx = ring.entries.findIndex((entry) => entry.domain === currentDomain);
      if (currentIdx >= 0) {
        return (currentIdx + step + len) % len;
      }
    }

    const baseIndex = Number.isInteger(ring.activeIndex) && ring.activeIndex >= 0 && ring.activeIndex < len
      ? ring.activeIndex
      : 0;
    return (baseIndex + step + len) % len;
  }

  /**
   * Steps a cycle index forward/backward wrapping around cleanly.
   */
  function stepIndex(currentIndex, length, delta = 1) {
    if (length <= 0) return -1;
    return ((currentIndex + delta) % length + length) % length;
  }

  /**
   * Reorders an entry in a ring's entries array while keeping activeIndex pointing
   * at the same entry ID.
   */
  function moveRingEntry(ring, fromIndex, toIndex) {
    if (!ring || !Array.isArray(ring.entries)) return ring;
    const len = ring.entries.length;
    if (fromIndex < 0 || fromIndex >= len || toIndex < 0 || toIndex >= len || fromIndex === toIndex) {
      return ring;
    }
    const entries = ring.entries.map((item) => ({ ...item }));
    const activeId = entries[ring.activeIndex]?.id;
    const [moved] = entries.splice(fromIndex, 1);
    entries.splice(toIndex, 0, moved);
    const newActive = Math.max(0, entries.findIndex((item) => item.id === activeId));
    return {
      ...ring,
      entries,
      activeIndex: newActive,
      updatedAt: Date.now()
    };
  }

  /**
   * Removes an entry from a ring by domain or id. Returns null when the ring becomes empty.
   */
  function removeRingEntry(ring, matcher) {
    if (!ring || !Array.isArray(ring.entries)) return null;
    const entries = ring.entries.filter((entry) => {
      if (typeof matcher === 'number') return ring.entries.indexOf(entry) !== matcher;
      return entry.id !== matcher && entry.domain !== matcher;
    });
    if (entries.length === 0) return null;
    const activeIndex = Math.min(Math.max(0, ring.activeIndex || 0), entries.length - 1);
    return {
      ...ring,
      entries,
      activeIndex,
      updatedAt: Date.now()
    };
  }

  /**
   * Matches a URL against a simple wildcard exclusion pattern (e.g. "mail.google.com/*", "*.figma.com/*").
   */
  function matchesExclusionPattern(rawUrl, pattern) {
    const cleanPattern = String(pattern || '').trim();
    if (!cleanPattern || cleanPattern.startsWith('#')) return false;
    const normalized = String(rawUrl || '').trim();
    if (!normalized) return false;

    const escaped = cleanPattern
      .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
      .replace(/\*/g, '.*');

    // Allow bare host patterns like "mail.google.com" to match any path on that host.
    if (!cleanPattern.includes('://') && !cleanPattern.includes('/')) {
      const host = getDomainKey(normalized);
      const exactRegex = new RegExp(`^${escaped}$`, 'i');
      const fullHost = (() => {
        try { return new URL(normalized).hostname; } catch { return host; }
      })();
      return exactRegex.test(host) || exactRegex.test(fullHost);
    }

    const fullRegex = new RegExp(
      cleanPattern.includes('://') ? `^${escaped}$` : `^https?://(?:www\\.)?${escaped}$`,
      'i'
    );
    return fullRegex.test(normalized);
  }

  function isUrlExcluded(rawUrl, excludedPatterns) {
    if (!Array.isArray(excludedPatterns)) return false;
    return excludedPatterns.some((pattern) => matchesExclusionPattern(rawUrl, pattern));
  }

  /**
   * Generates shortest unambiguous prefix-free hint strings for `count` items
   * using the configured home-row alphabet (Vimium-style tree expansion).
   */
  function generateHintCodes(count, alphabet = 'sadfjklewcmpgh') {
    const total = Math.max(0, Math.floor(count));
    if (total === 0) return [];

    // Deduplicate alphabet chars preserving order
    const chars = [];
    const seen = new Set();
    for (const ch of String(alphabet || 'sadfjklewcmpgh').toLowerCase()) {
      if (/\s/.test(ch) || seen.has(ch)) continue;
      seen.add(ch);
      chars.push(ch);
    }
    if (chars.length < 2) {
      chars.push('a', 's', 'd', 'f', 'j', 'k', 'l');
    }

    // Standard Vimium-style shortest uniform/prefix-free code generation
    let hints = [''];
    let offset = 0;
    while (hints.length - offset < total || hints.length === 1) {
      const prefix = hints[offset++];
      for (const ch of chars) {
        hints.push(prefix + ch);
      }
    }
    hints = hints.slice(offset, offset + total);
    return hints.sort();
  }

  /**
   * Resolves a user query from the Vomnibar into either a navigable URL or search URL.
   */
  function resolveVomnibarInput(query, searchEngineTemplate) {
    const trimmed = String(query || '').trim();
    if (!trimmed) return '';
    if (/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed)) {
      const validated = normalizeHttpUrl(trimmed, false);
      if (validated) return validated;
    }
    // Treat localhost:port or domain.tld[/path] without spaces as direct URL
    if (
      !/\s/.test(trimmed) &&
      (/^(localhost|127\.0\.0\.1)(:\d+)?(\/.*)?$/i.test(trimmed) ||
        /^[a-z0-9-]+(\.[a-z0-9-]+)+(\/.*)?$/i.test(trimmed))
    ) {
      const validated = normalizeHttpUrl(trimmed, true);
      if (validated) return validated;
    }
    const template = String(searchEngineTemplate || 'https://www.google.com/search?q=%s');
    const encoded = encodeURIComponent(trimmed);
    return template.includes('%s') ? template.replace('%s', encoded) : template + encoded;
  }

  /**
   * Returns true when a consecutive `j` -> `k` press qualifies as a fast insert-mode escape.
   */
  function isFastJkChord(pendingJ, key, nowMs, thresholdMs = 220, enabled = true, sameTarget = true) {
    if (!enabled || !pendingJ || !sameTarget) return false;
    if (key !== 'k') return false;
    const elapsed = nowMs - pendingJ.time;
    return elapsed >= 0 && elapsed <= thresholdMs;
  }

  /**
   * Returns true for Ctrl+[ (terminal-style Vim escape).
   */
  function isCtrlBracketExit(eventLike) {
    if (!eventLike || !eventLike.ctrlKey || eventLike.metaKey || eventLike.altKey || eventLike.shiftKey) {
      return false;
    }
    return eventLike.key === '[' || eventLike.code === 'BracketLeft';
  }

  /**
   * Returns true for Alt+a (exit insert mode or hints mode).
   */
  function isAltAExit(eventLike) {
    if (!eventLike || !eventLike.altKey || eventLike.ctrlKey || eventLike.metaKey || eventLike.shiftKey) {
      return false;
    }
    return String(eventLike.key || '').toLowerCase() === 'a' || eventLike.code === 'KeyA';
  }

  /**
   * Picks the next open tab whose normalized domain matches `targetDomain`.
   * Tabs are sorted deterministically by (windowId, index) so cycling always wraps cleanly.
   */
  function pickNextDomainTab(tabs, currentTabId, targetDomain) {
    const wanted = getDomainKey(targetDomain);
    if (!wanted || !Array.isArray(tabs)) return null;

    const matching = tabs
      .filter((tab) => tab && tab.url && getDomainKey(tab.url) === wanted)
      .sort((a, b) => ((a.windowId || 0) - (b.windowId || 0)) || ((a.index || 0) - (b.index || 0)));

    if (matching.length === 0) return null;
    if (matching.length === 1) return matching[0];

    const currentIdx = matching.findIndex((tab) => tab.id === currentTabId);
    if (currentIdx >= 0) {
      return matching[(currentIdx + 1) % matching.length];
    }
    return matching[0];
  }

  const exported = {
    createId,
    normalizeHttpUrl,
    getDomainKey,
    getOrigin,
    stripHash,
    getPathPreview,
    resolveEntryTargetUrl,
    getParentUrl,
    sanitizeFaviconUrl,
    normalizeMarkEntry,
    normalizeRing,
    upsertDomainEntry,
    getNextCycleIndex,
    stepIndex,
    moveRingEntry,
    removeRingEntry,
    matchesExclusionPattern,
    isUrlExcluded,
    generateHintCodes,
    resolveVomnibarInput,
    isFastJkChord,
    isCtrlBracketExit,
    isAltAExit,
    pickNextDomainTab
  };

  root.Starhint = root.Starhint || {};
  root.Starhint.DomainUtils = exported;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
