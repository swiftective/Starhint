<div align="center">

<img src="icons/icon-128.png" width="84" height="84" alt="Starhint icon" />

# Starhint

**A zero-build Manifest V3 web extension for fast Vim-style navigation, high-contrast link hints, marks, and instant domain-tab cycling.**

</div>

---

## Highlights

- **Zero build step** — pure HTML, CSS, and JavaScript. Load the folder unpacked straight into Chrome, Edge, Brave, or Arc.
- **Instant domain-tab cycling (`,` + letter)** — press `,` followed by a mark letter to cycle directly through every open tab sharing that mark's domain (across windows, zero popup UI or delay). If no matching tab is open yet, it opens the mark's saved URL.
- **Marks with multi-domain support (`m`, `M`, `'`, `` ` ``, `gm`)** — save the current page and scroll position with `m` + letter, or pick any link on the page via hints with `M` (or `m` → `Tab`). Jump back with `'` + letter, and bounce to your previous location with `''`.
- **Crisp, ergonomic link hints (`f`, `af`, `yf`)** — high-contrast black-on-amber prefix-free home-row codes hovering cleanly above targets. Holding `Shift` on **any** letter of an `f` hint (even the first letter of a multi-letter code) latches new-tab preview in teal and opens & focuses the link in a new tab.
- **Tuned Insert mode** — `i` enters temporary pass-through mode for **500 ms**; `gI` enters permanent Insert mode. Exit with `Esc`, `Ctrl+[`, `Alt+a`, or fast consecutive **`jk`** (toggleable on/off with an adjustable speed window in Studio; removes the stray `j` and skips password inputs). No noisy `"Normal mode"` popups — the compact bottom-left status badge only shows while Insert mode is active.
- **Global escape (`Esc` / `Ctrl+[`)** — unconditionally dismisses any open Starhint UI (Vomnibar, Marks Palette, Help modal, Find bar, active search highlights, Link Hints, Insert/pending modes, chord buffer, or corner HUD) regardless of which element has focus.
- **Quiet key-combo HUD** — chord and pending-key helpers wait **500 ms** before appearing in the compact bottom-left corner badge, keeping fast combos like `gg`, `gi`, `gm`, `af`, and `yy` completely flicker-free.
- **Isolated Shadow DOM UI** — all overlays live inside `#starhint-root`'s Shadow DOM so host-page styles never collide with Starhint (and vice versa).
- **Privacy-first** — no analytics, no remote fonts/scripts, no external favicon fetches, and strict `http:`/`https:` URL validation. All marks and settings stay locally in `chrome.storage.local`.

---

## Install (Unpacked)

1. Clone this repository:
   ```bash
   git clone https://github.com/swiftective/Starhint.git
   ```
2. Open `chrome://extensions` (or `edge://extensions` / `brave://extensions`).
3. Enable **Developer mode**.
4. Click **Load unpacked** and select the `Starhint` folder.
5. *(Optional)* Pin **Starhint** to your toolbar for quick site pausing, quick marking, and direct access to **Starhint Studio**.

> **Updating from an older version?** Saved bindings in `chrome.storage.local` are preserved across reloads. Click **Reset Defaults** in **Starhint Studio → Keybindings** if you want to pull in updated default shortcuts (such as `af` replacing `F`, `D` half-page up, and `gI`).

---

## Keyboard Shortcuts

All bindings can be customized in **Starhint Studio → Keybindings**.

### Marks & Domain Tabs

| Keys | Action |
| --- | --- |
| `m` + `<a–z / A–Z>` | Mark current page & scroll position (adds/updates domain under that letter) |
| `M` + hint + `<letter>` | Pick a link on the page via hints and save it to a mark letter |
| `m` → `Tab` → hint + `<letter>` | Alternate way to mark a specific link on the page |
| `'` / `` ` `` + `<letter>` | Jump to mark and restore scroll position (`''` bounces back) |
| `,` + `<letter>` | **Cycle open tabs matching the mark's domain (no UI)** |
| `gm` | Open the Marks & Domain Rings palette |

### Link Hints

| Keys | Action |
| --- | --- |
| `f` | Follow link in current tab (press `Shift` on any hint letter to open & switch to a new tab) |
| `af` | Open hinted link in a new background tab |
| `yf` | Copy hinted link URL to clipboard |

### Scrolling & Navigation

| Keys | Action |
| --- | --- |
| `j` / `k` / `h` / `l` | Smooth scroll down / up / left / right (supports inner scrollable panels) |
| `d` / `u` · `D` | Half-page scroll down / up (`u` and `D` both scroll up) |
| `gg` / `G` | Scroll to top / bottom |
| `H` / `L` | Browser history back / forward |
| `r` / `R` | Reload / hard reload (bypass cache) |
| `gu` / `gU` | Go up one URL path segment / go to site root |
| `gi` | Focus next visible text input (silent when only 1 input exists) |

### Tabs

| Keys | Action |
| --- | --- |
| `J` / `gT` · `K` / `gt` | Previous / next tab |
| `t` / `x` / `X` | New tab / close tab / restore last closed tab |
| `yt` / `p` | Duplicate tab / toggle pin tab |
| `<<` / `>>` / `^` | Move tab left / right / switch to previously active tab |

### Search, Palette & Modes

| Keys | Action |
| --- | --- |
| `o` / `O` | Unified Vomnibar — marks, open tabs, bookmarks, history, URLs, search (current / new tab) |
| `b` / `B` | Search bookmarks (current / new tab) |
| `T` | Search open tabs |
| `/` · `n` / `N` | In-page find (CSS Custom Highlight API) · next / previous match |
| `yy` | Copy current page URL |
| `i` / `gI` | Temporary Insert mode (**500 ms**) / permanent Insert mode |
| `Esc` / `Ctrl+[` | Dismiss any Starhint UI, exit Insert mode, or blur inputs |
| `Alt+a` | Exit Insert mode, blur inputs, or cancel Link Hints |
| Fast `jk` | Exit Insert mode or blur non-password inputs (toggleable + tunable in Studio) |
| `?` | Open searchable keyboard shortcuts reference |

---

## UI Surfaces

- **Toolbar Popup** (`popup/popup.html`) — active site status, one-click site exclusion toggle, quick letter mark form, expandable mark list with instant `↻` domain-tab cycle buttons, and optional example marks loader.
- **Starhint Studio** (`options/options.html`) — full mark & domain ring CRUD (add, edit, reorder, active star, mirror-path toggle, delete), click-to-rebind keybindings with conflict warnings, Dark/Light/System theme selector, `jk` Insert-mode escape toggle & speed slider, hint size & alphabet controls, scroll tuning, search engine presets, wildcard URL exclusions, and validated JSON import/export.
- **In-Page Shadow DOM Overlays** (`content/`) — high-contrast link hints, compact bottom-left corner HUD, Marks Palette, Vomnibar, Find Bar, and Help modal.

---

## Development & Tests

No bundler or `npm install` is required — only Node.js for tests and icon generation.

```bash
# Run unit tests (shared modules + manifest integrity)
node --test tests/core.test.js

# Regenerate crisp antialiased PNG icons from the SDF generator
node scripts/generate-icons.js
```

### Project Layout

```text
manifest.json              MV3 manifest (classic scripts + service worker)
background.js              Tab switching, domain-tab cycling, scroll restore, Vomnibar search
shared/
  constants.js             Storage keys, message types, command catalog, monogram palettes
  domain-utils.js          URL validation, domain keys, tab cycler, hint codes, exit matchers
  defaults.js              Default settings, keybindings, optional example rings
  storage.js               chrome.storage.local helpers & validated JSON import/export
content/
  styles.js                Isolated Shadow DOM CSS (Dark & Light observatory themes)
  ui.js                    Corner HUD, Marks Palette, Vomnibar, Find Bar, Help modal
  hints.js                 Target discovery, prefix-free codes, latched Shift new-tab mode
  find.js                  In-page find using CSS Custom Highlight API (+ Range fallback)
  main.js                  Key state machine, scrolling, marks, Insert mode, global escape
popup/                     Toolbar popup command deck
options/                   Starhint Studio full-page manager
icons/                     Vector source (icon.svg) + 16/32/48/128 px PNG icons
scripts/generate-icons.js  Pure-Node SDF + zlib PNG generator (zero dependencies)
tests/core.test.js         Node built-in test runner suite
```

---

## Permissions

| Permission | Why it's used |
| --- | --- |
| `storage` | Persist marks, settings, keybindings, and exclusion rules locally |
| `tabs` | Switch/manage tabs, detect open domains, and cycle tabs matching a mark's domain |
| `bookmarks` | Search bookmarks inside the Vomnibar (`b` / `B` / `o`) |
| `history` | Suggest visited pages inside the Vomnibar (`o` / `O`) |
| `sessions` | Restore the most recently closed tab (`X`) |
| `activeTab` | Inspect the active tab when interacting from the toolbar popup |
| `favicon` | Render cached site icons inside the Popup and Studio (with local monogram fallback) |

---

## License

Private repository — all rights reserved until a license is added.
