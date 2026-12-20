/**
 * Starhint Observatory Studio Controller (options page).
 * Full CRUD management for Mark Domain Rings, live keybinding remapper with conflict
 * detection, appearance & cycle tuning, exclusion rules, and validated JSON import/export.
 */
(function () {
  'use strict';

  const { COMMAND_CATALOG, MARK_LETTER_RE, MSG, getDomainStyle, getDomainInitial } = Starhint.Constants;
  const {
    normalizeHttpUrl,
    getDomainKey,
    moveRingEntry,
    removeRingEntry,
    isCtrlBracketExit
  } = Starhint.DomainUtils;
  const { DEFAULT_SETTINGS, buildDefaultBindings, createExampleRings } = Starhint.Defaults;
  const {
    getSettings,
    saveSettings,
    patchSettings,
    getMarks,
    saveMarks,
    upsertMark,
    updateRing,
    deleteMarkRing,
    buildExportPayload,
    parseImportPayload,
    sortMarkKeys
  } = Starhint.Storage;

  const state = {
    settings: null,
    marks: {},
    marksFilter: '',
    keysFilter: '',
    capturingCmdId: null,
    captureBuffer: '',
    captureTimer: null,
    editing: null // { originalKey, entryId } or null for add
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
  function showToast(msg) {
    const toast = document.getElementById('toast');
    toast.textContent = msg;
    toast.hidden = false;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toast.hidden = true; }, 2200);
  }

  function applyTheme(theme) {
    let resolved = theme || 'dark';
    if (resolved === 'system') {
      resolved = window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
    }
    document.documentElement.setAttribute('data-theme', resolved);
  }

  function makeFaviconBadge(domain, url) {
    const palette = getDomainStyle(domain);
    const badge = el('div', {
      class: 'domain-badge',
      style: {
        background: palette.bg,
        color: palette.fg,
        borderColor: palette.border
      }
    });
    const fallback = () => { badge.textContent = getDomainInitial(domain); };
    if (url && typeof chrome !== 'undefined' && chrome.runtime?.getURL) {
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

  // ---- Navigation ----

  function switchSection(name) {
    const valid = ['marks', 'keybindings', 'settings', 'exclusions', 'backup'];
    const target = valid.includes(name) ? name : 'marks';
    document.querySelectorAll('.nav-item').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.section === target);
    });
    document.querySelectorAll('.section').forEach((sec) => {
      sec.classList.toggle('active', sec.id === `sec-${target}`);
    });
    stopKeyCapture();
    if (window.location.hash !== `#${target}`) {
      history.replaceState(null, '', `#${target}`);
    }
  }

  // ---- Marks & Domain Rings ----

  function renderMarks() {
    const keys = sortMarkKeys(Object.keys(state.marks));
    let totalDomains = 0;
    let multiCount = 0;
    for (const k of keys) {
      const len = state.marks[k].entries.length;
      totalDomains += len;
      if (len > 1) multiCount += 1;
    }

    document.getElementById('stat-rings').textContent = String(keys.length);
    document.getElementById('stat-domains').textContent = String(totalDomains);
    document.getElementById('stat-multi').textContent = String(multiCount);

    const grid = document.getElementById('rings-grid');
    grid.textContent = '';

    const q = state.marksFilter.trim().toLowerCase();
    const visibleKeys = keys.filter((k) => {
      if (!q) return true;
      if (k.toLowerCase() === q) return true;
      return state.marks[k].entries.some((e) =>
        e.domain.toLowerCase().includes(q) ||
        e.url.toLowerCase().includes(q) ||
        (e.label || '').toLowerCase().includes(q) ||
        (e.title || '').toLowerCase().includes(q)
      );
    });

    if (visibleKeys.length === 0) {
      grid.appendChild(el('div', { class: 'empty-card' }, [
        el('h3', { text: q ? 'No rings match your filter' : 'Start your first Domain Ring' }),
        el('p', {
          text: q
            ? 'Clear the search box to view all mark letters.'
            : 'Press m + a letter on different websites (e.g. github.com, gitlab.com, codeberg.org) to cycle between them with , + that letter.'
        }),
        !q ? el('div', { class: 'btn-row', style: { justifyContent: 'center' } }, [
          el('button', {
            type: 'button',
            class: 'btn primary',
            onClick: () => openEntryModal({ key: 'g' })
          }, '+ Add First Domain'),
          el('button', {
            type: 'button',
            class: 'btn ghost',
            onClick: loadExamples
          }, 'Load Example Rings')
        ]) : null
      ]));
      return;
    }

    for (const key of visibleKeys) {
      const ring = state.marks[key];
      const card = el('div', { class: 'ring-card' }, [
        el('div', { class: 'ring-head' }, [
          el('div', { class: 'ring-head-left' }, [
            el('div', { class: 'ring-letter', text: key }),
            el('div', {}, [
              el('div', { class: 'ring-title', text: `Mark "${key}" Ring` }),
              el('div', {
                class: 'ring-meta',
                text: `${ring.entries.length} ${ring.entries.length === 1 ? 'domain' : 'domains'} · Jump: '${key} · Cycle: ,${key}`
              })
            ])
          ]),
          el('div', { class: 'ring-head-actions' }, [
            el('button', {
              type: 'button',
              class: ring.mirrorPath ? 'sm-btn teal-active' : 'sm-btn',
              title: 'When cycling, preserve the current page path and swap only the domain',
              text: ring.mirrorPath ? 'Mirror Path: ON' : 'Mirror Path: OFF',
              onClick: async () => {
                const res = await updateRing(key, (existing) => existing ? { ...existing, mirrorPath: !existing.mirrorPath } : null);
                state.marks = res.marks;
                renderMarks();
                showToast(`Mirror path ${!ring.mirrorPath ? 'enabled' : 'disabled'} for "${key}"`);
              }
            }),
            el('button', {
              type: 'button',
              class: 'sm-btn amber',
              title: `Cycle open tabs matching mark "${key}" domain`,
              text: '↻ Cycle Tab',
              onClick: async () => {
                await sendMessage({ type: MSG.CYCLE_MARK_DOMAIN_TAB, letter: key });
              }
            }),
            el('button', {
              type: 'button',
              class: 'sm-btn',
              text: '+ Add Domain',
              onClick: () => openEntryModal({ key })
            }),
            el('button', {
              type: 'button',
              class: 'sm-btn danger',
              text: 'Delete Ring',
              onClick: async () => {
                state.marks = await deleteMarkRing(key);
                renderMarks();
                showToast(`Deleted ring "${key}"`);
              }
            })
          ])
        ])
      ]);

      const entriesList = el('div', { class: 'entries-list' });
      ring.entries.forEach((entry, idx) => {
        const isActive = idx === ring.activeIndex;
        entriesList.appendChild(el('div', { class: isActive ? 'entry-row active' : 'entry-row' }, [
          makeFaviconBadge(entry.domain, entry.url),
          el('div', { class: 'entry-main' }, [
            el('div', { class: 'entry-top' }, [
              el('span', { class: 'entry-domain', text: entry.label ? `${entry.label} (${entry.domain})` : entry.domain }),
              isActive ? el('span', { class: 'entry-badge-active', text: 'Active' }) : null,
              entry.scrollY > 0 ? el('span', { class: 'ring-meta', text: `y: ${entry.scrollY}px` }) : null
            ]),
            el('div', { class: 'entry-url', text: entry.url })
          ]),
          el('div', { class: 'entry-controls' }, [
            el('button', {
              type: 'button',
              class: isActive ? 'icon-ctrl star active' : 'icon-ctrl star',
              title: 'Set as active default for jump (\')',
              text: isActive ? '★' : '☆',
              onClick: async () => {
                const res = await updateRing(key, (existing) => existing ? { ...existing, activeIndex: idx } : null);
                state.marks = res.marks;
                renderMarks();
              }
            }),
            el('button', {
              type: 'button',
              class: 'icon-ctrl',
              title: 'Move up',
              text: '↑',
              disabled: idx === 0,
              onClick: async () => {
                const res = await updateRing(key, (existing) => moveRingEntry(existing, idx, idx - 1));
                state.marks = res.marks;
                renderMarks();
              }
            }),
            el('button', {
              type: 'button',
              class: 'icon-ctrl',
              title: 'Move down',
              text: '↓',
              disabled: idx === ring.entries.length - 1,
              onClick: async () => {
                const res = await updateRing(key, (existing) => moveRingEntry(existing, idx, idx + 1));
                state.marks = res.marks;
                renderMarks();
              }
            }),
            el('button', {
              type: 'button',
              class: 'icon-ctrl',
              title: 'Open in new tab',
              text: '↗',
              onClick: () => sendMessage({ type: MSG.OPEN_URL, url: entry.url, newTab: true, active: true })
            }),
            el('button', {
              type: 'button',
              class: 'icon-ctrl',
              title: 'Edit domain',
              text: '✎',
              onClick: () => openEntryModal({ key, entry })
            }),
            el('button', {
              type: 'button',
              class: 'icon-ctrl del',
              title: 'Remove domain from ring',
              text: '×',
              onClick: async () => {
                const res = await updateRing(key, (existing) => removeRingEntry(existing, entry.id));
                state.marks = res.marks;
                renderMarks();
                showToast(`Removed ${entry.domain}`);
              }
            })
          ])
        ]));
      });
      card.appendChild(entriesList);
      grid.appendChild(card);
    }
  }

  async function loadExamples() {
    const merged = { ...createExampleRings(), ...state.marks };
    state.marks = await saveMarks(merged);
    renderMarks();
    showToast('Loaded example rings (g, w, d)');
  }

  // ---- Add/Edit Entry Modal ----

  function openEntryModal({ key = '', entry = null } = {}) {
    const modal = document.getElementById('entry-modal');
    const titleEl = document.getElementById('modal-title');
    const keyInput = document.getElementById('entry-key-input');
    const urlInput = document.getElementById('entry-url-input');
    const labelInput = document.getElementById('entry-label-input');
    const titleInput = document.getElementById('entry-title-input');
    const errEl = document.getElementById('entry-error');
    const previewEl = document.getElementById('entry-domain-preview');

    state.editing = entry ? { originalKey: key, entryId: entry.id, scrollX: entry.scrollX, scrollY: entry.scrollY, favicon: entry.favicon } : null;
    titleEl.textContent = entry ? `Edit ${entry.domain}` : (key ? `Add Domain to "${key}"` : 'New Mark / Domain');
    keyInput.value = key || '';
    urlInput.value = entry ? entry.url : '';
    labelInput.value = entry ? entry.label || '' : '';
    titleInput.value = entry ? entry.title || '' : '';
    errEl.hidden = true;
    previewEl.textContent = entry ? `Domain key: ${entry.domain}` : '';

    modal.hidden = false;
    requestAnimationFrame(() => (key ? urlInput : keyInput).focus());
  }

  function closeEntryModal() {
    document.getElementById('entry-modal').hidden = true;
    state.editing = null;
  }

  // ---- Keybindings ----

  function stopKeyCapture() {
    if (state.captureTimer) {
      clearTimeout(state.captureTimer);
      state.captureTimer = null;
    }
    state.capturingCmdId = null;
    state.captureBuffer = '';
    const banner = document.getElementById('key-capture-banner');
    if (banner) banner.hidden = true;
  }

  function renderKeybindings() {
    const container = document.getElementById('keybindings-container');
    container.textContent = '';

    const q = state.keysFilter.trim().toLowerCase();
    const groups = new Map();

    for (const cmd of COMMAND_CATALOG) {
      const bound = state.settings.keybindings?.[cmd.id] ?? cmd.defaultKey;
      if (q && !cmd.label.toLowerCase().includes(q) && !cmd.category.toLowerCase().includes(q) && !bound.toLowerCase().includes(q)) {
        continue;
      }
      if (!groups.has(cmd.category)) groups.set(cmd.category, []);
      groups.get(cmd.category).push({ ...cmd, bound });
    }

    for (const [category, cmds] of groups.entries()) {
      const card = el('div', { class: 'kb-card' }, [
        el('h3', { text: category }),
        ...cmds.map((cmd) => {
          const isCap = state.capturingCmdId === cmd.id;
          return el('div', { class: 'kb-row' }, [
            el('span', { class: 'kb-label', text: cmd.label }),
            el('button', {
              type: 'button',
              class: isCap ? 'kb-btn capturing' : (!cmd.bound ? 'kb-btn empty' : 'kb-btn'),
              text: isCap ? (state.captureBuffer || 'Press key…') : (cmd.bound || 'Unbound'),
              onClick: () => {
                if (state.capturingCmdId === cmd.id) {
                  stopKeyCapture();
                  renderKeybindings();
                  return;
                }
                stopKeyCapture();
                state.capturingCmdId = cmd.id;
                state.captureBuffer = '';
                const banner = document.getElementById('key-capture-banner');
                banner.hidden = false;
                banner.textContent = `Listening for "${cmd.label}" — type 1 or 2 keys, Enter to save, Backspace to unbind, Esc to cancel.`;
                renderKeybindings();
              }
            })
          ]);
        })
      ]);
      container.appendChild(card);
    }
  }

  async function commitKeyCapture(cmdId, seq) {
    const nextBindings = { ...state.settings.keybindings, [cmdId]: seq };
    // Warn if conflicting with another command
    if (seq) {
      const conflict = COMMAND_CATALOG.find((c) => c.id !== cmdId && (state.settings.keybindings?.[c.id] ?? c.defaultKey) === seq);
      if (conflict) {
        showToast(`Warning: "${seq}" is also bound to "${conflict.label}"`);
      } else {
        showToast(`Bound "${seq}"`);
      }
    } else {
      showToast('Command unbound');
    }
    state.settings = await patchSettings({ keybindings: nextBindings });
    stopKeyCapture();
    renderKeybindings();
  }

  // ---- Behavior & Appearance ----

  function renderSettings() {
    const s = state.settings;
    document.querySelectorAll('#theme-segmented button').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.theme === s.theme);
    });
    document.querySelectorAll('#hint-size-segmented button').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.size === s.hintSize);
    });
    document.getElementById('hint-chars-input').value = s.hintCharacters;
    document.getElementById('switch-open-tab').checked = s.switchToOpenTab;
    document.getElementById('strict-local-toggle').checked = s.strictLocalLowercase;
    document.getElementById('jk-exit-toggle').checked = s.jkExitInsert;
    document.getElementById('jk-timeout-slider').value = String(s.jkExitTimeoutMs);
    document.getElementById('jk-timeout-value').textContent = `${s.jkExitTimeoutMs} ms`;
    document.getElementById('jk-timeout-field').style.opacity = s.jkExitInsert ? '1' : '0.45';
    document.getElementById('jk-timeout-slider').disabled = !s.jkExitInsert;
    document.getElementById('scroll-step-slider').value = String(s.scrollStep);
    document.getElementById('scroll-step-value').textContent = `${s.scrollStep} px`;
    document.getElementById('smooth-scroll-toggle').checked = s.smoothScroll;
    document.getElementById('search-engine-input').value = s.searchEngine;
  }

  // ---- Exclusions ----

  function renderExclusions() {
    const list = document.getElementById('exclusions-list');
    list.textContent = '';
    const patterns = state.settings.excludedUrls || [];
    if (patterns.length === 0) {
      list.appendChild(el('div', { class: 'ring-meta', text: 'No excluded sites. Starhint runs everywhere.' }));
      return;
    }
    patterns.forEach((pattern, idx) => {
      list.appendChild(el('div', { class: 'excl-row' }, [
        el('span', { text: pattern }),
        el('button', {
          type: 'button',
          class: 'sm-btn danger',
          text: 'Remove',
          onClick: async () => {
            const next = patterns.filter((_, i) => i !== idx);
            state.settings = await patchSettings({ excludedUrls: next });
            renderExclusions();
            showToast('Removed exclusion rule');
          }
        })
      ]));
    });
  }

  // ---- Export / Import ----

  function triggerDownload(filename, jsonString) {
    const blob = new Blob([jsonString], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  async function applyImport(rawText) {
    const status = document.getElementById('import-status');
    const result = parseImportPayload(rawText);
    if (!result.ok) {
      status.textContent = result.error;
      status.className = 'status-inline err';
      return;
    }
    state.marks = await saveMarks(result.marks);
    if (result.settings) {
      state.settings = await saveSettings(result.settings);
      applyTheme(state.settings.theme);
      renderSettings();
      renderKeybindings();
      renderExclusions();
    }
    renderMarks();
    status.textContent = `Imported ${result.ringCount} rings (${result.entryCount} domains)!`;
    status.className = 'status-inline';
    showToast('Backup restored');
  }

  // ---- Wire Events ----

  function wireEvents() {
    document.querySelectorAll('.nav-item').forEach((btn) => {
      btn.addEventListener('click', () => switchSection(btn.dataset.section));
    });

    document.getElementById('marks-search').addEventListener('input', (e) => {
      state.marksFilter = e.target.value;
      renderMarks();
    });
    document.getElementById('load-examples-btn').addEventListener('click', loadExamples);
    document.getElementById('new-entry-btn').addEventListener('click', () => openEntryModal({}));

    // Modal wiring
    document.getElementById('modal-close-btn').addEventListener('click', closeEntryModal);
    document.getElementById('modal-cancel-btn').addEventListener('click', closeEntryModal);
    document.getElementById('entry-modal').addEventListener('click', (e) => {
      if (e.target.id === 'entry-modal') closeEntryModal();
    });
    document.getElementById('entry-url-input').addEventListener('input', (e) => {
      const domain = getDomainKey(e.target.value);
      document.getElementById('entry-domain-preview').textContent = domain ? `Domain key: ${domain}` : '';
    });
    document.getElementById('entry-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const key = document.getElementById('entry-key-input').value.trim();
      const rawUrl = document.getElementById('entry-url-input').value.trim();
      const label = document.getElementById('entry-label-input').value.trim();
      const title = document.getElementById('entry-title-input').value.trim();
      const errEl = document.getElementById('entry-error');

      if (!MARK_LETTER_RE.test(key)) {
        errEl.textContent = 'Mark letter must be a single letter (a–z or A–Z).';
        errEl.hidden = false;
        return;
      }
      const normalizedUrl = normalizeHttpUrl(rawUrl, true);
      if (!normalizedUrl) {
        errEl.textContent = 'Enter a valid http/https URL or domain (e.g. gitlab.com/explore).';
        errEl.hidden = false;
        return;
      }

      if (state.editing) {
        const { originalKey, entryId, scrollX, scrollY, favicon } = state.editing;
        const newDomain = getDomainKey(normalizedUrl);
        if (originalKey === key) {
          // Preserve slot order & activeIndex when editing within the same ring
          const res = await updateRing(key, (existing) => {
            if (!existing) return null;
            const entries = existing.entries.map((item) => ({ ...item }));
            const idx = entries.findIndex((item) => item.id === entryId);
            if (idx < 0) return existing;
            const dupIdx = entries.findIndex((item, i) => i !== idx && item.domain === newDomain);
            entries[idx] = {
              id: entryId,
              domain: newDomain,
              url: normalizedUrl,
              label,
              title,
              scrollX: scrollX || 0,
              scrollY: scrollY || 0,
              favicon: favicon || '',
              updatedAt: Date.now()
            };
            let activeIndex = existing.activeIndex;
            if (dupIdx >= 0) {
              entries.splice(dupIdx, 1);
              if (activeIndex >= entries.length) activeIndex = entries.length - 1;
            }
            return { ...existing, entries, activeIndex, updatedAt: Date.now() };
          });
          state.marks = res.marks;
          showToast(`Updated ${newDomain} in "${key}"`);
        } else {
          const rm = await updateRing(originalKey, (existing) => removeRingEntry(existing, entryId));
          state.marks = rm.marks;
          const res = await upsertMark(key, {
            id: entryId,
            url: normalizedUrl,
            label,
            title,
            scrollX: scrollX || 0,
            scrollY: scrollY || 0,
            favicon: favicon || ''
          });
          state.marks = res.marks || state.marks;
          showToast(`Moved ${newDomain} to "${key}"`);
        }
      } else {
        const res = await upsertMark(key, { url: normalizedUrl, label, title, scrollX: 0, scrollY: 0 });
        state.marks = res.marks || state.marks;
        showToast(`${res.action === 'updated' ? 'Updated' : 'Added'} ${res.entry.domain} → "${key}"`);
      }
      closeEntryModal();
      renderMarks();
    });

    // Keybindings
    document.getElementById('keys-search').addEventListener('input', (e) => {
      state.keysFilter = e.target.value;
      renderKeybindings();
    });
    document.getElementById('reset-keys-btn').addEventListener('click', async () => {
      state.settings = await patchSettings({ keybindings: buildDefaultBindings() });
      stopKeyCapture();
      renderKeybindings();
      showToast('Restored default keybindings');
    });

    document.addEventListener('keydown', (e) => {
      const isEsc = e.key === 'Escape' || isCtrlBracketExit(e);
      if (isEsc && !state.capturingCmdId) {
        const modal = document.getElementById('entry-modal');
        if (modal && !modal.hidden) {
          e.preventDefault();
          closeEntryModal();
        }
        return;
      }
      if (!state.capturingCmdId) return;
      if (e.key === 'Shift' || e.key === 'Control' || e.key === 'Alt' || e.key === 'Meta') return;
      e.preventDefault();
      e.stopPropagation();
      if (isEsc) {
        stopKeyCapture();
        renderKeybindings();
        return;
      }
      if (e.key === 'Backspace') {
        commitKeyCapture(state.capturingCmdId, '');
        return;
      }
      if (e.key === 'Enter' && state.captureBuffer) {
        commitKeyCapture(state.capturingCmdId, state.captureBuffer);
        return;
      }
      if (e.key.length === 1) {
        state.captureBuffer = (state.captureBuffer + e.key).slice(0, 2);
        renderKeybindings();
        if (state.captureTimer) clearTimeout(state.captureTimer);
        if (state.captureBuffer.length >= 2) {
          commitKeyCapture(state.capturingCmdId, state.captureBuffer);
        } else {
          state.captureTimer = setTimeout(() => {
            if (state.capturingCmdId && state.captureBuffer) {
              commitKeyCapture(state.capturingCmdId, state.captureBuffer);
            }
          }, 650);
        }
      }
    }, true);

    // Settings
    document.querySelectorAll('#theme-segmented button').forEach((btn) => {
      btn.addEventListener('click', async () => {
        state.settings = await patchSettings({ theme: btn.dataset.theme });
        applyTheme(state.settings.theme);
        renderSettings();
      });
    });
    document.querySelectorAll('#hint-size-segmented button').forEach((btn) => {
      btn.addEventListener('click', async () => {
        state.settings = await patchSettings({ hintSize: btn.dataset.size });
        renderSettings();
      });
    });
    document.getElementById('hint-chars-input').addEventListener('change', async (e) => {
      const val = e.target.value.trim().toLowerCase();
      state.settings = await patchSettings({ hintCharacters: val.length >= 2 ? val : DEFAULT_SETTINGS.hintCharacters });
      renderSettings();
      showToast('Updated hint characters');
    });
    document.getElementById('switch-open-tab').addEventListener('change', async (e) => {
      state.settings = await patchSettings({ switchToOpenTab: e.target.checked });
    });
    document.getElementById('strict-local-toggle').addEventListener('change', async (e) => {
      state.settings = await patchSettings({ strictLocalLowercase: e.target.checked });
    });
    document.getElementById('jk-exit-toggle').addEventListener('change', async (e) => {
      state.settings = await patchSettings({ jkExitInsert: e.target.checked });
      renderSettings();
      showToast(e.target.checked ? 'jk insert exit enabled' : 'jk insert exit disabled');
    });
    document.getElementById('jk-timeout-slider').addEventListener('input', (e) => {
      document.getElementById('jk-timeout-value').textContent = `${e.target.value} ms`;
    });
    document.getElementById('jk-timeout-slider').addEventListener('change', async (e) => {
      state.settings = await patchSettings({ jkExitTimeoutMs: Number(e.target.value) });
    });
    document.getElementById('scroll-step-slider').addEventListener('input', (e) => {
      document.getElementById('scroll-step-value').textContent = `${e.target.value} px`;
    });
    document.getElementById('scroll-step-slider').addEventListener('change', async (e) => {
      state.settings = await patchSettings({ scrollStep: Number(e.target.value) });
    });
    document.getElementById('smooth-scroll-toggle').addEventListener('change', async (e) => {
      state.settings = await patchSettings({ smoothScroll: e.target.checked });
    });
    document.getElementById('search-engine-input').addEventListener('change', async (e) => {
      state.settings = await patchSettings({ searchEngine: e.target.value.trim() || DEFAULT_SETTINGS.searchEngine });
      renderSettings();
      showToast('Search engine saved');
    });
    document.querySelectorAll('.chip-btn[data-engine]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        state.settings = await patchSettings({ searchEngine: btn.dataset.engine });
        renderSettings();
        showToast(`Search engine set to ${btn.textContent}`);
      });
    });

    // Exclusions
    document.getElementById('exclude-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const input = document.getElementById('exclude-input');
      const val = input.value.trim();
      if (!val) return;
      const existing = state.settings.excludedUrls || [];
      if (!existing.includes(val)) {
        state.settings = await patchSettings({ excludedUrls: [...existing, val] });
      }
      input.value = '';
      renderExclusions();
      showToast(`Added exclusion: ${val}`);
    });

    // Backup
    document.getElementById('export-full-btn').addEventListener('click', () => {
      const payload = buildExportPayload(state.marks, state.settings, true);
      triggerDownload('starhint-backup.json', JSON.stringify(payload, null, 2));
      showToast('Exported full backup');
    });
    document.getElementById('export-marks-btn').addEventListener('click', () => {
      const payload = buildExportPayload(state.marks, state.settings, false);
      triggerDownload('starhint-marks.json', JSON.stringify(payload, null, 2));
      showToast('Exported marks backup');
    });
    document.getElementById('import-file-input').addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const text = await file.text();
      await applyImport(text);
      e.target.value = '';
    });
    document.getElementById('import-paste-btn').addEventListener('click', async () => {
      const text = document.getElementById('import-textarea').value.trim();
      if (!text) return;
      await applyImport(text);
    });

    // Live cross-tab sync
    if (typeof chrome !== 'undefined' && chrome.storage?.onChanged) {
      chrome.storage.onChanged.addListener(async (changes, area) => {
        if (area !== 'local') return;
        if (changes[Starhint.Constants.STORAGE_KEYS.MARKS]) {
          state.marks = await getMarks();
          renderMarks();
        }
        if (changes[Starhint.Constants.STORAGE_KEYS.SETTINGS]) {
          state.settings = await getSettings();
          applyTheme(state.settings.theme);
          renderSettings();
          renderExclusions();
          renderMarks();
        }
      });
    }
  }

  async function init() {
    const [settings, marks] = await Promise.all([getSettings(), getMarks()]);
    state.settings = settings;
    state.marks = marks;

    applyTheme(settings.theme);
    wireEvents();
    renderMarks();
    renderKeybindings();
    renderSettings();
    renderExclusions();

    const hash = window.location.hash.replace(/^#/, '');
    if (hash) switchSection(hash);
  }

  init();
})();
