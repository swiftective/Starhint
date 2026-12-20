/**
 * Storage wrapper and import/export validator shared across service worker,
 * content scripts, popup, and options page.
 */
(function (root) {
  'use strict';

  const Constants = root.Starhint?.Constants || (typeof require === 'function' ? require('./constants.js') : null);
  const DomainUtils = root.Starhint?.DomainUtils || (typeof require === 'function' ? require('./domain-utils.js') : null);
  const Defaults = root.Starhint?.Defaults || (typeof require === 'function' ? require('./defaults.js') : null);

  function getArea() {
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      return chrome.storage.local;
    }
    return null;
  }

  async function storageGet(keys) {
    const area = getArea();
    if (!area) return {};
    return area.get(keys);
  }

  async function storageSet(payload) {
    const area = getArea();
    if (!area) return;
    await area.set(payload);
  }

  function normalizeMarksMap(rawMarks) {
    const normalized = {};
    if (!rawMarks || typeof rawMarks !== 'object') return normalized;
    for (const [key, ring] of Object.entries(rawMarks)) {
      const clean = DomainUtils.normalizeRing(key, ring);
      if (clean) {
        normalized[clean.key] = clean;
      }
    }
    return normalized;
  }

  async function getSettings() {
    const data = await storageGet([Constants.STORAGE_KEYS.SETTINGS]);
    return Defaults.mergeSettings(data[Constants.STORAGE_KEYS.SETTINGS]);
  }

  async function saveSettings(nextSettings) {
    const merged = Defaults.mergeSettings(nextSettings);
    await storageSet({ [Constants.STORAGE_KEYS.SETTINGS]: merged });
    return merged;
  }

  async function patchSettings(partial) {
    const current = await getSettings();
    return saveSettings({ ...current, ...partial });
  }

  async function getMarks() {
    const data = await storageGet([Constants.STORAGE_KEYS.MARKS]);
    return normalizeMarksMap(data[Constants.STORAGE_KEYS.MARKS]);
  }

  async function saveMarks(marksMap) {
    const clean = normalizeMarksMap(marksMap);
    await storageSet({ [Constants.STORAGE_KEYS.MARKS]: clean });
    return clean;
  }

  async function upsertMark(letter, entryInput) {
    const marks = await getMarks();
    const result = DomainUtils.upsertDomainEntry(marks[letter], letter, entryInput);
    if (!result.ring) return result;
    marks[letter] = result.ring;
    await saveMarks(marks);
    return { ...result, marks };
  }

  async function updateRing(letter, updater) {
    const marks = await getMarks();
    const current = marks[letter] || null;
    const next = typeof updater === 'function' ? updater(current) : updater;
    if (!next) {
      delete marks[letter];
    } else {
      const clean = DomainUtils.normalizeRing(letter, next);
      if (clean) marks[letter] = clean;
      else delete marks[letter];
    }
    await saveMarks(marks);
    return { ring: marks[letter] || null, marks };
  }

  async function deleteMarkRing(letter) {
    const marks = await getMarks();
    delete marks[letter];
    await saveMarks(marks);
    return marks;
  }

  async function getLocalMarks() {
    const data = await storageGet([Constants.STORAGE_KEYS.LOCAL_MARKS]);
    const raw = data[Constants.STORAGE_KEYS.LOCAL_MARKS];
    return raw && typeof raw === 'object' ? raw : {};
  }

  async function setLocalMark(url, letter, scrollX, scrollY) {
    const pageKey = DomainUtils.stripHash(url);
    if (!pageKey || !/^[a-z]$/.test(letter)) return;
    const all = await getLocalMarks();
    const pageMap = all[pageKey] && typeof all[pageKey] === 'object' ? { ...all[pageKey] } : {};
    pageMap[letter] = {
      scrollX: Math.max(0, Math.round(Number(scrollX) || 0)),
      scrollY: Math.max(0, Math.round(Number(scrollY) || 0)),
      updatedAt: Date.now()
    };
    all[pageKey] = pageMap;
    // Keep storage bounded to the 250 most recent pages
    const keys = Object.keys(all);
    if (keys.length > 250) {
      keys.sort((a, b) => {
        const aMax = Math.max(...Object.values(all[a] || {}).map((m) => m.updatedAt || 0), 0);
        const bMax = Math.max(...Object.values(all[b] || {}).map((m) => m.updatedAt || 0), 0);
        return bMax - aMax;
      });
      for (const oldKey of keys.slice(250)) {
        delete all[oldKey];
      }
    }
    await storageSet({ [Constants.STORAGE_KEYS.LOCAL_MARKS]: all });
  }

  async function getLastJump() {
    const data = await storageGet([Constants.STORAGE_KEYS.LAST_JUMP]);
    const val = data[Constants.STORAGE_KEYS.LAST_JUMP];
    return val && typeof val === 'object' ? val : null;
  }

  async function setLastJump(jumpInfo) {
    if (!jumpInfo || !jumpInfo.url) return;
    await storageSet({
      [Constants.STORAGE_KEYS.LAST_JUMP]: {
        url: String(jumpInfo.url),
        title: String(jumpInfo.title || ''),
        scrollX: Math.max(0, Math.round(Number(jumpInfo.scrollX) || 0)),
        scrollY: Math.max(0, Math.round(Number(jumpInfo.scrollY) || 0)),
        updatedAt: Date.now()
      }
    });
  }

  /**
   * Builds a clean portable export bundle.
   */
  function buildExportPayload(marks, settings, includeSettings = true) {
    const payload = {
      app: 'Starhint',
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      marks: normalizeMarksMap(marks)
    };
    if (includeSettings) {
      payload.settings = Defaults.mergeSettings(settings);
    }
    return payload;
  }

  /**
   * Strictly validates an imported JSON object before applying it to storage.
   */
  function parseImportPayload(rawInput) {
    let parsed = rawInput;
    if (typeof rawInput === 'string') {
      try {
        parsed = JSON.parse(rawInput);
      } catch {
        return { ok: false, error: 'Invalid JSON syntax.' };
      }
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ok: false, error: 'Expected a JSON object.' };
    }

    const rawMarks = parsed.marks && typeof parsed.marks === 'object' ? parsed.marks : null;
    if (!rawMarks) {
      return { ok: false, error: 'Missing "marks" object in backup file.' };
    }

    const marks = normalizeMarksMap(rawMarks);
    const hasSettings = parsed.settings && typeof parsed.settings === 'object';
    const settings = hasSettings ? Defaults.mergeSettings(parsed.settings) : null;

    let totalEntries = 0;
    for (const ring of Object.values(marks)) {
      totalEntries += ring.entries.length;
    }

    return {
      ok: true,
      marks,
      settings,
      ringCount: Object.keys(marks).length,
      entryCount: totalEntries
    };
  }

  /**
   * Sorts mark letters cleanly: lowercase a-z first, then uppercase A-Z.
   */
  function sortMarkKeys(keys) {
    return [...keys].sort((a, b) => {
      const aLower = a >= 'a' && a <= 'z';
      const bLower = b >= 'a' && b <= 'z';
      if (aLower !== bLower) return aLower ? -1 : 1;
      return a.localeCompare(b);
    });
  }

  const exported = {
    normalizeMarksMap,
    getSettings,
    saveSettings,
    patchSettings,
    getMarks,
    saveMarks,
    upsertMark,
    updateRing,
    deleteMarkRing,
    getLocalMarks,
    setLocalMark,
    getLastJump,
    setLastJump,
    buildExportPayload,
    parseImportPayload,
    sortMarkKeys
  };

  root.Starhint = root.Starhint || {};
  root.Starhint.Storage = exported;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
