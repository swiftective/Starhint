/**
 * Starhint Link Hints engine.
 * Discovers visible interactive elements (or anchor links for mark-a-link mode),
 * assigns prefix-free home-row codes, and filters live as the user types.
 */
(function (root) {
  'use strict';

  const { generateHintCodes, normalizeHttpUrl, isAltAExit } = root.Starhint.DomainUtils;
  const el = root.Starhint.el;

  const CLICKABLE_SELECTOR = [
    'a[href]',
    'button:not([disabled])',
    'input:not([type="hidden"]):not([disabled])',
    'select:not([disabled])',
    'textarea:not([disabled])',
    'summary',
    '[role="button"]:not([aria-disabled="true"])',
    '[role="link"]:not([aria-disabled="true"])',
    '[role="tab"]:not([aria-disabled="true"])',
    '[role="menuitem"]:not([aria-disabled="true"])',
    '[role="checkbox"]:not([aria-disabled="true"])',
    '[role="radio"]:not([aria-disabled="true"])',
    '[role="option"]:not([aria-disabled="true"])',
    '[onclick]',
    '[tabindex]:not([tabindex="-1"])'
  ].join(',');

  const LINK_ONLY_SELECTOR = 'a[href]';
  const MAX_HINTS = 260;

  function isElementVisible(node, rect) {
    if (!rect || rect.width < 2 || rect.height < 2) return false;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    if (rect.bottom <= 2 || rect.right <= 2 || rect.top >= vh - 2 || rect.left >= vw - 2) {
      return false;
    }
    const style = window.getComputedStyle(node);
    if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) {
      return false;
    }
    if (style.pointerEvents === 'none') return false;
    return true;
  }

  function collectTargets(linksOnly) {
    const selector = linksOnly ? LINK_ONLY_SELECTOR : CLICKABLE_SELECTOR;
    const raw = [];
    const seen = new Set();

    const walk = (docOrShadow) => {
      if (raw.length >= MAX_HINTS * 2) return;
      let nodes;
      try {
        nodes = docOrShadow.querySelectorAll(selector);
      } catch {
        return;
      }
      for (const node of nodes) {
        if (node.id === 'starhint-root' || node.closest?.('#starhint-root')) continue;
        if (seen.has(node)) continue;
        if (linksOnly) {
          const href = node.getAttribute('href') || '';
          const resolved = normalizeHttpUrl(node.href || href, false);
          if (!resolved) continue;
        }
        const rect = node.getBoundingClientRect();
        if (!isElementVisible(node, rect)) continue;

        // Avoid redundant wrapper duplicates when parent is already clickable and tiny diff
        const parentLink = node.parentElement?.closest('a[href], button');
        if (!linksOnly && parentLink && seen.has(parentLink)) {
          const pRect = parentLink.getBoundingClientRect();
          if (Math.abs(pRect.left - rect.left) < 8 && Math.abs(pRect.top - rect.top) < 8 &&
              Math.abs(pRect.width - rect.width) < 16 && Math.abs(pRect.height - rect.height) < 16) {
            continue;
          }
        }

        seen.add(node);
        raw.push({ node, rect });
        if (raw.length >= MAX_HINTS) break;
      }
    };

    walk(document);
    // Keep top-to-bottom, left-to-right order so codes feel spatial & predictable
    raw.sort((a, b) => {
      const rowDiff = Math.round(a.rect.top / 16) - Math.round(b.rect.top / 16);
      return rowDiff !== 0 ? rowDiff : a.rect.left - b.rect.left;
    });
    return raw;
  }

  class HintController {
    constructor(ui) {
      this.ui = ui;
      this.active = false;
      this.mode = 'current'; // 'current' | 'newtab' | 'yank' | 'mark'
      this.typed = '';
      this.items = [];
      this.onComplete = null;
      this.onCancel = null;
      this.hintSize = 'md';
      this.shiftPreview = false;
      this.shiftRequested = false;
      this._onShiftKey = (e) => {
        if (!this.active || this.mode !== 'current') return;
        const nextShift = this.shiftRequested || Boolean(e.shiftKey);
        if (nextShift === this.shiftPreview) return;
        this.shiftPreview = nextShift;
        for (const item of this.items) {
          item.badge.classList.toggle('mode-newtab', nextShift);
        }
      };
    }

    start({ mode = 'current', alphabet, hintSize = 'md', onComplete, onCancel }) {
      this.stop(false);
      const linksOnly = mode === 'mark' || mode === 'yank';
      const targets = collectTargets(linksOnly);
      if (targets.length === 0) {
        return 0;
      }

      const codes = generateHintCodes(targets.length, alphabet);
      const layer = this.ui.getHintsLayer();
      layer.textContent = '';

      this.mode = mode;
      this.hintSize = hintSize;
      this.typed = '';
      this.onComplete = onComplete;
      this.onCancel = onCancel;
      this.active = true;
      this.shiftPreview = false;
      this.shiftRequested = false;
      this.items = [];
      document.addEventListener('keydown', this._onShiftKey, true);
      document.addEventListener('keyup', this._onShiftKey, true);

      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const modeClass = mode === 'newtab'
        ? 'mode-newtab'
        : mode === 'yank'
          ? 'mode-yank'
          : mode === 'mark'
            ? 'mode-mark'
            : '';

      const frag = document.createDocumentFragment();
      for (let i = 0; i < targets.length; i += 1) {
        const { node, rect } = targets[i];
        const code = codes[i];
        const shiftY = rect.top > 16 ? 14 : 0;
        const left = Math.min(Math.max(2, Math.round(rect.left - 4)), vw - 44);
        const top = Math.min(Math.max(2, Math.round(rect.top - shiftY)), vh - 26);

        const matchedSpan = el('span', { class: 'matched', text: '' });
        const restSpan = el('span', { text: code });
        const badge = el('div', {
          class: `sh-hint size-${hintSize}${modeClass ? ' ' + modeClass : ''}`,
          style: { left: left + 'px', top: top + 'px' }
        }, [matchedSpan, restSpan]);

        frag.appendChild(badge);
        this.items.push({ node, code, badge, matchedSpan, restSpan });
      }
      layer.appendChild(frag);
      return targets.length;
    }

    updateVisibility() {
      const prefix = this.typed;
      const matches = [];
      for (const item of this.items) {
        if (item.code.startsWith(prefix)) {
          item.badge.style.display = 'inline-flex';
          item.matchedSpan.textContent = item.code.slice(0, prefix.length);
          item.restSpan.textContent = item.code.slice(prefix.length);
          matches.push(item);
        } else {
          item.badge.style.display = 'none';
        }
      }
      return matches;
    }

    handleKey(e) {
      if (!this.active) return false;
      if (e.key === 'Shift' || e.key === 'Control' || e.key === 'Alt' || e.key === 'Meta') {
        return false;
      }
      e.preventDefault();
      e.stopPropagation();

      if (e.key === 'Escape' || isAltAExit(e)) {
        this.stop(true);
        return true;
      }
      if (e.key === 'Backspace') {
        if (this.typed.length > 0) {
          this.typed = this.typed.slice(0, -1);
          if (this.typed.length === 0 && this.mode === 'current') {
            this.shiftRequested = false;
            this.shiftPreview = Boolean(e.shiftKey);
            for (const item of this.items) {
              item.badge.classList.toggle('mode-newtab', this.shiftPreview);
            }
          }
          this.updateVisibility();
        } else {
          this.stop(true);
        }
        return true;
      }
      if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const ch = e.key.toLowerCase();
        const nextTyped = this.typed + ch;
        const candidates = this.items.filter((item) => item.code.startsWith(nextTyped));
        if (candidates.length === 0) {
          return true;
        }
        if (this.mode === 'current' && e.shiftKey) {
          this.shiftRequested = true;
          if (!this.shiftPreview) {
            this.shiftPreview = true;
            for (const item of this.items) {
              item.badge.classList.add('mode-newtab');
            }
          }
        }
        this.typed = nextTyped;
        const matches = this.updateVisibility();
        if (matches.length === 1 && matches[0].code === this.typed) {
          const picked = matches[0];
          const done = this.onComplete;
          const mode = this.mode;
          const openInNewTab = mode === 'current' && this.shiftRequested;
          this.stop(false);
          if (done) done(picked.node, mode, { openInNewTab });
        }
        return true;
      }
      return true;
    }

    stop(triggerCancel = false) {
      const cancelFn = triggerCancel ? this.onCancel : null;
      this.active = false;
      this.shiftPreview = false;
      this.shiftRequested = false;
      document.removeEventListener('keydown', this._onShiftKey, true);
      document.removeEventListener('keyup', this._onShiftKey, true);
      this.items = [];
      this.typed = '';
      this.onComplete = null;
      this.onCancel = null;
      this.ui.clearHintsLayer();
      if (cancelFn) cancelFn();
    }
  }

  root.Starhint = root.Starhint || {};
  root.Starhint.HintController = HintController;
})(typeof globalThis !== 'undefined' ? globalThis : this);
