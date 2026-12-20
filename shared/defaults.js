/**
 * Default Starhint settings, keybindings, and optional sample rings for onboarding.
 */
(function (root) {
  'use strict';

  const Constants = root.Starhint?.Constants || (typeof require === 'function' ? require('./constants.js') : null);

  function buildDefaultBindings() {
    const map = {};
    for (const cmd of Constants.COMMAND_CATALOG) {
      map[cmd.id] = cmd.defaultKey;
    }
    return map;
  }

  const DEFAULT_SETTINGS = Object.freeze({
    enabled: true,
    theme: 'dark',                 // 'dark' | 'light' | 'system'
    hintCharacters: 'sadfjklewcmpgh',
    hintSize: 'md',                // 'sm' | 'md' | 'lg'
    scrollStep: 88,                // px per j/k press
    smoothScroll: true,
    cycleMode: 'preview',          // 'preview' | 'instant'
    cycleDelayMs: 750,             // auto-commit delay in preview mode
    switchToOpenTab: true,         // focus existing tab on target domain when cycling/jumping
    strictLocalLowercase: false,   // if true, lowercase ' also checks per-page local scroll mark first
    jkExitInsert: true,            // exit insert mode / blur inputs on fast consecutive `jk`
    jkExitTimeoutMs: 220,          // max ms between `j` and `k` to exit insert mode
    searchEngine: 'https://www.google.com/search?q=%s',
    excludedUrls: [
      'localhost:8000/*'
    ],
    keybindings: Object.freeze(buildDefaultBindings())
  });

  function mergeSettings(raw) {
    const source = raw && typeof raw === 'object' ? raw : {};
    const bindings = buildDefaultBindings();
    if (source.keybindings && typeof source.keybindings === 'object') {
      for (const cmd of Constants.COMMAND_CATALOG) {
        const val = source.keybindings[cmd.id];
        if (typeof val === 'string') {
          bindings[cmd.id] = val.trim();
        }
      }
    }

    const cycleDelay = Number(source.cycleDelayMs);
    const scrollStep = Number(source.scrollStep);
    const jkTimeout = Number(source.jkExitTimeoutMs);
    const hintChars = typeof source.hintCharacters === 'string' && source.hintCharacters.trim().length >= 2
      ? source.hintCharacters.trim().toLowerCase()
      : DEFAULT_SETTINGS.hintCharacters;

    return {
      enabled: typeof source.enabled === 'boolean' ? source.enabled : DEFAULT_SETTINGS.enabled,
      theme: ['dark', 'light', 'system'].includes(source.theme) ? source.theme : DEFAULT_SETTINGS.theme,
      hintCharacters: hintChars,
      hintSize: ['sm', 'md', 'lg'].includes(source.hintSize) ? source.hintSize : DEFAULT_SETTINGS.hintSize,
      scrollStep: Number.isFinite(scrollStep) ? Math.min(400, Math.max(24, Math.round(scrollStep))) : DEFAULT_SETTINGS.scrollStep,
      smoothScroll: typeof source.smoothScroll === 'boolean' ? source.smoothScroll : DEFAULT_SETTINGS.smoothScroll,
      cycleMode: ['preview', 'instant'].includes(source.cycleMode) ? source.cycleMode : DEFAULT_SETTINGS.cycleMode,
      cycleDelayMs: Number.isFinite(cycleDelay) ? Math.min(2500, Math.max(250, Math.round(cycleDelay))) : DEFAULT_SETTINGS.cycleDelayMs,
      switchToOpenTab: typeof source.switchToOpenTab === 'boolean' ? source.switchToOpenTab : DEFAULT_SETTINGS.switchToOpenTab,
      strictLocalLowercase: typeof source.strictLocalLowercase === 'boolean'
        ? source.strictLocalLowercase
        : DEFAULT_SETTINGS.strictLocalLowercase,
      jkExitInsert: typeof source.jkExitInsert === 'boolean'
        ? source.jkExitInsert
        : DEFAULT_SETTINGS.jkExitInsert,
      jkExitTimeoutMs: Number.isFinite(jkTimeout)
        ? Math.min(500, Math.max(100, Math.round(jkTimeout)))
        : DEFAULT_SETTINGS.jkExitTimeoutMs,
      searchEngine: typeof source.searchEngine === 'string' && source.searchEngine.trim()
        ? source.searchEngine.trim()
        : DEFAULT_SETTINGS.searchEngine,
      excludedUrls: Array.isArray(source.excludedUrls)
        ? source.excludedUrls.map((item) => String(item || '').trim()).filter(Boolean)
        : [],
      keybindings: bindings
    };
  }

  /**
   * Optional example rings loaded only when the user clicks "Load example rings".
   */
  function createExampleRings() {
    const now = Date.now();
    return {
      g: {
        key: 'g',
        mirrorPath: false,
        activeIndex: 0,
        updatedAt: now,
        entries: [
          {
            id: 'ex_g_github',
            domain: 'github.com',
            url: 'https://github.com/explore',
            title: 'Explore GitHub',
            label: 'GitHub',
            scrollX: 0,
            scrollY: 0,
            favicon: '',
            updatedAt: now
          },
          {
            id: 'ex_g_gitlab',
            domain: 'gitlab.com',
            url: 'https://gitlab.com/explore',
            title: 'Explore GitLab',
            label: 'GitLab',
            scrollX: 0,
            scrollY: 0,
            favicon: '',
            updatedAt: now - 1000
          },
          {
            id: 'ex_g_codeberg',
            domain: 'codeberg.org',
            url: 'https://codeberg.org/explore/repos',
            title: 'Explore Codeberg',
            label: 'Codeberg',
            scrollX: 0,
            scrollY: 0,
            favicon: '',
            updatedAt: now - 2000
          }
        ]
      },
      w: {
        key: 'w',
        mirrorPath: true,
        activeIndex: 0,
        updatedAt: now,
        entries: [
          {
            id: 'ex_w_en',
            domain: 'en.wikipedia.org',
            url: 'https://en.wikipedia.org/wiki/Main_Page',
            title: 'Wikipedia (EN)',
            label: 'English',
            scrollX: 0,
            scrollY: 0,
            favicon: '',
            updatedAt: now
          },
          {
            id: 'ex_w_simple',
            domain: 'simple.wikipedia.org',
            url: 'https://simple.wikipedia.org/wiki/Main_Page',
            title: 'Simple English Wikipedia',
            label: 'Simple',
            scrollX: 0,
            scrollY: 0,
            favicon: '',
            updatedAt: now - 1000
          }
        ]
      },
      d: {
        key: 'd',
        mirrorPath: false,
        activeIndex: 0,
        updatedAt: now,
        entries: [
          {
            id: 'ex_d_mdn',
            domain: 'developer.mozilla.org',
            url: 'https://developer.mozilla.org/en-US/docs/Web/API',
            title: 'MDN Web APIs',
            label: 'MDN',
            scrollX: 0,
            scrollY: 0,
            favicon: '',
            updatedAt: now
          },
          {
            id: 'ex_d_chrome',
            domain: 'developer.chrome.com',
            url: 'https://developer.chrome.com/docs/extensions',
            title: 'Chrome Extensions Docs',
            label: 'Chrome Docs',
            scrollX: 0,
            scrollY: 0,
            favicon: '',
            updatedAt: now - 1000
          },
          {
            id: 'ex_d_can',
            domain: 'caniuse.com',
            url: 'https://caniuse.com/',
            title: 'Can I use',
            label: 'CanIUse',
            scrollX: 0,
            scrollY: 0,
            favicon: '',
            updatedAt: now - 2000
          }
        ]
      }
    };
  }

  const exported = {
    DEFAULT_SETTINGS,
    buildDefaultBindings,
    mergeSettings,
    createExampleRings
  };

  root.Starhint = root.Starhint || {};
  root.Starhint.Defaults = exported;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
