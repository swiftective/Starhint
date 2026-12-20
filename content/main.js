/**
 * Starhint Content Script Orchestrator.
 * Connects keybindings, Vimium navigation, link hints, in-page find, Vomnibar,
 * Marks & Multi-Domain Ring Cycling (m / ' / , / gm), and cross-navigation scroll restore.
 */
(function (root) {
  'use strict';

  // Guard against double injection
  if (root.__STARHINT_LOADED__) return;
  root.__STARHINT_LOADED__ = true;

  const { STORAGE_KEYS, MSG, COMMAND_CATALOG, MARK_LETTER_RE } = root.Starhint.Constants;
  const {
    normalizeHttpUrl,
    getDomainKey,
    stripHash,
    getParentUrl,
    resolveEntryTargetUrl,
    resolveVomnibarInput,
    isUrlExcluded,
    isFastJkChord,
    isCtrlBracketExit,
    isAltAExit
  } = root.Starhint.DomainUtils;
  const { DEFAULT_SETTINGS, mergeSettings } = root.Starhint.Defaults;
  const {
    getSettings,
    getMarks,
    upsertMark,
    getLocalMarks,
    setLocalMark,
    getLastJump,
    setLastJump,
    normalizeMarksMap
  } = root.Starhint.Storage;
  const StarhintUI = root.Starhint.StarhintUI;
  const HintController = root.Starhint.HintController;
  const FindController = root.Starhint.FindController;

  const ui = new StarhintUI();
  const hints = new HintController(ui);
  const finder = new FindController(ui);

  const TEMPORARY_INSERT_MS = 500;
  const KEY_HUD_DELAY_MS = 500;

  const state = {
    settings: mergeSettings(DEFAULT_SETTINGS),
    marks: {},
    mode: 'normal', // 'normal' | 'insert' | 'pendingMark' | 'pendingMarkLink' | 'pendingJump' | 'pendingCycle' | 'cycling'
    keyBuffer: '',
    chordTimer: null,
    pendingTimer: null,
    insertTimer: null,
    hudDelayTimer: null,
    pendingLinkInfo: null,
    lastFocusedInputIdx: -1,
    lastScrollTarget: null,
    pendingJk: null
  };

  function sendMessage(payload) {
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage(payload, (response) => {
          if (chrome.runtime.lastError) {
            resolve({ ok: false, error: chrome.runtime.lastError.message });
          } else {
            resolve(response || { ok: false });
          }
        });
      } catch (err) {
        resolve({ ok: false, error: String(err?.message || err) });
      }
    });
  }

  function isActiveOnPage() {
    if (!state.settings.enabled) return false;
    return !isUrlExcluded(window.location.href, state.settings.excludedUrls);
  }

  function clearTimers() {
    if (state.chordTimer) {
      clearTimeout(state.chordTimer);
      state.chordTimer = null;
    }
    if (state.pendingTimer) {
      clearTimeout(state.pendingTimer);
      state.pendingTimer = null;
    }
    if (state.insertTimer) {
      clearTimeout(state.insertTimer);
      state.insertTimer = null;
    }
    if (state.hudDelayTimer) {
      clearTimeout(state.hudDelayTimer);
      state.hudDelayTimer = null;
    }
  }

  function resetToNormal(keepHud = false) {
    clearTimers();
    state.mode = 'normal';
    state.keyBuffer = '';
    state.pendingLinkInfo = null;
    state.pendingJk = null;
    if (!keepHud) ui.hideHud();
  }

  function showDelayedHud(opts, delayMs = KEY_HUD_DELAY_MS) {
    if (state.hudDelayTimer) {
      clearTimeout(state.hudDelayTimer);
      state.hudDelayTimer = null;
    }
    state.hudDelayTimer = window.setTimeout(() => {
      state.hudDelayTimer = null;
      ui.showHud(opts);
    }, delayMs);
  }

  function getComposedTarget(event) {
    const path = typeof event.composedPath === 'function' ? event.composedPath() : [event.target];
    return path[0] instanceof Element ? path[0] : (event.target instanceof Element ? event.target : null);
  }

  function isPasswordInput(node) {
    return Boolean(node && node.tagName === 'INPUT' && (node.getAttribute('type') || '').toLowerCase() === 'password');
  }

  function removePrecedingJ(target) {
    if (!target || isPasswordInput(target)) return;
    if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA') {
      const start = target.selectionStart;
      const end = target.selectionEnd;
      if (typeof start === 'number' && start > 0 && start === end && target.value[start - 1] === 'j') {
        target.setRangeText('', start - 1, start, 'end');
        target.dispatchEvent(new Event('input', { bubbles: true }));
      }
      return;
    }
    if (target.isContentEditable) {
      const sel = window.getSelection();
      if (!sel || sel.rangeCount === 0 || !sel.isCollapsed) return;
      const range = sel.getRangeAt(0);
      const node = range.startContainer;
      const offset = range.startOffset;
      if (node.nodeType === Node.TEXT_NODE && offset > 0 && node.nodeValue[offset - 1] === 'j') {
        const delRange = document.createRange();
        delRange.setStart(node, offset - 1);
        delRange.setEnd(node, offset);
        sel.removeAllRanges();
        sel.addRange(delRange);
        let removed = false;
        try {
          removed = document.execCommand('delete', false, null);
        } catch {
          removed = false;
        }
        if (!removed) {
          delRange.deleteContents();
          target.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'deleteContentBackward' }));
        }
      }
    }
  }

  function handleJkInsertExit(e, editable, target) {
    if (!state.settings.jkExitInsert || e.ctrlKey || e.metaKey || e.altKey || isPasswordInput(target)) {
      state.pendingJk = null;
      return false;
    }
    const now = Date.now();
    const sameTarget = Boolean(state.pendingJk && state.pendingJk.target === target);
    if (isFastJkChord(state.pendingJk, e.key, now, state.settings.jkExitTimeoutMs, state.settings.jkExitInsert, sameTarget)) {
      e.preventDefault();
      e.stopPropagation();
      const wasEditable = state.pendingJk.editable;
      state.pendingJk = null;
      if (wasEditable && target) {
        removePrecedingJ(target);
        const focusOwner = document.activeElement instanceof HTMLElement ? document.activeElement : target;
        if (typeof focusOwner.blur === 'function') focusOwner.blur();
      }
      resetToNormal();
      return true;
    }
    if (e.key === 'j' && !e.repeat) {
      state.pendingJk = { time: now, target, editable };
    } else {
      state.pendingJk = null;
    }
    return false;
  }

  function isEditableTarget(event) {
    const path = typeof event.composedPath === 'function' ? event.composedPath() : [event.target];
    for (const node of path) {
      if (!node || !(node instanceof Element)) continue;
      if (node.id === 'starhint-root') return false;
      const tag = node.tagName;
      if (tag === 'INPUT') {
        const type = (node.getAttribute('type') || 'text').toLowerCase();
        if (!['button', 'checkbox', 'color', 'file', 'image', 'radio', 'range', 'reset', 'submit'].includes(type)) {
          return true;
        }
      }
      if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
      if (node.isContentEditable) return true;
      const role = node.getAttribute?.('role');
      if (role === 'textbox' || role === 'searchbox' || role === 'combobox') return true;
      if (node.classList?.contains('monaco-editor') || node.classList?.contains('cm-editor') || node.classList?.contains('ace_editor')) {
        return true;
      }
    }
    return false;
  }

  // Smooth inner-container scroll finder
  function findScrollable(dx, dy) {
    const canScroll = (node) => {
      if (!node || !(node instanceof Element)) return false;
      const style = window.getComputedStyle(node);
      if (dy !== 0) {
        const overflowY = style.overflowY;
        const okOverflow = overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'overlay';
        if (okOverflow && node.scrollHeight > node.clientHeight + 2) {
          if (dy > 0 && node.scrollTop + node.clientHeight < node.scrollHeight - 2) return true;
          if (dy < 0 && node.scrollTop > 2) return true;
        }
      }
      if (dx !== 0) {
        const overflowX = style.overflowX;
        const okOverflow = overflowX === 'auto' || overflowX === 'scroll' || overflowX === 'overlay';
        if (okOverflow && node.scrollWidth > node.clientWidth + 2) {
          if (dx > 0 && node.scrollLeft + node.clientWidth < node.scrollWidth - 2) return true;
          if (dx < 0 && node.scrollLeft > 2) return true;
        }
      }
      return false;
    };

    let candidate = state.lastScrollTarget || document.activeElement;
    while (candidate && candidate !== document.body && candidate !== document.documentElement) {
      if (canScroll(candidate)) return candidate;
      candidate = candidate.parentElement;
    }
    return document.scrollingElement || document.documentElement;
  }

  function scrollByAmount(dx, dy) {
    const target = findScrollable(dx, dy);
    const behavior = state.settings.smoothScroll ? 'smooth' : 'auto';
    if (target === document.scrollingElement || target === document.documentElement || target === document.body) {
      window.scrollBy({ left: dx, top: dy, behavior });
    } else {
      target.scrollBy({ left: dx, top: dy, behavior });
    }
  }

  function scrollToEdge(top = true) {
    const target = findScrollable(0, top ? -1 : 1);
    const behavior = state.settings.smoothScroll ? 'smooth' : 'auto';
    if (target === document.scrollingElement || target === document.documentElement || target === document.body) {
      window.scrollTo({ left: 0, top: top ? 0 : document.documentElement.scrollHeight, behavior });
    } else {
      target.scrollTo({ left: 0, top: top ? 0 : target.scrollHeight, behavior });
    }
  }

  function restoreScrollPosition(scrollX, scrollY) {
    const x = Math.max(0, Number(scrollX) || 0);
    const y = Math.max(0, Number(scrollY) || 0);
    const apply = () => window.scrollTo({ left: x, top: y, behavior: state.settings.smoothScroll ? 'smooth' : 'auto' });
    apply();
    // Re-apply after dynamic layout finishes settling
    if (y > 200) {
      setTimeout(() => {
        if (Math.abs(window.scrollY - y) > 120) apply();
      }, 350);
    }
  }

  function focusNextInput() {
    const inputs = Array.from(document.querySelectorAll(
      'input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([type="submit"]):not([type="button"]):not([disabled]), textarea:not([disabled]), [contenteditable="true"]'
    )).filter((node) => {
      if (node.closest('#starhint-root')) return false;
      const rect = node.getBoundingClientRect();
      return rect.width > 12 && rect.height > 12 && window.getComputedStyle(node).visibility !== 'hidden';
    });
    if (inputs.length === 0) {
      ui.showHud({ keycap: 'gi', text: 'No visible text input found', variant: 'warn', durationMs: 1400 });
      return;
    }
    state.lastFocusedInputIdx = (state.lastFocusedInputIdx + 1) % inputs.length;
    const el = inputs[state.lastFocusedInputIdx];
    el.focus();
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    if (inputs.length > 1) {
      ui.showHud({ keycap: 'gi', text: `Focused input ${state.lastFocusedInputIdx + 1}/${inputs.length}`, durationMs: 1100 });
    }
  }

  async function copyToClipboard(text, label = 'Copied URL') {
    let copied = false;
    try {
      await navigator.clipboard.writeText(text);
      copied = true;
    } catch {
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        copied = document.execCommand('copy');
        ta.remove();
      } catch {
        copied = false;
      }
    }
    ui.showHud({
      keycap: 'yy',
      text: copied ? label : 'Clipboard blocked by page',
      sub: copied ? (text.length > 42 ? text.slice(0, 41) + '…' : text) : '',
      variant: copied ? 'ok' : 'warn',
      durationMs: 1800
    });
  }

  // ---- Marks & Multi-Domain Ring Actions ----

  async function getCurrentPageEntry(overrides = null) {
    if (overrides) {
      return {
        url: overrides.url,
        title: overrides.title || '',
        scrollX: 0,
        scrollY: 0,
        favicon: ''
      };
    }
    const ctx = await sendMessage({ type: MSG.GET_TAB_CONTEXT });
    return {
      url: window.location.href,
      title: document.title || '',
      scrollX: Math.round(window.scrollX || 0),
      scrollY: Math.round(window.scrollY || 0),
      favicon: ctx?.favIconUrl || ''
    };
  }

  async function saveMarkForLetter(letter, linkOverride = null) {
    const entry = await getCurrentPageEntry(linkOverride);
    const validUrl = normalizeHttpUrl(entry.url, false);
    if (!validUrl) {
      ui.showHud({ keycap: 'm', text: 'Cannot mark non-HTTP page', variant: 'warn', durationMs: 1800 });
      return;
    }
    entry.url = validUrl;

    const result = await upsertMark(letter, entry);
    if (!result.ring) {
      ui.showHud({ keycap: 'm', text: 'Could not save mark', variant: 'warn', durationMs: 1600 });
      return;
    }
    if (state.settings.strictLocalLowercase && !linkOverride && /^[a-z]$/.test(letter)) {
      await setLocalMark(validUrl, letter, entry.scrollX, entry.scrollY);
    }

    state.marks = result.marks;
    const count = result.ring.entries.length;
    const verb = result.action === 'updated'
      ? 'Updated'
      : result.action === 'added'
        ? 'Added'
        : 'Marked';

    ui.showHud({
      keycap: letter,
      text: `${verb} ${result.entry.domain}`,
      sub: count > 1 ? `${count} domains · ,${letter} cycles` : `Use '${letter} to jump`,
      variant: 'ok',
      durationMs: 2400
    });
  }

  async function jumpBackToLastPosition() {
    const last = await getLastJump();
    if (!last || !last.url) {
      ui.showHud({ keycap: '\'\'', text: 'No previous jump position yet', variant: 'warn', durationMs: 1600 });
      return;
    }
    const prevHere = {
      url: window.location.href,
      title: document.title || '',
      scrollX: window.scrollX || 0,
      scrollY: window.scrollY || 0
    };
    await setLastJump(prevHere);

    if (stripHash(last.url) === stripHash(window.location.href)) {
      restoreScrollPosition(last.scrollX, last.scrollY);
      ui.showHud({ keycap: '\'\'', text: 'Jumped back', variant: 'teal', durationMs: 1200 });
      return;
    }
    await sendMessage({
      type: MSG.NAVIGATE_MARK,
      url: last.url,
      scrollX: last.scrollX,
      scrollY: last.scrollY,
      newTab: false,
      mirrorPath: false
    });
  }

  async function jumpToMark(letter, newTab = false) {
    // 1. Strict Vimium local mark check (optional toggle in Settings)
    if (!newTab && state.settings.strictLocalLowercase && /^[a-z]$/.test(letter)) {
      const locals = await getLocalMarks();
      const pageKey = stripHash(window.location.href);
      const local = locals[pageKey]?.[letter];
      if (local) {
        await setLastJump({
          url: window.location.href,
          title: document.title || '',
          scrollX: window.scrollX || 0,
          scrollY: window.scrollY || 0
        });
        restoreScrollPosition(local.scrollX, local.scrollY);
        ui.showHud({ keycap: `'${letter}`, text: 'Jumped to local mark', variant: 'teal', durationMs: 1200 });
        return;
      }
    }

    const marks = await getMarks();
    state.marks = marks;
    const ring = marks[letter];
    if (!ring || !ring.entries.length) {
      ui.showHud({
        keycap: `'${letter}`,
        text: `No mark "${letter}"`,
        sub: `Press m${letter} here to create`,
        variant: 'warn',
        durationMs: 2100
      });
      return;
    }

    await setLastJump({
      url: window.location.href,
      title: document.title || '',
      scrollX: window.scrollX || 0,
      scrollY: window.scrollY || 0
    });

    const currentDomain = getDomainKey(window.location.href);
    const samePageEntry = !newTab && ring.entries.find((e) => stripHash(e.url) === stripHash(window.location.href));
    if (samePageEntry && samePageEntry.domain === currentDomain) {
      restoreScrollPosition(samePageEntry.scrollX, samePageEntry.scrollY);
      ui.showHud({
        keycap: `'${letter}`,
        text: `Restored ${samePageEntry.domain}`,
        variant: 'teal',
        durationMs: 1400
      });
      return;
    }

    const target = ring.entries[ring.activeIndex] || ring.entries[0];
    const targetUrl = resolveEntryTargetUrl(target, window.location.href, false);
    const res = await sendMessage({
      type: MSG.NAVIGATE_MARK,
      url: targetUrl,
      scrollX: target.scrollX,
      scrollY: target.scrollY,
      newTab,
      mirrorPath: false
    });
    if (!res?.ok) {
      ui.showHud({ keycap: `'${letter}`, text: 'Failed to open mark', variant: 'warn', durationMs: 1700 });
    }
  }

  // ---- Cycle Open Tabs Matching Mark Domain (,<letter>, no UI) ----

  async function startDomainCycle(letter) {
    const res = await sendMessage({ type: MSG.CYCLE_MARK_DOMAIN_TAB, letter });
    if (!res?.ok && res?.error === 'no-mark') {
      ui.showHud({
        keycap: `,${letter}`,
        text: `No mark "${letter}"`,
        sub: `Press m${letter} to create`,
        variant: 'warn',
        durationMs: 2000
      });
    }
  }

  // ---- Overlays & Hint Launchers ----

  function startHints(mode) {
    const count = hints.start({
      mode,
      alphabet: state.settings.hintCharacters,
      hintSize: state.settings.hintSize,
      onComplete: (node, completedMode, options = {}) => {
        const shiftNewTab = completedMode === 'current' && Boolean(options.openInNewTab);
        const effectiveMode = shiftNewTab ? 'newtab' : completedMode;
        if (effectiveMode === 'yank') {
          const url = node.href || node.getAttribute?.('href') || '';
          if (url) copyToClipboard(url, 'Yanked link URL');
          return;
        }
        if (effectiveMode === 'mark') {
          const url = normalizeHttpUrl(node.href || node.getAttribute?.('href') || '', false);
          if (!url) {
            ui.showHud({ keycap: 'M', text: 'Selected element is not an HTTP link', variant: 'warn', durationMs: 1800 });
            return;
          }
          state.pendingLinkInfo = {
            url,
            title: (node.textContent || node.getAttribute('aria-label') || node.title || '').trim().slice(0, 140)
          };
          state.mode = 'pendingMarkLink';
          ui.showHud({
            keycap: 'M',
            text: 'Press mark letter (a–z / A–Z)',
            sub: getDomainKey(url),
            variant: 'teal'
          });
          state.pendingTimer = setTimeout(() => resetToNormal(), 5000);
          return;
        }
        if (effectiveMode === 'newtab') {
          const href = node.href || node.getAttribute?.('href');
          if (href && normalizeHttpUrl(href, false)) {
            sendMessage({ type: MSG.OPEN_URL, url: href, newTab: true, active: shiftNewTab });
            if (!shiftNewTab) {
              ui.showHud({ keycap: 'af', text: 'Opened in new tab', sub: getDomainKey(href), variant: 'teal', durationMs: 1200 });
            }
            return;
          }
          node.dispatchEvent(new MouseEvent('click', {
            bubbles: true,
            cancelable: true,
            ctrlKey: true,
            metaKey: true,
            shiftKey: shiftNewTab
          }));
          return;
        }
        // Current tab activation
        if (node.tagName === 'INPUT' || node.tagName === 'TEXTAREA' || node.tagName === 'SELECT') {
          node.focus();
          return;
        }
        node.focus?.();
        node.click();
      },
      onCancel: () => resetToNormal()
    });

    if (count === 0) {
      ui.showHud({
        keycap: mode === 'mark' ? 'M' : 'f',
        text: mode === 'mark' || mode === 'yank' ? 'No visible links on screen' : 'No clickable targets found',
        variant: 'warn',
        durationMs: 1600
      });
      return;
    }

    const hintLabel = mode === 'newtab'
      ? 'Open link in new tab'
      : mode === 'yank'
        ? 'Yank link URL'
        : mode === 'mark'
          ? 'Pick link to mark'
          : 'Follow link';
    ui.showHud({
      keycap: mode === 'mark' ? 'M' : mode === 'yank' ? 'yf' : mode === 'newtab' ? 'af' : 'f',
      text: hintLabel,
      sub: mode === 'current' ? `${count} · Shift: new tab` : `${count} targets · Esc cancels`,
      variant: mode === 'newtab' || mode === 'mark' ? 'teal' : ''
    });
  }

  async function openMarksPalette() {
    resetToNormal();
    const marks = await getMarks();
    state.marks = marks;
    const domainsResp = await sendMessage({ type: MSG.GET_OPEN_DOMAINS });
    ui.openMarksPalette({
      marks,
      openDomains: domainsResp?.domains || {},
      onJump: (key, newTab) => jumpToMark(key, newTab),
      onCycle: (key) => startDomainCycle(key, 1),
      onAddCurrent: (key) => saveMarkForLetter(key, null),
      onOpenOptions: () => sendMessage({ type: MSG.OPEN_OPTIONS, section: 'marks' }),
      onClose: () => {}
    });
  }

  function openVomnibar(mode, newTab) {
    resetToNormal();
    ui.openVomnibar({
      mode,
      newTab,
      onQuery: async (qMode, query) => {
        const res = await sendMessage({ type: MSG.QUERY_VOMNIBAR, mode: qMode, query });
        return res?.items || [];
      },
      onSelectItem: (item, openInNewTab) => {
        if (item.type === 'mark') {
          jumpToMark(item.key, openInNewTab);
          return;
        }
        if (item.type === 'tab' && !openInNewTab) {
          sendMessage({ type: MSG.TAB_ACTION, action: 'focusTab', tabId: item.tabId });
          return;
        }
        if (item.url) {
          sendMessage({ type: MSG.OPEN_URL, url: item.url, newTab: openInNewTab, active: true });
        }
      },
      onSubmitRaw: (raw, openInNewTab) => {
        const resolved = resolveVomnibarInput(raw, state.settings.searchEngine);
        if (resolved) {
          sendMessage({ type: MSG.OPEN_URL, url: resolved, newTab: openInNewTab, active: true });
        }
      },
      onClose: () => {}
    });
  }

  function openHelpModal() {
    resetToNormal();
    ui.openHelpModal({
      settings: state.settings,
      onOpenOptions: () => sendMessage({ type: MSG.OPEN_OPTIONS, section: 'keybindings' }),
      onClose: () => {}
    });
  }

  // ---- Command Execution ----

  function executeCommand(id) {
    const step = state.settings.scrollStep || 88;
    const halfPage = Math.max(240, Math.round(window.innerHeight * 0.48));

    switch (id) {
      case 'markCreate':
        state.mode = 'pendingMark';
        showDelayedHud({
          keycap: 'm',
          text: 'Mark page — press a–z / A–Z',
          sub: 'Tab: pick link · Esc: cancel'
        });
        state.pendingTimer = setTimeout(() => resetToNormal(), 5000);
        return;

      case 'markLink':
        startHints('mark');
        return;

      case 'markJump':
      case 'markJumpExact':
        state.mode = 'pendingJump';
        showDelayedHud({
          keycap: id === 'markJump' ? '\'' : '`',
          text: 'Jump to mark — press letter',
          sub: 'Press again to bounce back'
        });
        state.pendingTimer = setTimeout(() => resetToNormal(), 5000);
        return;

      case 'domainCycle':
        state.mode = 'pendingCycle';
        showDelayedHud({
          keycap: ',',
          text: 'Cycle domain tabs — press letter',
          sub: 'Esc cancels'
        });
        state.pendingTimer = setTimeout(() => resetToNormal(), 5000);
        return;

      case 'openMarksPalette':
        openMarksPalette();
        return;

      case 'hintsCurrent':
        startHints('current');
        return;
      case 'hintsNewTab':
        startHints('newtab');
        return;
      case 'hintsYank':
        startHints('yank');
        return;

      case 'scrollDown': scrollByAmount(0, step); return;
      case 'scrollUp': scrollByAmount(0, -step); return;
      case 'scrollLeft': scrollByAmount(-step, 0); return;
      case 'scrollRight': scrollByAmount(step, 0); return;
      case 'scrollHalfDown': scrollByAmount(0, halfPage); return;
      case 'scrollHalfUp':
      case 'scrollHalfUpAlt': scrollByAmount(0, -halfPage); return;
      case 'scrollTop': scrollToEdge(true); return;
      case 'scrollBottom': scrollToEdge(false); return;

      case 'historyBack': window.history.back(); return;
      case 'historyForward': window.history.forward(); return;
      case 'reloadPage': window.location.reload(); return;
      case 'hardReloadPage': sendMessage({ type: MSG.TAB_ACTION, action: 'reloadBypass' }); return;
      case 'goUpPath': {
        const next = getParentUrl(window.location.href, false);
        if (next) window.location.assign(next);
        return;
      }
      case 'goRootPath': {
        const next = getParentUrl(window.location.href, true);
        if (next) window.location.assign(next);
        return;
      }
      case 'focusInput': focusNextInput(); return;

      case 'tabPrev':
      case 'tabPrevAlt': sendMessage({ type: MSG.TAB_ACTION, action: 'prev' }); return;
      case 'tabNext':
      case 'tabNextAlt': sendMessage({ type: MSG.TAB_ACTION, action: 'next' }); return;
      case 'tabNew': sendMessage({ type: MSG.TAB_ACTION, action: 'new' }); return;
      case 'tabClose': sendMessage({ type: MSG.TAB_ACTION, action: 'close' }); return;
      case 'tabRestore': sendMessage({ type: MSG.TAB_ACTION, action: 'restore' }); return;
      case 'tabDuplicate': sendMessage({ type: MSG.TAB_ACTION, action: 'duplicate' }); return;
      case 'tabPin':
        sendMessage({ type: MSG.TAB_ACTION, action: 'pin' }).then((res) => {
          if (res?.ok) {
            ui.showHud({ keycap: 'p', text: res.pinned ? 'Tab pinned' : 'Tab unpinned', variant: 'teal', durationMs: 1200 });
          }
        });
        return;
      case 'tabMoveLeft': sendMessage({ type: MSG.TAB_ACTION, action: 'moveLeft' }); return;
      case 'tabMoveRight': sendMessage({ type: MSG.TAB_ACTION, action: 'moveRight' }); return;
      case 'tabPreviousActive': sendMessage({ type: MSG.TAB_ACTION, action: 'previousActive' }); return;

      case 'vomnibarCurrent': openVomnibar('all', false); return;
      case 'vomnibarNewTab': openVomnibar('all', true); return;
      case 'vomnibarBookmarks': openVomnibar('bookmarks', false); return;
      case 'vomnibarBookmarksNew': openVomnibar('bookmarks', true); return;
      case 'vomnibarTabs': openVomnibar('tabs', false); return;

      case 'findOpen':
        resetToNormal();
        finder.open(() => {});
        return;
      case 'findNext':
        if (!finder.step(1)) {
          ui.showHud({ keycap: 'n', text: 'No active search — press / first', durationMs: 1300 });
        }
        return;
      case 'findPrev':
        if (!finder.step(-1)) {
          ui.showHud({ keycap: 'N', text: 'No active search — press / first', durationMs: 1300 });
        }
        return;

      case 'copyUrl': copyToClipboard(window.location.href, 'Copied page URL'); return;
      case 'insertMode':
        clearTimers();
        state.mode = 'insert';
        state.pendingJk = null;
        ui.showHud({
          keycap: 'i',
          text: 'Insert mode (500ms)',
          sub: 'gI for permanent',
          variant: 'teal'
        });
        state.insertTimer = window.setTimeout(() => {
          if (state.mode === 'insert') {
            resetToNormal();
          }
        }, TEMPORARY_INSERT_MS);
        return;

      case 'insertModePermanent':
        clearTimers();
        state.mode = 'insert';
        state.pendingJk = null;
        ui.showHud({
          keycap: 'gI',
          text: state.settings.jkExitInsert
            ? 'Insert · Esc / Ctrl+[ / Alt+a / jk'
            : 'Insert · Esc / Ctrl+[ / Alt+a',
          variant: 'teal'
        });
        return;
      case 'showHelp': openHelpModal(); return;
      default: break;
    }
  }

  // ---- Dynamic Keybinding Lookup ----

  function getActiveBindings() {
    const bindings = [];
    for (const cmd of COMMAND_CATALOG) {
      const seq = state.settings.keybindings?.[cmd.id] ?? cmd.defaultKey;
      if (!seq) continue;
      bindings.push({ id: cmd.id, seq });
    }
    return bindings;
  }

  function handleKeyDown(e) {
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key === 'Shift' || e.key === 'Control' || e.key === 'Alt' || e.key === 'Meta') return;
    if (!isActiveOnPage()) return;

    // 0. Global Esc / Ctrl+[: unconditionally dismiss ANY open Starhint UI, regardless of focus
    if ((e.key === 'Escape' && !e.ctrlKey && !e.metaKey && !e.altKey) || isCtrlBracketExit(e)) {
      const hasAnyUi =
        ui.isModalOpen() ||
        finder.isOpen() ||
        finder.hasHighlights() ||
        hints.active ||
        state.mode !== 'normal' ||
        Boolean(state.keyBuffer) ||
        ui.hasVisibleHud();
      if (hasAnyUi) {
        e.preventDefault();
        e.stopPropagation();
        if (ui.isModalOpen()) ui.closeModal();
        if (finder.isOpen() || finder.hasHighlights()) finder.cancel();
        if (hints.active) hints.stop(false);
        resetToNormal();
        return;
      }
    }

    // 1. Modals / Find bar own their non-Escape keyboard events via Shadow DOM listeners
    if (ui.isModalOpen() || finder.isOpen()) return;

    // 2. Link hints mode
    if (hints.active) {
      const handled = hints.handleKey(e);
      if (handled && !hints.active && state.mode !== 'pendingMarkLink') {
        ui.hideHud();
      }
      return;
    }

    // 3. Pending mark / jump / cycle letter capture
    if (state.mode === 'pendingMark' || state.mode === 'pendingMarkLink' || state.mode === 'pendingJump' || state.mode === 'pendingCycle') {
      if (e.ctrlKey || e.metaKey || e.altKey) {
        resetToNormal();
        return;
      }
      e.preventDefault();
      e.stopPropagation();

      if (e.key === 'Escape') {
        resetToNormal();
        return;
      }
      if (state.mode === 'pendingMark' && e.key === 'Tab') {
        resetToNormal();
        startHints('mark');
        return;
      }
      if (state.mode === 'pendingJump' && (e.key === '\'' || e.key === '`')) {
        resetToNormal();
        jumpBackToLastPosition();
        return;
      }
      if (MARK_LETTER_RE.test(e.key)) {
        const mode = state.mode;
        const linkInfo = state.pendingLinkInfo;
        const letter = e.key;
        resetToNormal();
        if (mode === 'pendingMark') saveMarkForLetter(letter, null);
        else if (mode === 'pendingMarkLink') saveMarkForLetter(letter, linkInfo);
        else if (mode === 'pendingJump') jumpToMark(letter, false);
        else if (mode === 'pendingCycle') startDomainCycle(letter);
        return;
      }
      resetToNormal();
      return;
    }

    // 5. Insert / pass-through mode (temporary `i` or permanent `gI`)
    if (state.mode === 'insert') {
      if (e.key === 'Escape' || isCtrlBracketExit(e) || isAltAExit(e)) {
        e.preventDefault();
        e.stopPropagation();
        resetToNormal();
        return;
      }
      const target = getComposedTarget(e);
      handleJkInsertExit(e, isEditableTarget(e), target);
      return;
    }

    // 6. Editable elements automatically yield (Esc, Ctrl+[, Alt+a, or fast `jk` blurs back to Normal mode)
    if (isEditableTarget(e)) {
      const target = getComposedTarget(e);
      const customExit = isCtrlBracketExit(e) || isAltAExit(e);
      if (e.key === 'Escape' || customExit) {
        if (customExit) {
          e.preventDefault();
          e.stopPropagation();
        }
        state.pendingJk = null;
        const focusOwner = document.activeElement instanceof HTMLElement ? document.activeElement : target;
        if (focusOwner && typeof focusOwner.blur === 'function') {
          focusOwner.blur();
          state.keyBuffer = '';
        }
        return;
      }
      handleJkInsertExit(e, true, target);
      return;
    }
    state.pendingJk = null;

    // Never intercept browser/OS modifier shortcuts
    if (e.ctrlKey || e.metaKey || e.altKey) return;

    if (e.key === 'Escape') {
      if (state.keyBuffer) {
        resetToNormal();
        e.preventDefault();
        e.stopPropagation();
      }
      return;
    }

    if (e.key.length !== 1) return;

    // 7. Match single- or multi-key sequence from active bindings
    const candidate = state.keyBuffer + e.key;
    const bindings = getActiveBindings();

    const exact = bindings.find((b) => b.seq === candidate);
    const hasLongerPrefix = bindings.some((b) => b.seq.length > candidate.length && b.seq.startsWith(candidate));

    if (exact && !hasLongerPrefix) {
      e.preventDefault();
      e.stopPropagation();
      clearTimers();
      state.keyBuffer = '';
      ui.hideHud();
      executeCommand(exact.id);
      return;
    }

    if (hasLongerPrefix) {
      e.preventDefault();
      e.stopPropagation();
      state.keyBuffer = candidate;
      clearTimers();
      showDelayedHud({ keycap: candidate, text: '…', sub: 'Esc cancels' });
      state.chordTimer = window.setTimeout(() => {
        if (exact) {
          clearTimers();
          state.keyBuffer = '';
          ui.hideHud();
          executeCommand(exact.id);
        } else {
          resetToNormal();
        }
      }, 1500);
      return;
    }

    // If the buffered chord missed, retry with just the new single key
    if (state.keyBuffer) {
      state.keyBuffer = '';
      clearTimers();
      ui.hideHud();
      const singleExact = bindings.find((b) => b.seq === e.key);
      const singlePrefix = bindings.some((b) => b.seq.length > 1 && b.seq.startsWith(e.key));
      if (singleExact && !singlePrefix) {
        e.preventDefault();
        e.stopPropagation();
        executeCommand(singleExact.id);
      } else if (singlePrefix) {
        e.preventDefault();
        e.stopPropagation();
        state.keyBuffer = e.key;
        showDelayedHud({ keycap: e.key, text: '…', sub: 'Esc cancels' });
        state.chordTimer = window.setTimeout(() => resetToNormal(), 1500);
      }
    }
  }

  // Track last clicked container for smarter inner-div scrolling & reset pending `jk`
  document.addEventListener('mousedown', (e) => {
    state.pendingJk = null;
    const path = typeof e.composedPath === 'function' ? e.composedPath() : [e.target];
    if (path[0]?.closest?.('#starhint-root')) return;
    state.lastScrollTarget = path[0] instanceof Element ? path[0] : null;
  }, true);

  document.addEventListener('keydown', handleKeyDown, true);

  // Receive pushed scroll restore & popup-triggered commands
  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!message || typeof message.type !== 'string') return false;
    if (message.type === MSG.RESTORE_SCROLL) {
      restoreScrollPosition(message.scrollX, message.scrollY);
      sendResponse({ ok: true });
      return false;
    }
    if (message.type === MSG.TRIGGER_COMMAND) {
      if (message.command === 'cycle' && message.letter) {
        startDomainCycle(message.letter, 1);
      } else if (message.command === 'jump' && message.letter) {
        jumpToMark(message.letter, Boolean(message.newTab));
      } else if (message.command === 'palette') {
        openMarksPalette();
      } else if (message.command === 'help') {
        openHelpModal();
      } else if (message.command === 'hints') {
        startHints('current');
      }
      sendResponse({ ok: true });
      return false;
    }
    return false;
  });

  // Live cross-tab sync when marks or settings change in popup/options/another tab
  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== 'local') return;
    if (changes[STORAGE_KEYS.SETTINGS]) {
      state.settings = mergeSettings(changes[STORAGE_KEYS.SETTINGS].newValue);
      ui.applyTheme(state.settings.theme);
    }
    if (changes[STORAGE_KEYS.MARKS]) {
      state.marks = normalizeMarksMap(changes[STORAGE_KEYS.MARKS].newValue);
    }
  });

  // React to OS theme changes when theme is set to 'system'
  if (window.matchMedia) {
    const mq = window.matchMedia('(prefers-color-scheme: light)');
    mq.addEventListener?.('change', () => {
      if (state.settings.theme === 'system') ui.applyTheme('system');
    });
  }

  // Boot: hydrate settings, marks, and consume any pending scroll restore
  (async function init() {
    const [settings, marks] = await Promise.all([getSettings(), getMarks()]);
    state.settings = settings;
    state.marks = marks;
    ui.applyTheme(settings.theme);

    // Check for pending scroll restore on arrival from another mark/domain
    const pending = await sendMessage({ type: MSG.CONSUME_PENDING_SCROLL, url: window.location.href });
    if (pending?.scroll && (pending.scroll.scrollY > 0 || pending.scroll.scrollX > 0)) {
      const apply = () => restoreScrollPosition(pending.scroll.scrollX, pending.scroll.scrollY);
      if (document.readyState === 'complete' || document.readyState === 'interactive') {
        apply();
      } else {
        document.addEventListener('DOMContentLoaded', apply, { once: true });
      }
    }
  })();
})(typeof globalThis !== 'undefined' ? globalThis : this);
