/**
 * Starhint Shadow DOM UI components:
 * - Isolated Shadow DOM root
 * - Safe DOM element builder (zero innerHTML with untrusted data)
 * - Mode/Chord HUD & Toast notifications
 * - Signature Domain Ring Cycler Dock
 * - Marks & Domain Rings Palette (gm)
 * - Unified Vomnibar (o/O/b/B/T)
 * - Keyboard Help Modal (?)
 */
(function (root) {
  'use strict';

  const { COMMAND_CATALOG, getDomainStyle, getDomainInitial } = root.Starhint.Constants;
  const { sortMarkKeys } = root.Starhint.Storage;
  const STYLES = root.Starhint.Styles;

  /**
   * Safe DOM element helper — never sets innerHTML.
   */
  function el(tag, attrs = null, children = []) {
    const node = document.createElement(tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v === null || v === undefined || v === false) continue;
        if (k === 'class') node.className = v;
        else if (k === 'text') node.textContent = String(v);
        else if (k === 'style' && typeof v === 'object') Object.assign(node.style, v);
        else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2).toLowerCase(), v);
        else node.setAttribute(k, v === true ? '' : String(v));
      }
    }
    const list = Array.isArray(children) ? children : [children];
    for (const child of list) {
      if (child === null || child === undefined || child === false) continue;
      if (typeof child === 'string' || typeof child === 'number') {
        node.appendChild(document.createTextNode(String(child)));
      } else {
        node.appendChild(child);
      }
    }
    return node;
  }

  function createDomainBadge(entry, sizePx = 30) {
    const style = getDomainStyle(entry.domain);
    const badge = el('div', {
      class: 'sh-domain-badge',
      style: {
        width: sizePx + 'px',
        height: sizePx + 'px',
        background: style.bg,
        color: style.fg,
        borderColor: style.border
      }
    });
    const fallback = () => {
      badge.textContent = getDomainInitial(entry.domain);
    };
    if (entry.favicon && (entry.favicon.startsWith('https://') || entry.favicon.startsWith('http://') || entry.favicon.startsWith('data:image/'))) {
      const img = el('img', { src: entry.favicon, alt: '' });
      img.addEventListener('error', fallback, { once: true });
      badge.appendChild(img);
    } else {
      fallback();
    }
    return badge;
  }

  function kbd(text, variant = '') {
    return el('span', { class: variant ? `sh-kbd ${variant}` : 'sh-kbd', text });
  }

  class StarhintUI {
    constructor() {
      this.host = null;
      this.shadow = null;
      this.hintsLayer = null;
      this.hudEl = null;
      this.hudTimer = null;
      this.modalEl = null;
      this.findEl = null;
      this.theme = 'dark';
    }

    ensureRoot() {
      if (this.host && this.shadow && document.documentElement?.contains(this.host)) {
        return this.shadow;
      }
      const rootEl = document.documentElement || document.body;
      if (!rootEl) return null;

      this.host = document.createElement('div');
      this.host.id = 'starhint-root';
      this.applyTheme(this.theme);
      this.shadow = this.host.attachShadow({ mode: 'open' });

      const styleEl = document.createElement('style');
      styleEl.textContent = STYLES;
      this.shadow.appendChild(styleEl);

      this.hintsLayer = el('div', { class: 'sh-hints-layer' });
      this.shadow.appendChild(this.hintsLayer);

      rootEl.appendChild(this.host);
      return this.shadow;
    }

    applyTheme(theme) {
      this.theme = theme || 'dark';
      if (!this.host) return;
      let resolved = this.theme;
      if (resolved === 'system') {
        resolved = window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
      }
      this.host.setAttribute('data-theme', resolved);
    }

    getHintsLayer() {
      this.ensureRoot();
      return this.hintsLayer;
    }

    clearHintsLayer() {
      if (this.hintsLayer) this.hintsLayer.textContent = '';
    }

    showHud({ keycap = '', text = '', sub = '', variant = '', durationMs = 0, extra = null }) {
      const shadow = this.ensureRoot();
      if (!shadow) return;
      this.hideHud();

      const dotClass = variant === 'warn' ? 'sh-hud-dot danger' : variant === 'teal' ? 'sh-hud-dot teal' : 'sh-hud-dot';
      const hudClass = variant === 'warn' ? 'sh-hud toast-warn' : variant === 'ok' ? 'sh-hud toast-ok' : 'sh-hud';

      this.hudEl = el('div', { class: hudClass }, [
        el('span', { class: dotClass }),
        keycap ? kbd(keycap, variant === 'teal' ? 'teal' : 'accent') : null,
        el('span', { class: 'sh-hud-text', text }),
        sub ? el('span', { class: 'sh-hud-sub', text: sub }) : null,
        extra
      ]);
      shadow.appendChild(this.hudEl);

      if (durationMs > 0) {
        this.hudTimer = window.setTimeout(() => this.hideHud(), durationMs);
      }
    }

    hideHud() {
      if (this.hudTimer) {
        clearTimeout(this.hudTimer);
        this.hudTimer = null;
      }
      if (this.hudEl) {
        this.hudEl.remove();
        this.hudEl = null;
      }
    }

    closeModal() {
      if (this.modalEl) {
        this.modalEl.remove();
        this.modalEl = null;
      }
    }

    isModalOpen() {
      return Boolean(this.modalEl);
    }

    hasVisibleHud() {
      return Boolean(this.hudEl);
    }

    /**
     * Marks & Domain Rings Palette (gm).
     */
    openMarksPalette({ marks, openDomains, onJump, onCycle, onAddCurrent, onOpenOptions, onClose }) {
      const shadow = this.ensureRoot();
      if (!shadow) return;
      this.closeModal();

      let filter = '';
      let activeIdx = 0;

      const input = el('input', {
        class: 'sh-modal-input',
        type: 'text',
        placeholder: 'Filter marks by letter, domain, or title…',
        autocomplete: 'off',
        spellcheck: 'false'
      });

      const listEl = el('div', { class: 'sh-modal-list' });

      const getFiltered = () => {
        const q = filter.trim().toLowerCase();
        const keys = sortMarkKeys(Object.keys(marks || {}));
        return keys
          .map((k) => marks[k])
          .filter((ring) => {
            if (!q) return true;
            if (ring.key.toLowerCase() === q) return true;
            return ring.entries.some((e) =>
              e.domain.toLowerCase().includes(q) ||
              (e.title || '').toLowerCase().includes(q) ||
              (e.label || '').toLowerCase().includes(q) ||
              e.url.toLowerCase().includes(q)
            );
          });
      };

      const renderList = () => {
        listEl.textContent = '';
        const rings = getFiltered();
        if (rings.length === 0) {
          listEl.appendChild(el('div', { class: 'sh-empty' }, [
            el('strong', { text: filter ? 'No matching marks' : 'No marks yet' }),
            filter
              ? 'Try clearing your filter.'
              : 'Press m + a letter on any page to start a domain ring. Press m + the same letter on another domain to add it to that ring!'
          ]));
          return;
        }
        if (activeIdx >= rings.length) activeIdx = 0;
        if (activeIdx < 0) activeIdx = rings.length - 1;

        rings.forEach((ring, idx) => {
          const active = ring.entries[ring.activeIndex] || ring.entries[0];
          const pills = ring.entries.map((entry, eIdx) => {
            const isOpen = Boolean(openDomains && openDomains[entry.domain]?.length);
            return el('span', { class: eIdx === ring.activeIndex ? 'sh-ring-pill current' : 'sh-ring-pill' }, [
              isOpen ? el('span', { class: 'dot' }) : null,
              entry.domain
            ]);
          });

          const row = el('button', {
            type: 'button',
            class: idx === activeIdx ? 'sh-list-item active' : 'sh-list-item',
            onMouseenter: () => { activeIdx = idx; updateActiveClass(); },
            onClick: () => { this.closeModal(); onJump(ring.key, false); }
          }, [
            kbd(ring.key, 'accent'),
            el('div', { class: 'sh-item-body' }, [
              el('div', { class: 'sh-item-title', text: active.label || active.title || active.domain }),
              el('div', { class: 'sh-ring-pills' }, pills)
            ]),
            el('span', {
              class: 'sh-item-tag mark',
              text: `${ring.entries.length} ${ring.entries.length === 1 ? 'domain' : 'domains'}`
            })
          ]);
          listEl.appendChild(row);
        });
      };

      const updateActiveClass = () => {
        const items = listEl.querySelectorAll('.sh-list-item');
        items.forEach((node, i) => node.classList.toggle('active', i === activeIdx));
      };

      input.addEventListener('input', () => {
        filter = input.value;
        activeIdx = 0;
        renderList();
      });

      input.addEventListener('keydown', (e) => {
        const rings = getFiltered();
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          this.closeModal();
          onClose();
        } else if (e.key === 'ArrowDown' || (e.ctrlKey && e.key === 'n')) {
          e.preventDefault();
          e.stopPropagation();
          activeIdx = rings.length ? (activeIdx + 1) % rings.length : 0;
          updateActiveClass();
          listEl.children[activeIdx]?.scrollIntoView({ block: 'nearest' });
        } else if (e.key === 'ArrowUp' || (e.ctrlKey && e.key === 'p')) {
          e.preventDefault();
          e.stopPropagation();
          activeIdx = rings.length ? (activeIdx - 1 + rings.length) % rings.length : 0;
          updateActiveClass();
          listEl.children[activeIdx]?.scrollIntoView({ block: 'nearest' });
        } else if (e.key === 'Enter' && rings[activeIdx]) {
          e.preventDefault();
          e.stopPropagation();
          const key = rings[activeIdx].key;
          this.closeModal();
          onJump(key, e.shiftKey);
        } else if (e.key === 'Tab' && rings[activeIdx]) {
          e.preventDefault();
          e.stopPropagation();
          const key = rings[activeIdx].key;
          this.closeModal();
          onCycle(key);
        } else if (e.key === '+' && rings[activeIdx] && filter === '') {
          e.preventDefault();
          e.stopPropagation();
          const key = rings[activeIdx].key;
          this.closeModal();
          onAddCurrent(key);
        }
      });

      const backdrop = el('div', {
        class: 'sh-backdrop',
        onClick: (e) => {
          if (e.target === backdrop) {
            this.closeModal();
            onClose();
          }
        }
      }, [
        el('div', { class: 'sh-modal' }, [
          el('div', { class: 'sh-modal-header' }, [
            el('span', { class: 'sh-modal-badge', text: 'Marks' }),
            input
          ]),
          listEl,
          el('div', { class: 'sh-modal-footer' }, [
            el('div', { class: 'sh-footer-group' }, [
              el('span', { class: 'sh-cycler-hint' }, [kbd('Enter'), 'Jump']),
              el('span', { class: 'sh-cycler-hint' }, [kbd('Tab'), 'Cycle ring']),
              el('span', { class: 'sh-cycler-hint' }, [kbd('Shift+Enter'), 'New tab'])
            ]),
            el('button', {
              type: 'button',
              class: 'sh-mirror-pill',
              onClick: () => { this.closeModal(); onOpenOptions(); }
            }, 'Manage in Studio →')
          ])
        ])
      ]);

      this.modalEl = backdrop;
      shadow.appendChild(backdrop);
      renderList();
      requestAnimationFrame(() => input.focus());
    }

    /**
     * Unified Vomnibar (o, O, b, B, T).
     */
    openVomnibar({ mode, newTab, onQuery, onSelectItem, onSubmitRaw, onClose }) {
      const shadow = this.ensureRoot();
      if (!shadow) return;
      this.closeModal();

      const badgeLabel = mode === 'bookmarks' ? 'Bookmarks' : mode === 'tabs' ? 'Open Tabs' : newTab ? 'New Tab' : 'Go To';
      const placeholder = mode === 'bookmarks'
        ? 'Search bookmarks…'
        : mode === 'tabs'
          ? 'Switch to open tab…'
          : 'Search URL, tabs, bookmarks, marks, or the web…';

      let items = [];
      let activeIdx = 0;
      let queryToken = 0;

      const input = el('input', {
        class: 'sh-modal-input',
        type: 'text',
        placeholder,
        autocomplete: 'off',
        spellcheck: 'false'
      });

      const listEl = el('div', { class: 'sh-modal-list' });

      const renderItems = () => {
        listEl.textContent = '';
        if (items.length === 0) {
          listEl.appendChild(el('div', { class: 'sh-empty' }, [
            el('strong', { text: input.value.trim() ? 'Press Enter to search or open URL' : 'Start typing to search' }),
            mode === 'all' ? 'Matches your Starhint marks, open tabs, bookmarks, and history.' : ''
          ]));
          return;
        }
        if (activeIdx >= items.length) activeIdx = 0;
        if (activeIdx < 0) activeIdx = items.length - 1;

        items.forEach((item, idx) => {
          const badge = item.type === 'mark'
            ? kbd(item.key, 'accent')
            : createDomainBadge({ domain: item.domain || 'web' }, 24);
          const tagClass = item.type === 'mark' ? 'sh-item-tag mark' : item.type === 'tab' ? 'sh-item-tag tab' : 'sh-item-tag';
          const tagText = item.type === 'mark'
            ? `${item.domainCount}d mark`
            : item.type === 'tab'
              ? (item.active ? 'current' : 'tab')
              : item.type;

          const row = el('button', {
            type: 'button',
            class: idx === activeIdx ? 'sh-list-item active' : 'sh-list-item',
            onMouseenter: () => {
              activeIdx = idx;
              listEl.querySelectorAll('.sh-list-item').forEach((n, i) => n.classList.toggle('active', i === activeIdx));
            },
            onClick: () => {
              this.closeModal();
              onSelectItem(item, newTab);
            }
          }, [
            badge,
            el('div', { class: 'sh-item-body' }, [
              el('div', { class: 'sh-item-title', text: item.title || item.url }),
              el('div', { class: 'sh-item-sub', text: item.subtitle || item.url })
            ]),
            el('span', { class: tagClass, text: tagText })
          ]);
          listEl.appendChild(row);
        });
      };

      const fetchResults = async (q) => {
        const token = ++queryToken;
        const result = await onQuery(mode, q);
        if (token !== queryToken) return;
        items = Array.isArray(result) ? result : [];
        activeIdx = 0;
        renderItems();
      };

      input.addEventListener('input', () => {
        fetchResults(input.value);
      });

      input.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          this.closeModal();
          onClose();
        } else if (e.key === 'ArrowDown' || (e.key === 'Tab' && !e.shiftKey) || (e.ctrlKey && e.key === 'n')) {
          e.preventDefault();
          e.stopPropagation();
          if (items.length) {
            activeIdx = (activeIdx + 1) % items.length;
            listEl.querySelectorAll('.sh-list-item').forEach((n, i) => n.classList.toggle('active', i === activeIdx));
            listEl.children[activeIdx]?.scrollIntoView({ block: 'nearest' });
          }
        } else if (e.key === 'ArrowUp' || (e.key === 'Tab' && e.shiftKey) || (e.ctrlKey && e.key === 'p')) {
          e.preventDefault();
          e.stopPropagation();
          if (items.length) {
            activeIdx = (activeIdx - 1 + items.length) % items.length;
            listEl.querySelectorAll('.sh-list-item').forEach((n, i) => n.classList.toggle('active', i === activeIdx));
            listEl.children[activeIdx]?.scrollIntoView({ block: 'nearest' });
          }
        } else if (e.key === 'Enter') {
          e.preventDefault();
          e.stopPropagation();
          const openNew = newTab || e.shiftKey;
          const raw = input.value.trim();
          this.closeModal();
          if (items[activeIdx]) {
            onSelectItem(items[activeIdx], openNew);
          } else if (raw) {
            onSubmitRaw(raw, openNew);
          } else {
            onClose();
          }
        }
      });

      const backdrop = el('div', {
        class: 'sh-backdrop',
        onClick: (e) => {
          if (e.target === backdrop) {
            this.closeModal();
            onClose();
          }
        }
      }, [
        el('div', { class: 'sh-modal' }, [
          el('div', { class: 'sh-modal-header' }, [
            el('span', { class: mode === 'tabs' ? 'sh-modal-badge teal' : 'sh-modal-badge', text: badgeLabel }),
            input
          ]),
          listEl,
          el('div', { class: 'sh-modal-footer' }, [
            el('div', { class: 'sh-footer-group' }, [
              el('span', { class: 'sh-cycler-hint' }, [kbd('Enter'), newTab ? 'Open in new tab' : 'Open']),
              el('span', { class: 'sh-cycler-hint' }, [kbd('Shift+Enter'), 'New tab']),
              el('span', { class: 'sh-cycler-hint' }, [kbd('Tab'), 'Next']),
              el('span', { class: 'sh-cycler-hint' }, [kbd('Esc'), 'Close'])
            ])
          ])
        ])
      ]);

      this.modalEl = backdrop;
      shadow.appendChild(backdrop);
      fetchResults('');
      requestAnimationFrame(() => input.focus());
    }

    /**
     * Categorized Keybindings Help Modal (?).
     */
    openHelpModal({ settings, onOpenOptions, onClose }) {
      const shadow = this.ensureRoot();
      if (!shadow) return;
      this.closeModal();

      let filter = '';
      const input = el('input', {
        class: 'sh-modal-input',
        type: 'text',
        placeholder: 'Search shortcuts (e.g. cycle, mark, tab, hint)…',
        autocomplete: 'off'
      });

      const grid = el('div', { class: 'sh-help-grid' });

      const render = () => {
        grid.textContent = '';
        const q = filter.trim().toLowerCase();
        const groups = new Map();
        for (const cmd of COMMAND_CATALOG) {
          const boundKey = settings.keybindings?.[cmd.id] ?? cmd.defaultKey;
          if (!boundKey) continue;
          if (q && !cmd.label.toLowerCase().includes(q) && !cmd.category.toLowerCase().includes(q) && !boundKey.toLowerCase().includes(q)) {
            continue;
          }
          if (!groups.has(cmd.category)) groups.set(cmd.category, []);
          groups.get(cmd.category).push({ ...cmd, boundKey });
        }
        if (groups.size === 0) {
          grid.appendChild(el('div', { class: 'sh-empty', style: { gridColumn: '1 / -1' } }, [
            el('strong', { text: 'No matching shortcuts' })
          ]));
          return;
        }
        for (const [category, cmds] of groups.entries()) {
          const card = el('div', { class: 'sh-help-cat' }, [
            el('h4', { text: category }),
            ...cmds.map((cmd) => el('div', { class: 'sh-help-row' }, [
              el('span', { text: cmd.label }),
              el('div', { class: 'sh-help-keys' }, [
                kbd(cmd.boundKey, cmd.category === 'Marks & Domain Rings' ? 'accent' : ''),
                cmd.takesLetter ? kbd('a–z') : null
              ])
            ]))
          ]);
          grid.appendChild(card);
        }
      };

      input.addEventListener('input', () => {
        filter = input.value;
        render();
      });

      input.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' || (e.key === '?' && filter === '')) {
          e.preventDefault();
          e.stopPropagation();
          this.closeModal();
          onClose();
        }
      });

      const backdrop = el('div', {
        class: 'sh-backdrop',
        onClick: (e) => {
          if (e.target === backdrop) {
            this.closeModal();
            onClose();
          }
        }
      }, [
        el('div', { class: 'sh-modal wide' }, [
          el('div', { class: 'sh-modal-header' }, [
            el('span', { class: 'sh-modal-badge', text: 'Starhint' }),
            input
          ]),
          grid,
          el('div', { class: 'sh-modal-footer' }, [
            el('div', { class: 'sh-footer-group' }, [
              el('span', { class: 'sh-cycler-hint' }, [kbd('m'), 'mark']),
              el('span', { class: 'sh-cycler-hint' }, [kbd('\''), 'jump']),
              el('span', { class: 'sh-cycler-hint' }, [kbd(','), 'cycle domains']),
              settings.jkExitInsert ? el('span', { class: 'sh-cycler-hint' }, [kbd('jk'), 'exit insert']) : null,
              el('span', { class: 'sh-cycler-hint' }, [kbd('Ctrl+['), 'exit insert']),
              el('span', { class: 'sh-cycler-hint' }, [kbd('Alt+a'), 'exit insert/hints']),
              el('span', { class: 'sh-cycler-hint' }, [kbd('Esc'), 'close'])
            ]),
            el('button', {
              type: 'button',
              class: 'sh-mirror-pill',
              onClick: () => { this.closeModal(); onOpenOptions(); }
            }, 'Customize Keys & Marks →')
          ])
        ])
      ]);

      this.modalEl = backdrop;
      shadow.appendChild(backdrop);
      render();
      requestAnimationFrame(() => input.focus());
    }

    renderFindBar({ onChange, onStep, onSubmit, onCancel }) {
      const shadow = this.ensureRoot();
      if (!shadow) return null;
      this.closeFindBar();

      const input = el('input', {
        class: 'sh-find-input',
        type: 'text',
        placeholder: 'Find in page…',
        autocomplete: 'off',
        spellcheck: 'false'
      });
      const countEl = el('span', { class: 'sh-find-count', text: '' });

      input.addEventListener('input', () => onChange(input.value));
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          onCancel();
        } else if (e.key === 'Enter') {
          e.preventDefault();
          e.stopPropagation();
          if (e.shiftKey) onStep(-1);
          else onSubmit();
        }
      });

      this.findEl = el('div', { class: 'sh-find-bar' }, [
        kbd('/', 'accent'),
        input,
        countEl
      ]);
      shadow.appendChild(this.findEl);
      requestAnimationFrame(() => input.focus());

      return {
        setCount(current, total, hasQuery) {
          if (!hasQuery) {
            countEl.textContent = '';
            countEl.className = 'sh-find-count';
            return;
          }
          countEl.textContent = total === 0 ? '0 / 0' : `${current} / ${total}`;
          countEl.className = total === 0 ? 'sh-find-count none' : 'sh-find-count';
        },
        focus() {
          input.focus();
          input.select();
        }
      };
    }

    closeFindBar() {
      if (this.findEl) {
        this.findEl.remove();
        this.findEl = null;
      }
    }
  }

  root.Starhint = root.Starhint || {};
  root.Starhint.el = el;
  root.Starhint.StarhintUI = StarhintUI;
})(typeof globalThis !== 'undefined' ? globalThis : this);
