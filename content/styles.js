/**
 * Shadow DOM CSS for all Starhint in-page overlays.
 * Completely isolated from host page styles via :host { all: initial }.
 */
(function (root) {
  'use strict';

  const STYLES = `
    :host {
      all: initial;
      position: fixed;
      inset: 0;
      z-index: 2147483647;
      pointer-events: none;
      font-family: "Inter", "Segoe UI Variable", "Segoe UI", -apple-system, BlinkMacSystemFont, sans-serif;
      font-size: 13px;
      line-height: 1.4;
      color-scheme: dark;
      -webkit-font-smoothing: antialiased;

      --sh-bg: rgba(14, 17, 24, 0.92);
      --sh-bg-solid: #11151e;
      --sh-surface: rgba(24, 29, 41, 0.92);
      --sh-surface-hover: rgba(34, 41, 58, 0.96);
      --sh-surface-active: rgba(245, 185, 66, 0.13);
      --sh-border: rgba(255, 255, 255, 0.09);
      --sh-border-strong: rgba(255, 255, 255, 0.17);
      --sh-text: #f1f3f8;
      --sh-text-secondary: #9aa4b8;
      --sh-text-muted: #68738a;
      --sh-accent: #f5b942;
      --sh-accent-bright: #ffda83;
      --sh-accent-ink: #171207;
      --sh-accent-glow: rgba(245, 185, 66, 0.28);
      --sh-teal: #4fd1c5;
      --sh-teal-soft: rgba(79, 209, 197, 0.15);
      --sh-danger: #f2726e;
      --sh-shadow: 0 22px 60px rgba(0, 0, 0, 0.58), 0 4px 14px rgba(0, 0, 0, 0.36);
      --sh-kbd-bg: linear-gradient(180deg, rgba(255,255,255,0.09) 0%, rgba(255,255,255,0.03) 100%);
      --sh-kbd-border: rgba(255, 255, 255, 0.16);
      --sh-backdrop: rgba(6, 8, 12, 0.52);
      --sh-mono: "JetBrains Mono", "Cascadia Mono", "SFMono-Regular", ui-monospace, Consolas, monospace;
      --sh-ease: cubic-bezier(0.22, 1, 0.36, 1);
    }

    :host([data-theme="light"]) {
      color-scheme: light;
      --sh-bg: rgba(250, 249, 246, 0.94);
      --sh-bg-solid: #faf9f6;
      --sh-surface: rgba(255, 255, 255, 0.96);
      --sh-surface-hover: #f1efe9;
      --sh-surface-active: rgba(217, 142, 18, 0.11);
      --sh-border: rgba(15, 23, 42, 0.09);
      --sh-border-strong: rgba(15, 23, 42, 0.18);
      --sh-text: #151923;
      --sh-text-secondary: #525d73;
      --sh-text-muted: #828ca2;
      --sh-accent: #d98e12;
      --sh-accent-bright: #b67205;
      --sh-accent-ink: #ffffff;
      --sh-accent-glow: rgba(217, 142, 18, 0.22);
      --sh-teal: #0d9488;
      --sh-teal-soft: rgba(13, 148, 136, 0.12);
      --sh-danger: #d64541;
      --sh-shadow: 0 22px 60px rgba(15, 23, 42, 0.18), 0 4px 14px rgba(15, 23, 42, 0.08);
      --sh-kbd-bg: linear-gradient(180deg, #ffffff 0%, #eeece6 100%);
      --sh-kbd-border: rgba(15, 23, 42, 0.18);
      --sh-backdrop: rgba(15, 23, 42, 0.26);
    }

    *, *::before, *::after {
      box-sizing: border-box;
      margin: 0;
      padding: 0;
    }

    /* Keycaps */
    .sh-kbd {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-width: 21px;
      height: 21px;
      padding: 0 6px;
      border-radius: 6px;
      font-family: var(--sh-mono);
      font-size: 11px;
      font-weight: 600;
      color: var(--sh-text);
      background: var(--sh-kbd-bg);
      border: 1px solid var(--sh-kbd-border);
      box-shadow: 0 1px 0 rgba(0, 0, 0, 0.26);
      letter-spacing: 0.01em;
      white-space: nowrap;
    }
    .sh-kbd.accent {
      background: linear-gradient(180deg, #ffd479 0%, #f5b942 100%);
      color: #171207;
      border-color: rgba(255, 232, 168, 0.8);
      box-shadow: 0 2px 10px var(--sh-accent-glow);
    }
    .sh-kbd.teal {
      background: var(--sh-teal-soft);
      color: var(--sh-teal);
      border-color: rgba(79, 209, 197, 0.35);
      box-shadow: none;
    }

    /* Link Hints Layer */
    .sh-hints-layer {
      position: fixed;
      inset: 0;
      pointer-events: none;
      overflow: hidden;
    }
    .sh-hint {
      position: fixed;
      display: inline-flex;
      align-items: center;
      font-family: var(--sh-mono);
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      padding: 2px 6px;
      border-radius: 6px;
      background: linear-gradient(180deg, #ffe08a 0%, #f5b942 100%);
      color: #000000;
      border: 1px solid rgba(255, 245, 205, 0.85);
      box-shadow: 0 4px 14px rgba(0, 0, 0, 0.42), 0 0 0 1px rgba(23, 18, 7, 0.25);
      line-height: 1.25;
      transform: translate(-2px, -2px);
      animation: sh-pop 95ms var(--sh-ease);
      will-change: transform, opacity;
      z-index: 2;
    }
    .sh-hint.mode-newtab {
      background: linear-gradient(180deg, #7be6dc 0%, #4fd1c5 100%);
      border-color: rgba(212, 255, 250, 0.85);
    }
    .sh-hint.mode-yank {
      background: linear-gradient(180deg, #c7d4ff 0%, #8aa5ff 100%);
      border-color: rgba(232, 238, 255, 0.85);
    }
    .sh-hint.mode-mark {
      background: linear-gradient(180deg, #ffbfa6 0%, #f58a5c 100%);
      border-color: rgba(255, 234, 224, 0.85);
    }
    .sh-hint.size-sm { font-size: 12px; padding: 2px 5px; border-radius: 5px; }
    .sh-hint.size-md { font-size: 14px; padding: 2px 6px; border-radius: 6px; }
    .sh-hint.size-lg { font-size: 16px; padding: 3px 8px; border-radius: 7px; }
    .sh-hint .matched {
      opacity: 0.45;
    }

    /* Bottom-left compact docked HUD & Toast */
    .sh-hud {
      position: fixed;
      left: 0;
      bottom: 0;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      max-width: min(340px, calc(100vw - 16px));
      padding: 4px 9px 4px 8px;
      border-radius: 0 8px 0 0;
      background: var(--sh-bg);
      border: 1px solid var(--sh-border-strong);
      border-left: none;
      border-bottom: none;
      box-shadow: 0 6px 20px rgba(0, 0, 0, 0.36);
      backdrop-filter: blur(14px) saturate(135%);
      -webkit-backdrop-filter: blur(14px) saturate(135%);
      color: var(--sh-text);
      font-size: 11px;
      font-weight: 500;
      line-height: 1.25;
      pointer-events: auto;
      animation: sh-corner-in 120ms var(--sh-ease);
      z-index: 20;
    }
    .sh-hud .sh-kbd {
      min-width: 17px;
      height: 17px;
      padding: 0 4px;
      border-radius: 4px;
      font-size: 10px;
    }
    .sh-hud.toast-warn {
      border-color: rgba(242, 114, 110, 0.5);
    }
    .sh-hud.toast-ok {
      border-color: rgba(245, 185, 66, 0.42);
    }
    .sh-hud-dot {
      width: 5px;
      height: 5px;
      border-radius: 999px;
      background: var(--sh-accent);
      box-shadow: 0 0 7px var(--sh-accent);
      flex-shrink: 0;
    }
    .sh-hud-dot.teal {
      background: var(--sh-teal);
      box-shadow: 0 0 7px var(--sh-teal);
    }
    .sh-hud-dot.danger {
      background: var(--sh-danger);
      box-shadow: 0 0 7px var(--sh-danger);
    }
    .sh-hud-text {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .sh-hud-sub {
      color: var(--sh-text-muted);
      font-size: 10px;
      white-space: nowrap;
    }

    /* Shared Domain Badge & Modal Footer Pills */
    .sh-mirror-pill {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      font-size: 10.5px;
      font-weight: 600;
      letter-spacing: 0.02em;
      padding: 3px 8px;
      border-radius: 999px;
      border: 1px solid var(--sh-border);
      color: var(--sh-text-muted);
      background: transparent;
      cursor: pointer;
      transition: all 120ms var(--sh-ease);
    }
    .sh-mirror-pill.active {
      color: var(--sh-teal);
      border-color: rgba(79, 209, 197, 0.42);
      background: var(--sh-teal-soft);
    }
    .sh-domain-badge {
      position: relative;
      width: 30px;
      height: 30px;
      border-radius: 9px;
      display: flex;
      align-items: center;
      justify-content: center;
      font-family: var(--sh-mono);
      font-weight: 700;
      font-size: 13px;
      flex-shrink: 0;
      border: 1px solid transparent;
      overflow: hidden;
    }
    .sh-domain-badge img {
      width: 18px;
      height: 18px;
      border-radius: 4px;
      object-fit: contain;
    }
    .sh-cycler-hint {
      display: inline-flex;
      align-items: center;
      gap: 4px;
    }

    /* Centered Modal Backdrop (Vomnibar, Marks Palette, Help) */
    .sh-backdrop {
      position: fixed;
      inset: 0;
      background: var(--sh-backdrop);
      backdrop-filter: blur(6px);
      -webkit-backdrop-filter: blur(6px);
      display: flex;
      align-items: flex-start;
      justify-content: center;
      padding-top: min(12vh, 108px);
      pointer-events: auto;
      animation: sh-fade 120ms ease-out;
      z-index: 40;
    }
    .sh-modal {
      width: min(640px, calc(100vw - 28px));
      max-height: min(74vh, 560px);
      display: flex;
      flex-direction: column;
      overflow: hidden;
      border-radius: 16px;
      background: var(--sh-bg);
      border: 1px solid var(--sh-border-strong);
      box-shadow: var(--sh-shadow);
      backdrop-filter: blur(24px) saturate(160%);
      -webkit-backdrop-filter: blur(24px) saturate(160%);
      animation: sh-modal-in 150ms var(--sh-ease);
    }
    .sh-modal.wide {
      width: min(780px, calc(100vw - 28px));
      max-height: min(82vh, 660px);
    }
    .sh-modal-header {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 13px 16px;
      border-bottom: 1px solid var(--sh-border);
    }
    .sh-modal-badge {
      font-family: var(--sh-mono);
      font-size: 10.5px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: var(--sh-accent);
      background: var(--sh-surface-active);
      border: 1px solid rgba(245, 185, 66, 0.3);
      padding: 3px 8px;
      border-radius: 6px;
      flex-shrink: 0;
    }
    .sh-modal-badge.teal {
      color: var(--sh-teal);
      background: var(--sh-teal-soft);
      border-color: rgba(79, 209, 197, 0.35);
    }
    .sh-modal-input {
      flex: 1;
      border: none;
      outline: none;
      background: transparent;
      color: var(--sh-text);
      font: inherit;
      font-size: 14.5px;
      font-weight: 450;
      min-width: 0;
    }
    .sh-modal-input::placeholder {
      color: var(--sh-text-muted);
    }
    .sh-modal-list {
      overflow-y: auto;
      padding: 7px;
      flex: 1;
    }
    .sh-list-item {
      width: 100%;
      display: flex;
      align-items: center;
      gap: 11px;
      padding: 9px 11px;
      border-radius: 10px;
      border: 1px solid transparent;
      background: transparent;
      color: var(--sh-text);
      text-align: left;
      cursor: pointer;
      transition: background 95ms ease, border-color 95ms ease;
    }
    .sh-list-item:hover {
      background: var(--sh-surface-hover);
    }
    .sh-list-item.active {
      background: var(--sh-surface-active);
      border-color: rgba(245, 185, 66, 0.38);
    }
    .sh-item-body {
      flex: 1;
      min-width: 0;
    }
    .sh-item-title {
      font-size: 13px;
      font-weight: 550;
      color: var(--sh-text);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .sh-item-sub {
      font-family: var(--sh-mono);
      font-size: 11px;
      color: var(--sh-text-muted);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      margin-top: 1px;
    }
    .sh-item-tag {
      font-family: var(--sh-mono);
      font-size: 10px;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      padding: 2px 7px;
      border-radius: 999px;
      border: 1px solid var(--sh-border);
      color: var(--sh-text-muted);
      flex-shrink: 0;
    }
    .sh-item-tag.mark { color: var(--sh-accent); border-color: rgba(245,185,66,0.34); background: var(--sh-surface-active); }
    .sh-item-tag.tab { color: var(--sh-teal); border-color: rgba(79,209,197,0.34); background: var(--sh-teal-soft); }
    .sh-empty {
      padding: 34px 20px;
      text-align: center;
      color: var(--sh-text-muted);
      font-size: 13px;
    }
    .sh-empty strong {
      display: block;
      color: var(--sh-text-secondary);
      margin-bottom: 5px;
      font-size: 13.5px;
    }
    .sh-modal-footer {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 9px 14px;
      border-top: 1px solid var(--sh-border);
      font-size: 11px;
      color: var(--sh-text-muted);
    }
    .sh-footer-group {
      display: flex;
      align-items: center;
      gap: 10px;
      flex-wrap: wrap;
    }

    /* Ring domain chips inside Marks Palette */
    .sh-ring-pills {
      display: flex;
      flex-wrap: wrap;
      gap: 5px;
      margin-top: 5px;
    }
    .sh-ring-pill {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      font-family: var(--sh-mono);
      font-size: 10.5px;
      padding: 2px 7px;
      border-radius: 6px;
      background: var(--sh-surface);
      border: 1px solid var(--sh-border);
      color: var(--sh-text-secondary);
    }
    .sh-ring-pill.current {
      color: var(--sh-accent-bright);
      border-color: rgba(245, 185, 66, 0.45);
      background: var(--sh-surface-active);
    }
    .sh-ring-pill .dot {
      width: 5px;
      height: 5px;
      border-radius: 999px;
      background: var(--sh-teal);
    }

    /* Help Grid */
    .sh-help-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 14px;
      padding: 14px 16px;
      overflow-y: auto;
    }
    @media (max-width: 640px) {
      .sh-help-grid { grid-template-columns: 1fr; }
    }
    .sh-help-cat {
      background: var(--sh-surface);
      border: 1px solid var(--sh-border);
      border-radius: 12px;
      padding: 11px 12px;
    }
    .sh-help-cat h4 {
      font-size: 11px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: var(--sh-accent);
      margin-bottom: 8px;
    }
    .sh-help-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 4px 0;
      font-size: 12px;
      color: var(--sh-text-secondary);
    }
    .sh-help-row + .sh-help-row {
      border-top: 1px solid rgba(255, 255, 255, 0.04);
    }
    .sh-help-keys {
      display: flex;
      align-items: center;
      gap: 4px;
      flex-shrink: 0;
    }

    /* Find Bar */
    .sh-find-bar {
      position: fixed;
      right: 18px;
      bottom: 18px;
      display: flex;
      align-items: center;
      gap: 8px;
      width: min(360px, calc(100vw - 36px));
      padding: 8px 12px;
      border-radius: 12px;
      background: var(--sh-bg);
      border: 1px solid var(--sh-border-strong);
      box-shadow: var(--sh-shadow);
      backdrop-filter: blur(18px);
      pointer-events: auto;
      animation: sh-rise 130ms var(--sh-ease);
      z-index: 35;
    }
    .sh-find-input {
      flex: 1;
      border: none;
      outline: none;
      background: transparent;
      color: var(--sh-text);
      font-family: var(--sh-mono);
      font-size: 13px;
      min-width: 0;
    }
    .sh-find-count {
      font-family: var(--sh-mono);
      font-size: 11px;
      color: var(--sh-text-muted);
      white-space: nowrap;
    }
    .sh-find-count.none {
      color: var(--sh-danger);
    }

    /* Animations */
    @keyframes sh-pop {
      from { opacity: 0; transform: translate(-2px, -2px) scale(0.84); }
      to { opacity: 1; transform: translate(-2px, -2px) scale(1); }
    }
    @keyframes sh-rise {
      from { opacity: 0; transform: translateY(8px) scale(0.98); }
      to { opacity: 1; transform: translateY(0) scale(1); }
    }
    @keyframes sh-corner-in {
      from { opacity: 0; transform: translateY(4px); }
      to { opacity: 1; transform: translateY(0); }
    }
    @keyframes sh-modal-in {
      from { opacity: 0; transform: translateY(-10px) scale(0.97); }
      to { opacity: 1; transform: translateY(0) scale(1); }
    }
    @keyframes sh-fade {
      from { opacity: 0; }
      to { opacity: 1; }
    }

    @media (prefers-reduced-motion: reduce) {
      *, *::before, *::after {
        animation-duration: 0.01ms !important;
        transition-duration: 0.01ms !important;
      }
    }
  `;

  root.Starhint = root.Starhint || {};
  root.Starhint.Styles = STYLES;
})(typeof globalThis !== 'undefined' ? globalThis : this);
