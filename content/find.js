/**
 * Minimal in-page Find controller using CSS Custom Highlight API when supported,
 * with clean DOM Range selection fallback and smooth match jumping (n / N).
 */
(function (root) {
  'use strict';

  const HIGHLIGHT_ALL = 'starhint-find-all';
  const HIGHLIGHT_ACTIVE = 'starhint-find-active';
  const MAX_MATCHES = 350;

  let highlightStyleInjected = false;

  function ensureHighlightStyles() {
    if (highlightStyleInjected) return;
    if (typeof CSS === 'undefined' || !CSS.highlights) return;
    const style = document.createElement('style');
    style.id = 'starhint-highlight-styles';
    style.textContent = `
      ::highlight(${HIGHLIGHT_ALL}) {
        background-color: rgba(245, 185, 66, 0.34);
        color: inherit;
      }
      ::highlight(${HIGHLIGHT_ACTIVE}) {
        background-color: #f5b942;
        color: #171207;
      }
    `;
    (document.head || document.documentElement)?.appendChild(style);
    highlightStyleInjected = true;
  }

  class FindController {
    constructor(ui) {
      this.ui = ui;
      this.query = '';
      this.ranges = [];
      this.index = -1;
      this.bar = null;
    }

    open(onClose) {
      ensureHighlightStyles();
      this.bar = this.ui.renderFindBar({
        onChange: (val) => this.updateQuery(val),
        onStep: (delta) => this.step(delta),
        onSubmit: () => {
          this.ui.closeFindBar();
          this.bar = null;
          if (this.ranges.length > 0 && this.index < 0) {
            this.index = 0;
          }
          this.paintActive();
          if (onClose) onClose();
        },
        onCancel: () => {
          this.cancel();
          if (onClose) onClose();
        }
      });
      if (this.query) {
        this.updateQuery(this.query);
      }
    }

    updateQuery(value) {
      this.query = String(value || '');
      this.ranges = [];
      this.index = -1;
      this.clearHighlights();

      const q = this.query.toLowerCase();
      if (!q || !document.body) {
        this.bar?.setCount(0, 0, false);
        return;
      }

      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
        acceptNode(node) {
          const parent = node.parentElement;
          if (!parent) return NodeFilter.FILTER_REJECT;
          if (parent.closest('#starhint-root, script, style, noscript, textarea')) {
            return NodeFilter.FILTER_REJECT;
          }
          if (!node.nodeValue || !node.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
          const style = window.getComputedStyle(parent);
          if (style.display === 'none' || style.visibility === 'hidden') return NodeFilter.FILTER_REJECT;
          return NodeFilter.FILTER_ACCEPT;
        }
      });

      let node;
      while ((node = walker.nextNode()) && this.ranges.length < MAX_MATCHES) {
        const text = node.nodeValue.toLowerCase();
        let pos = 0;
        while (this.ranges.length < MAX_MATCHES) {
          const idx = text.indexOf(q, pos);
          if (idx === -1) break;
          const range = document.createRange();
          range.setStart(node, idx);
          range.setEnd(node, idx + q.length);
          const rect = range.getBoundingClientRect();
          if (rect.width > 0 && rect.height > 0) {
            this.ranges.push(range);
          }
          pos = idx + Math.max(1, q.length);
        }
      }

      if (this.ranges.length > 0) {
        this.index = 0;
      }
      this.paintActive();
      this.bar?.setCount(this.ranges.length ? this.index + 1 : 0, this.ranges.length, true);
    }

    step(delta = 1) {
      if (!this.query) return false;
      if (this.ranges.length === 0) {
        this.updateQuery(this.query);
      }
      if (this.ranges.length === 0) return false;
      this.index = (this.index + delta + this.ranges.length) % this.ranges.length;
      this.paintActive();
      this.bar?.setCount(this.index + 1, this.ranges.length, true);
      return true;
    }

    paintActive() {
      if (typeof CSS !== 'undefined' && CSS.highlights && typeof Highlight !== 'undefined') {
        ensureHighlightStyles();
        if (this.ranges.length > 0) {
          CSS.highlights.set(HIGHLIGHT_ALL, new Highlight(...this.ranges));
          if (this.index >= 0 && this.ranges[this.index]) {
            const activeRange = this.ranges[this.index];
            CSS.highlights.set(HIGHLIGHT_ACTIVE, new Highlight(activeRange));
            this.scrollToRange(activeRange);
          }
        } else {
          this.clearHighlights();
        }
        return;
      }

      // Fallback using native Selection
      if (this.index >= 0 && this.ranges[this.index]) {
        const range = this.ranges[this.index];
        const sel = window.getSelection();
        if (sel) {
          sel.removeAllRanges();
          sel.addRange(range);
        }
        this.scrollToRange(range);
      }
    }

    scrollToRange(range) {
      try {
        const target = range.startContainer?.parentElement;
        if (target && typeof target.scrollIntoView === 'function') {
          target.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
        }
      } catch {
        // Ignore detached range errors
      }
    }

    clearHighlights() {
      if (typeof CSS !== 'undefined' && CSS.highlights) {
        CSS.highlights.delete(HIGHLIGHT_ALL);
        CSS.highlights.delete(HIGHLIGHT_ACTIVE);
      }
    }

    hasHighlights() {
      return this.ranges.length > 0 || Boolean(this.query);
    }

    cancel() {
      this.clearHighlights();
      this.query = '';
      this.ranges = [];
      this.index = -1;
      this.ui.closeFindBar();
      this.bar = null;
    }

    isOpen() {
      return Boolean(this.bar);
    }

    close() {
      this.ui.closeFindBar();
      this.bar = null;
    }
  }

  root.Starhint = root.Starhint || {};
  root.Starhint.FindController = FindController;
})(typeof globalThis !== 'undefined' ? globalThis : this);
