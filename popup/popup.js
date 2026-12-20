/**
 * Starhint Popup Controller.
 * Provides one-click site toggle, quick page marking into domain rings,
 * instant ring cycling, expandable domain inspection, and navigation to Studio.
 */
(function () {
  'use strict';

  const { MSG, MARK_LETTER_RE, getDomainStyle, getDomainInitial } = Starhint.Constants;
  const {
    normalizeHttpUrl,
    getDomainKey,
    getPathPreview,
    removeRingEntry,
    isUrlExcluded,
    resolveEntryTargetUrl
  } = Starhint.DomainUtils;
  const { createExampleRings } = Starhint.Defaults;
  const {
    getSettings,
    patchSettings,
    getMarks,
    saveMarks,
    upsertMark,
    updateRing,
    sortMarkKeys
  } = Starhint.Storage;

  const state = {
    tab: null,
    settings: null,
    marks: {},
    openDomains: {},
    expanded: new Set()
  };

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
      node.appendChild(typeof child === 'string' || typeof child === 'number' ? document.createTextNode(String(child)) : child);
    }
    return node;
  }

  let toastTimer = null;
  function showToast(message) {
    const toast = document.getElementById('toast');
    toast.textContent = message;
    toast.hidden = false;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toast.hidden = true; }, 1900);
  }

  function applyTheme(theme) {
    let resolved = theme || 'dark';
    if (resolved === 'system') {
      resolved = window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
    }
    document.documentElement.setAttribute('data-theme', resolved);
  }

  function makeFaviconBadge(domain, url, size = 30) {
    const palette = getDomainStyle(domain);
    const badge = el('div', {
      class: 'domain-badge',
      style: {
        width: size + 'px',
        height: size + 'px',
        background: palette.bg,
        color: palette.fg,
        borderColor: palette.border
      }
    });
    const fallback = () => { badge.textContent = getDomainInitial(domain); };
    if (url && normalizeHttpUrl(url, false) && typeof chrome !== 'undefined' && chrome.runtime?.getURL) {
      const img = el('img', {
        src: `${chrome.runtime.getURL('_favicon/')}?pageUrl=${encodeURIComponent(url)}&size=32`,
        alt: ''
      });
      img.addEventListener('error', fallback, { once: true });
      badge.appendChild(img);
    } else {
      fallback();
    }
    return badge;
  }

  function sendMessage(msg) {
    return new Promise((resolve) => {
      chrome.runtime.sendMessage(msg, (resp) => {
        if (chrome.runtime.lastError) resolve({ ok: false });
        else resolve(resp || { ok: false });
      });
    });
  }

  function renderHeaderAndSite() {
    const { tab, settings } = state;
    const statusBadge = document.getElementById('status-badge');
    const statusText = document.getElementById('status-text');
    const globalBtn = document.getElementById('toggle-global-btn');
    const siteDomainEl = document.getElementById('site-domain');
    const sitePathEl = document.getElementById('site-path');
    const siteBadgeEl = document.getElementById('site-badge');
    const toggleSiteBtn = document.getElementById('toggle-site-btn');
    const quickForm = document.getElementById('quick-mark-form');
    const notice = document.getElementById('system-notice');

    const url = tab?.url || '';
    const httpValid = Boolean(normalizeHttpUrl(url, false));
    const domain = httpValid ? getDomainKey(url) : '';
    const excluded = httpValid && isUrlExcluded(url, settings.excludedUrls);

    globalBtn.classList.toggle('off', !settings.enabled);
    if (!settings.enabled) {
      statusBadge.className = 'status-pill paused';
      statusText.textContent = 'Paused globally';
    } else if (excluded) {
      statusBadge.className = 'status-pill excluded';
      statusText.textContent = 'Excluded on this site';
    } else if (!httpValid) {
      statusBadge.className = 'status-pill paused';
      statusText.textContent = 'Browser page';
    } else {
      statusBadge.className = 'status-pill';
      statusText.textContent = 'Active';
    }

    if (httpValid) {
      siteDomainEl.textContent = domain;
      sitePathEl.textContent = getPathPreview(url, 38);
      const badge = makeFaviconBadge(domain, url, 30);
      siteBadgeEl.replaceWith(badge);
      badge.id = 'site-badge';
      toggleSiteBtn.hidden = false;
      toggleSiteBtn.textContent = excluded ? 'Enable site' : 'Exclude site';
      toggleSiteBtn.classList.toggle('excluded', excluded);
      quickForm.hidden = false;
      notice.hidden = true;
    } else {
      siteDomainEl.textContent = 'System / New Tab Page';
      sitePathEl.textContent = url || 'No active web URL';
      const fallbackBadge = el('div', {
        id: 'site-badge',
        class: 'domain-badge',
        style: { background: 'var(--surface)', color: 'var(--text-muted)', borderColor: 'var(--border)' },
        text: '✦'
      });
      siteBadgeEl.replaceWith(fallbackBadge);
      toggleSiteBtn.hidden = true;
      quickForm.hidden = true;
      notice.hidden = false;
    }
  }

  function renderRings() {
    const listEl = document.getElementById('rings-list');
    const summaryEl = document.getElementById('ring-summary');
    const keys = sortMarkKeys(Object.keys(state.marks));
    const totalDomains = keys.reduce((sum, k) => sum + state.marks[k].entries.length, 0);
    summaryEl.textContent = keys.length === 0
      ? '0 marks'
      : `${keys.length} ${keys.length === 1 ? 'ring' : 'rings'} · ${totalDomains} domains`;

    listEl.textContent = '';

    if (keys.length === 0) {
      listEl.appendChild(el('div', { class: 'empty-state' }, [
        el('h3', { text: 'No Domain Rings yet' }),
        el('p', { text: 'Press m + a letter on different sites to group their domains under one mark, then press , + that letter to cycle them.' }),
        el('button', {
          type: 'button',
          class: 'ghost-btn',
          onClick: async () => {
            await saveMarks(createExampleRings());
            state.marks = await getMarks();
            renderRings();
            showToast('Loaded 3 example rings (g, w, d)');
          }
        }, 'Load example rings')
      ]));
      return;
    }

    const currentUrl = state.tab?.url || '';
    const canMarkCurrent = Boolean(normalizeHttpUrl(currentUrl, false));

    for (const key of keys) {
      const ring = state.marks[key];
      const active = ring.entries[ring.activeIndex] || ring.entries[0];
      const isExpanded = state.expanded.has(key);

      const card = el('div', { class: 'ring-card' }, [
        el('div', { class: 'ring-row' }, [
          el('button', {
            type: 'button',
            class: 'ring-keycap',
            title: `Jump to '${key}`,
            text: key,
            onClick: () => jumpToEntry(key, ring.activeIndex)
          }),
          el('div', {
            class: 'ring-info',
            onClick: () => {
              if (state.expanded.has(key)) state.expanded.delete(key);
              else state.expanded.add(key);
              renderRings();
            }
          }, [
            el('div', { class: 'ring-domain', text: active.label || active.domain }),
            el('div', { class: 'ring-sub' }, [
              el('span', { class: 'ring-count', text: `${ring.entries.length} ${ring.entries.length === 1 ? 'domain' : 'domains'}` }),
              ring.mirrorPath ? el('span', { text: '· mirror' }) : null
            ])
          ]),
          el('div', { class: 'ring-actions' }, [
            canMarkCurrent ? el('button', {
              type: 'button',
              class: 'mini-btn',
              title: `Add current page to ring "${key}"`,
              text: '+',
              onClick: async () => {
                const res = await upsertMark(key, {
                  url: state.tab.url,
                  title: state.tab.title || '',
                  favicon: state.tab.favIconUrl || '',
                  scrollX: 0,
                  scrollY: 0
                });
                state.marks = res.marks || state.marks;
                state.expanded.add(key);
                renderRings();
                showToast(`${res.action === 'updated' ? 'Updated' : 'Added'} ${res.entry.domain} → ${key}`);
              }
            }) : null,
            el('button', {
              type: 'button',
              class: 'mini-btn cycle',
              title: `Cycle domains (,${key})`,
              text: '↻',
              onClick: () => cycleRingFromPopup(key)
            }),
            el('button', {
              type: 'button',
              class: 'mini-btn',
              title: isExpanded ? 'Collapse' : 'Show domains',
              text: isExpanded ? '▾' : '▸',
              onClick: () => {
                if (state.expanded.has(key)) state.expanded.delete(key);
                else state.expanded.add(key);
                renderRings();
              }
            })
          ])
        ])
      ]);

      if (isExpanded) {
        const entriesBox = el('div', { class: 'ring-entries' });
        ring.entries.forEach((entry, idx) => {
          const isOpen = Boolean(state.openDomains[entry.domain]?.length);
          entriesBox.appendChild(el('div', {
            class: idx === ring.activeIndex ? 'entry-row active' : 'entry-row'
          }, [
            el('button', {
              type: 'button',
              class: 'entry-link',
              onClick: () => jumpToEntry(key, idx)
            }, [
              isOpen ? el('span', { class: 'entry-dot', title: 'Open in tab' }) : null,
              el('span', { class: 'entry-domain', text: entry.domain })
            ]),
            el('button', {
              type: 'button',
              class: 'entry-del',
              title: `Remove ${entry.domain}`,
              text: '×',
              onClick: async () => {
                const res = await updateRing(key, (existing) => removeRingEntry(existing, entry.domain));
                state.marks = res.marks;
                renderRings();
                showToast(`Removed ${entry.domain}`);
              }
            })
          ]));
        });
        card.appendChild(entriesBox);
      }

      listEl.appendChild(card);
    }
  }

  async function jumpToEntry(key, index) {
    const ring = state.marks[key];
    if (!ring || !ring.entries[index]) return;
    const target = ring.entries[index];
    await updateRing(key, (existing) => existing ? { ...existing, activeIndex: index, updatedAt: Date.now() } : null);
    const targetUrl = resolveEntryTargetUrl(target, state.tab?.url || '', false);
    await sendMessage({
      type: MSG.NAVIGATE_MARK,
      url: targetUrl,
      scrollX: target.scrollX,
      scrollY: target.scrollY,
      newTab: false,
      mirrorPath: false
    });
    window.close();
  }

  async function cycleRingFromPopup(key) {
    await sendMessage({ type: MSG.CYCLE_MARK_DOMAIN_TAB, letter: key });
    window.close();
  }

  function wireEvents() {
    document.getElementById('toggle-global-btn').addEventListener('click', async () => {
      state.settings = await patchSettings({ enabled: !state.settings.enabled });
      renderHeaderAndSite();
      showToast(state.settings.enabled ? 'Starhint enabled' : 'Starhint paused');
    });

    document.getElementById('open-help-btn').addEventListener('click', async () => {
      if (state.tab?.id && normalizeHttpUrl(state.tab.url || '', false)) {
        try {
          await chrome.tabs.sendMessage(state.tab.id, { type: MSG.TRIGGER_COMMAND, command: 'help' });
          window.close();
          return;
        } catch {
          // Fall through to options shortcuts page
        }
      }
      await sendMessage({ type: MSG.OPEN_OPTIONS, section: 'keybindings' });
      window.close();
    });

    const openStudio = async () => {
      await sendMessage({ type: MSG.OPEN_OPTIONS, section: 'marks' });
      window.close();
    };
    document.getElementById('open-options-btn').addEventListener('click', openStudio);
    document.getElementById('studio-link').addEventListener('click', openStudio);

    document.getElementById('toggle-site-btn').addEventListener('click', async () => {
      const url = state.tab?.url || '';
      const domain = getDomainKey(url);
      if (!domain) return;
      const excluded = isUrlExcluded(url, state.settings.excludedUrls);
      let nextExcluded;
      if (excluded) {
        nextExcluded = state.settings.excludedUrls.filter((pattern) => !isUrlExcluded(url, [pattern]));
      } else {
        nextExcluded = [...state.settings.excludedUrls, `${domain}/*`];
      }
      state.settings = await patchSettings({ excludedUrls: nextExcluded });
      renderHeaderAndSite();
      showToast(excluded ? `Enabled on ${domain}` : `Excluded ${domain}`);
    });

    document.getElementById('quick-mark-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const input = document.getElementById('quick-mark-key');
      const letter = input.value.trim();
      if (!MARK_LETTER_RE.test(letter)) {
        input.focus();
        showToast('Enter a single letter (a–z or A–Z)');
        return;
      }
      if (!state.tab?.url || !normalizeHttpUrl(state.tab.url, false)) {
        showToast('Cannot mark this page');
        return;
      }
      const res = await upsertMark(letter, {
        url: state.tab.url,
        title: state.tab.title || '',
        favicon: state.tab.favIconUrl || '',
        scrollX: 0,
        scrollY: 0
      });
      if (res.ring) {
        state.marks = res.marks;
        state.expanded.add(letter);
        input.value = '';
        renderRings();
        showToast(`${res.action === 'updated' ? 'Updated' : 'Added'} ${res.entry.domain} → ${letter}`);
      }
    });
  }

  async function init() {
    const [settings, marks, tabResp, domainsResp] = await Promise.all([
      getSettings(),
      getMarks(),
      sendMessage({ type: MSG.GET_ACTIVE_TAB }),
      sendMessage({ type: MSG.GET_OPEN_DOMAINS })
    ]);
    state.settings = settings;
    state.marks = marks;
    state.tab = tabResp?.tab || null;
    state.openDomains = domainsResp?.domains || {};

    applyTheme(settings.theme);
    wireEvents();
    renderHeaderAndSite();
    renderRings();
  }

  init();
})();
