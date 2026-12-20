/**
 * Starhint shared constants, message names, command catalog, and visual helpers.
 * Dual-mode: attaches to globalThis.Starhint.Constants and exports for Node tests.
 */
(function (root) {
  'use strict';

  const STORAGE_KEYS = Object.freeze({
    MARKS: 'starhint_marks',
    LOCAL_MARKS: 'starhint_local_marks',
    SETTINGS: 'starhint_settings',
    LAST_JUMP: 'starhint_last_jump'
  });

  const SESSION_KEYS = Object.freeze({
    PENDING_SCROLLS: 'starhint_pending_scrolls',
    PREVIOUS_TAB: 'starhint_previous_tab'
  });

  const MSG = Object.freeze({
    GET_TAB_CONTEXT: 'STARHINT_GET_TAB_CONTEXT',
    OPEN_URL: 'STARHINT_OPEN_URL',
    NAVIGATE_MARK: 'STARHINT_NAVIGATE_MARK',
    CYCLE_MARK_DOMAIN_TAB: 'STARHINT_CYCLE_MARK_DOMAIN_TAB',
    GET_OPEN_DOMAINS: 'STARHINT_GET_OPEN_DOMAINS',
    QUERY_VOMNIBAR: 'STARHINT_QUERY_VOMNIBAR',
    TAB_ACTION: 'STARHINT_TAB_ACTION',
    RESTORE_SCROLL: 'STARHINT_RESTORE_SCROLL',
    CONSUME_PENDING_SCROLL: 'STARHINT_CONSUME_PENDING_SCROLL',
    GET_ACTIVE_TAB: 'STARHINT_GET_ACTIVE_TAB',
    OPEN_OPTIONS: 'STARHINT_OPEN_OPTIONS',
    COPY_FEEDBACK: 'STARHINT_COPY_FEEDBACK',
    TRIGGER_COMMAND: 'STARHINT_TRIGGER_COMMAND'
  });

  const COMMAND_CATALOG = Object.freeze([
    // Marks & Domain Rings
    { id: 'markCreate', category: 'Marks & Domain Rings', label: 'Mark current page (add/update domain)', defaultKey: 'm', takesLetter: true },
    { id: 'markLink', category: 'Marks & Domain Rings', label: 'Mark a link on page via hints', defaultKey: 'M', takesLetter: true },
    { id: 'markJump', category: 'Marks & Domain Rings', label: 'Jump to mark letter (or \'\' to bounce back)', defaultKey: '\'', takesLetter: true },
    { id: 'markJumpExact', category: 'Marks & Domain Rings', label: 'Jump to mark letter (backtick alias)', defaultKey: '`', takesLetter: true },
    { id: 'domainCycle', category: 'Marks & Domain Rings', label: 'Cycle open tabs matching mark domain', defaultKey: ',', takesLetter: true },
    { id: 'openMarksPalette', category: 'Marks & Domain Rings', label: 'Open Marks & Domain Rings palette', defaultKey: 'gm' },

    // Link Hints
    { id: 'hintsCurrent', category: 'Link Hints', label: 'Open link hints (current tab)', defaultKey: 'f' },
    { id: 'hintsNewTab', category: 'Link Hints', label: 'Open link hints (new tab)', defaultKey: 'af' },
    { id: 'hintsYank', category: 'Link Hints', label: 'Copy hinted link URL', defaultKey: 'yf' },

    // Scrolling & Navigation
    { id: 'scrollDown', category: 'Navigation', label: 'Scroll down', defaultKey: 'j' },
    { id: 'scrollUp', category: 'Navigation', label: 'Scroll up', defaultKey: 'k' },
    { id: 'scrollLeft', category: 'Navigation', label: 'Scroll left', defaultKey: 'h' },
    { id: 'scrollRight', category: 'Navigation', label: 'Scroll right', defaultKey: 'l' },
    { id: 'scrollHalfDown', category: 'Navigation', label: 'Scroll half-page down', defaultKey: 'd' },
    { id: 'scrollHalfUp', category: 'Navigation', label: 'Scroll half-page up', defaultKey: 'u' },
    { id: 'scrollHalfUpAlt', category: 'Navigation', label: 'Scroll half-page up (alias)', defaultKey: 'D' },
    { id: 'scrollTop', category: 'Navigation', label: 'Scroll to top', defaultKey: 'gg' },
    { id: 'scrollBottom', category: 'Navigation', label: 'Scroll to bottom', defaultKey: 'G' },
    { id: 'historyBack', category: 'Navigation', label: 'Go back in history', defaultKey: 'H' },
    { id: 'historyForward', category: 'Navigation', label: 'Go forward in history', defaultKey: 'L' },
    { id: 'reloadPage', category: 'Navigation', label: 'Reload page', defaultKey: 'r' },
    { id: 'hardReloadPage', category: 'Navigation', label: 'Hard reload (bypass cache)', defaultKey: 'R' },
    { id: 'goUpPath', category: 'Navigation', label: 'Go up one URL path level', defaultKey: 'gu' },
    { id: 'goRootPath', category: 'Navigation', label: 'Go to site root', defaultKey: 'gU' },
    { id: 'focusInput', category: 'Navigation', label: 'Focus first visible input', defaultKey: 'gi' },

    // Tabs
    { id: 'tabPrev', category: 'Tabs', label: 'Previous tab', defaultKey: 'J' },
    { id: 'tabPrevAlt', category: 'Tabs', label: 'Previous tab (alias)', defaultKey: 'gT' },
    { id: 'tabNext', category: 'Tabs', label: 'Next tab', defaultKey: 'K' },
    { id: 'tabNextAlt', category: 'Tabs', label: 'Next tab (alias)', defaultKey: 'gt' },
    { id: 'tabNew', category: 'Tabs', label: 'Open new tab', defaultKey: 't' },
    { id: 'tabClose', category: 'Tabs', label: 'Close current tab', defaultKey: 'x' },
    { id: 'tabRestore', category: 'Tabs', label: 'Restore last closed tab', defaultKey: 'X' },
    { id: 'tabDuplicate', category: 'Tabs', label: 'Duplicate current tab', defaultKey: 'yt' },
    { id: 'tabPin', category: 'Tabs', label: 'Toggle pin tab', defaultKey: 'p' },
    { id: 'tabMoveLeft', category: 'Tabs', label: 'Move tab left', defaultKey: '<<' },
    { id: 'tabMoveRight', category: 'Tabs', label: 'Move tab right', defaultKey: '>>' },
    { id: 'tabPreviousActive', category: 'Tabs', label: 'Switch to previously active tab', defaultKey: '^' },

    // Search, Palette & Utilities
    { id: 'vomnibarCurrent', category: 'Search & Palette', label: 'Open Vomnibar (current tab)', defaultKey: 'o' },
    { id: 'vomnibarNewTab', category: 'Search & Palette', label: 'Open Vomnibar (new tab)', defaultKey: 'O' },
    { id: 'vomnibarBookmarks', category: 'Search & Palette', label: 'Search bookmarks', defaultKey: 'b' },
    { id: 'vomnibarBookmarksNew', category: 'Search & Palette', label: 'Search bookmarks (new tab)', defaultKey: 'B' },
    { id: 'vomnibarTabs', category: 'Search & Palette', label: 'Search open tabs', defaultKey: 'T' },
    { id: 'findOpen', category: 'Search & Palette', label: 'Find in page', defaultKey: '/' },
    { id: 'findNext', category: 'Search & Palette', label: 'Next find match', defaultKey: 'n' },
    { id: 'findPrev', category: 'Search & Palette', label: 'Previous find match', defaultKey: 'N' },
    { id: 'copyUrl', category: 'Utilities', label: 'Copy current page URL', defaultKey: 'yy' },
    { id: 'insertMode', category: 'Utilities', label: 'Temporary insert mode (500ms)', defaultKey: 'i' },
    { id: 'insertModePermanent', category: 'Utilities', label: 'Permanent insert mode', defaultKey: 'gI' },
    { id: 'showHelp', category: 'Utilities', label: 'Show keyboard shortcuts help', defaultKey: '?' }
  ]);

  const MARK_LETTER_RE = /^[a-zA-Z]$/;

  // Warm celestial monogram hues for domains without loaded favicons
  const MONOGRAM_PALETTE = Object.freeze([
    { bg: '#2B2416', fg: '#F5B942', border: '#5A4520' },
    { bg: '#132829', fg: '#4FD1C5', border: '#235252' },
    { bg: '#202238', fg: '#9FB4FF', border: '#383E6B' },
    { bg: '#2E1E28', fg: '#F29BB2', border: '#5E344C' },
    { bg: '#1F2B1D', fg: '#8CE08A', border: '#365432' },
    { bg: '#2F221C', fg: '#FFA270', border: '#5E3D2E' },
    { bg: '#241F36', fg: '#C2A3FF', border: '#463A6C' },
    { bg: '#182633', fg: '#7CCBFF', border: '#2B4964' },
    { bg: '#2C1D20', fg: '#FF8A8A', border: '#5B3138' },
    { bg: '#1B2A26', fg: '#6EE7B7', border: '#2F554B' },
    { bg: '#2B2618', fg: '#E8D26E', border: '#584E28' },
    { bg: '#1E2130', fg: '#B8C4E0', border: '#3A4261' }
  ]);

  function getDomainStyle(domain) {
    const str = String(domain || '?').toLowerCase();
    // FNV-1a hash spreads similar prefixes (github.com vs gitlab.com) cleanly
    let hash = 0x811c9dc5;
    for (let i = 0; i < str.length; i += 1) {
      hash ^= str.charCodeAt(i);
      hash = Math.imul(hash, 0x01000193);
    }
    return MONOGRAM_PALETTE[(hash >>> 0) % MONOGRAM_PALETTE.length];
  }

  function getDomainInitial(domain) {
    const cleaned = String(domain || '?').replace(/^www\./i, '').trim();
    return (cleaned[0] || '?').toUpperCase();
  }

  const exported = {
    STORAGE_KEYS,
    SESSION_KEYS,
    MSG,
    COMMAND_CATALOG,
    MARK_LETTER_RE,
    MONOGRAM_PALETTE,
    getDomainStyle,
    getDomainInitial
  };

  root.Starhint = root.Starhint || {};
  root.Starhint.Constants = exported;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
