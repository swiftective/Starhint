/**
 * Starhint Core Logic Unit Tests (Node built-in test runner).
 * Exercises the exact shared modules loaded by the MV3 extension.
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const Constants = require('../shared/constants.js');
const DomainUtils = require('../shared/domain-utils.js');
const Defaults = require('../shared/defaults.js');
const Storage = require('../shared/storage.js');

test('normalizeHttpUrl allows valid http/https and blocks unsafe schemes', () => {
  assert.equal(DomainUtils.normalizeHttpUrl('https://github.com/org/repo'), 'https://github.com/org/repo');
  assert.equal(DomainUtils.normalizeHttpUrl('gitlab.com/foo', true), 'https://gitlab.com/foo');
  assert.equal(DomainUtils.normalizeHttpUrl('gitlab.com/foo', false), null);
  assert.equal(DomainUtils.normalizeHttpUrl('javascript:alert(1)', true), null);
  assert.equal(DomainUtils.normalizeHttpUrl('data:text/html,<script>1</script>', true), null);
  assert.equal(DomainUtils.normalizeHttpUrl('chrome://extensions', false), null);
  assert.equal(DomainUtils.normalizeHttpUrl('   ', true), null);
});

test('getDomainKey strips leading www while preserving subdomains and localhost ports', () => {
  assert.equal(DomainUtils.getDomainKey('https://www.github.com/explore'), 'github.com');
  assert.equal(DomainUtils.getDomainKey('https://github.com/explore'), 'github.com');
  assert.equal(DomainUtils.getDomainKey('https://gist.github.com/abc'), 'gist.github.com');
  assert.equal(DomainUtils.getDomainKey('https://old.reddit.com/r/rust'), 'old.reddit.com');
  assert.equal(DomainUtils.getDomainKey('https://docs.google.com/document/d/1'), 'docs.google.com');
  assert.equal(DomainUtils.getDomainKey('http://localhost:3000/app'), 'localhost:3000');
  assert.equal(DomainUtils.getDomainKey('http://localhost:5173/app'), 'localhost:5173');
});

test('upsertDomainEntry builds multi-domain rings and updates matching domain in place', () => {
  const first = DomainUtils.upsertDomainEntry(null, 'g', {
    url: 'https://www.github.com/explore',
    title: 'GitHub',
    scrollY: 120
  });
  assert.equal(first.action, 'created');
  assert.equal(first.ring.entries.length, 1);
  assert.equal(first.ring.entries[0].domain, 'github.com');
  assert.equal(first.ring.activeIndex, 0);

  const second = DomainUtils.upsertDomainEntry(first.ring, 'g', {
    url: 'https://gitlab.com/explore',
    title: 'GitLab',
    scrollY: 45
  });
  assert.equal(second.action, 'added');
  assert.equal(second.ring.entries.length, 2);
  assert.equal(second.ring.activeIndex, 1);

  const third = DomainUtils.upsertDomainEntry(second.ring, 'g', {
    url: 'https://github.com/notifications',
    title: 'Notifications',
    scrollY: 880
  });
  assert.equal(third.action, 'updated');
  assert.equal(third.ring.entries.length, 2);
  assert.equal(third.ring.activeIndex, 0);
  assert.equal(third.ring.entries[0].url, 'https://github.com/notifications');
  assert.equal(third.ring.entries[0].scrollY, 880);
  assert.equal(third.ring.entries[0].id, first.ring.entries[0].id);
});

test('getNextCycleIndex cycles from current domain and wraps around cleanly', () => {
  let ring = DomainUtils.upsertDomainEntry(null, 'g', { url: 'https://github.com/a' }).ring;
  ring = DomainUtils.upsertDomainEntry(ring, 'g', { url: 'https://gitlab.com/b' }).ring;
  ring = DomainUtils.upsertDomainEntry(ring, 'g', { url: 'https://codeberg.org/c' }).ring;

  // Currently on github.com (index 0) -> next should be gitlab.com (index 1)
  assert.equal(DomainUtils.getNextCycleIndex(ring, 'https://github.com/other/path', 1), 1);
  // Currently on codeberg.org (index 2) -> wraps to github.com (index 0)
  assert.equal(DomainUtils.getNextCycleIndex(ring, 'https://codeberg.org/x', 1), 0);
  // Backward from github.com (index 0) -> codeberg.org (index 2)
  assert.equal(DomainUtils.getNextCycleIndex(ring, 'https://github.com/x', -1), 2);
  // On unrelated site with activeIndex=2 -> steps to 0
  assert.equal(DomainUtils.getNextCycleIndex(ring, 'https://news.ycombinator.com/', 1), 0);

  // Single-domain ring always selects index 0
  const solo = DomainUtils.upsertDomainEntry(null, 's', { url: 'https://example.com' }).ring;
  assert.equal(DomainUtils.getNextCycleIndex(solo, 'https://other.org', 1), 0);
});

test('resolveEntryTargetUrl swaps only origin/domain when mirrorPath is enabled', () => {
  const entry = { url: 'https://simple.wikipedia.org/wiki/Main_Page' };
  assert.equal(
    DomainUtils.resolveEntryTargetUrl(entry, 'https://en.wikipedia.org/wiki/Star?lang=en#top', false),
    'https://simple.wikipedia.org/wiki/Main_Page'
  );
  assert.equal(
    DomainUtils.resolveEntryTargetUrl(entry, 'https://en.wikipedia.org/wiki/Star?lang=en#top', true),
    'https://simple.wikipedia.org/wiki/Star?lang=en#top'
  );
  // Non-HTTP current page gracefully falls back to saved entry URL
  assert.equal(
    DomainUtils.resolveEntryTargetUrl(entry, 'chrome://newtab/', true),
    'https://simple.wikipedia.org/wiki/Main_Page'
  );
});

test('moveRingEntry preserves active entry ID after reorder', () => {
  let ring = DomainUtils.upsertDomainEntry(null, 'd', { url: 'https://a.example' }).ring;
  ring = DomainUtils.upsertDomainEntry(ring, 'd', { url: 'https://b.example' }).ring;
  ring = DomainUtils.upsertDomainEntry(ring, 'd', { url: 'https://c.example' }).ring;
  ring.activeIndex = 2; // c.example is active
  const activeId = ring.entries[2].id;

  const moved = DomainUtils.moveRingEntry(ring, 2, 0);
  assert.equal(moved.entries[0].id, activeId);
  assert.equal(moved.activeIndex, 0);
  assert.equal(moved.entries[0].domain, 'c.example');
});

test('removeRingEntry deletes domain and returns null when empty', () => {
  let ring = DomainUtils.upsertDomainEntry(null, 'x', { url: 'https://one.example' }).ring;
  ring = DomainUtils.upsertDomainEntry(ring, 'x', { url: 'https://two.example' }).ring;
  const shrunk = DomainUtils.removeRingEntry(ring, 'two.example');
  assert.equal(shrunk.entries.length, 1);
  assert.equal(shrunk.activeIndex, 0);
  assert.equal(DomainUtils.removeRingEntry(shrunk, 'one.example'), null);
});

test('getParentUrl handles hashes, queries, nested paths, and root', () => {
  assert.equal(
    DomainUtils.getParentUrl('https://github.com/org/repo/issues#comment-1', false),
    'https://github.com/org/repo/issues'
  );
  assert.equal(
    DomainUtils.getParentUrl('https://github.com/org/repo/issues?page=2', false),
    'https://github.com/org/repo/issues'
  );
  assert.equal(
    DomainUtils.getParentUrl('https://github.com/org/repo/issues', false),
    'https://github.com/org/repo/'
  );
  assert.equal(
    DomainUtils.getParentUrl('https://github.com/org/repo/issues?page=2', true),
    'https://github.com/'
  );
});

test('isUrlExcluded supports bare domains and wildcard patterns', () => {
  const rules = ['mail.google.com', '*.figma.com/*', 'https://internal.example.org/*'];
  assert.equal(DomainUtils.isUrlExcluded('https://mail.google.com/mail/u/0/', rules), true);
  assert.equal(DomainUtils.isUrlExcluded('https://www.figma.com/file/123', rules), true);
  assert.equal(DomainUtils.isUrlExcluded('https://internal.example.org/dash', rules), true);
  assert.equal(DomainUtils.isUrlExcluded('https://github.com/explore', rules), false);
});

test('generateHintCodes returns unique strictly prefix-free codes for 1..260 items', () => {
  for (const count of [1, 2, 10, 14, 15, 42, 120, 260]) {
    const codes = DomainUtils.generateHintCodes(count, 'sadfjklewcmpgh');
    assert.equal(codes.length, count, `expected ${count} codes`);
    assert.equal(new Set(codes).size, count, `expected unique codes for ${count}`);
    for (let i = 0; i < codes.length; i += 1) {
      for (let j = i + 1; j < codes.length; j += 1) {
        assert.equal(
          codes[j].startsWith(codes[i]),
          false,
          `code ${codes[i]} is a prefix of ${codes[j]} at count=${count}`
        );
      }
    }
  }
});

test('resolveVomnibarInput distinguishes direct URLs, localhost, and searches', () => {
  const tmpl = 'https://duckduckgo.com/?q=%s';
  assert.equal(DomainUtils.resolveVomnibarInput('github.com/rust-lang', tmpl), 'https://github.com/rust-lang');
  assert.equal(DomainUtils.resolveVomnibarInput('localhost:5173/test', tmpl), 'http://localhost:5173/test');
  assert.equal(DomainUtils.resolveVomnibarInput('http://localhost:3000', tmpl), 'http://localhost:3000/');
  assert.equal(DomainUtils.resolveVomnibarInput('mv3 web extension', tmpl), 'https://duckduckgo.com/?q=mv3%20web%20extension');
});

test('parseImportPayload validates schema, rejects bad URLs/JSON, and round-trips exports', () => {
  const examples = Defaults.createExampleRings();
  const payload = Storage.buildExportPayload(examples, Defaults.DEFAULT_SETTINGS, true);
  const parsed = Storage.parseImportPayload(JSON.stringify(payload));
  assert.equal(parsed.ok, true);
  assert.equal(parsed.ringCount, 3);
  assert.equal(parsed.entryCount, 8);
  assert.equal(parsed.settings.cycleMode, 'preview');

  assert.equal(Storage.parseImportPayload('{not json').ok, false);
  assert.equal(Storage.parseImportPayload('{"foo": 1}').ok, false);

  // Entries with unsafe schemes are stripped cleanly
  const dirty = Storage.parseImportPayload({
    marks: {
      a: {
        entries: [
          { url: 'javascript:alert(1)' },
          { url: 'https://valid.example/path' }
        ]
      }
    }
  });
  assert.equal(dirty.ok, true);
  assert.equal(dirty.entryCount, 1);
  assert.equal(dirty.marks.a.entries[0].domain, 'valid.example');
});

test('isFastJkChord enforces enabled toggle, speed window, key, and target checks', () => {
  const pending = { time: 1000 };
  assert.equal(DomainUtils.isFastJkChord(pending, 'k', 1120, 220, true, true), true);
  assert.equal(DomainUtils.isFastJkChord(pending, 'k', 1220, 220, true, true), true);
  assert.equal(DomainUtils.isFastJkChord(pending, 'k', 1221, 220, true, true), false);
  assert.equal(DomainUtils.isFastJkChord(pending, 'k', 1100, 220, false, true), false);
  assert.equal(DomainUtils.isFastJkChord(pending, 'k', 1100, 220, true, false), false);
  assert.equal(DomainUtils.isFastJkChord(pending, 'l', 1100, 220, true, true), false);
  assert.equal(DomainUtils.isFastJkChord(null, 'k', 1100, 220, true, true), false);

  const merged = Defaults.mergeSettings({ jkExitInsert: false, jkExitTimeoutMs: 50 });
  assert.equal(merged.jkExitInsert, false);
  assert.equal(merged.jkExitTimeoutMs, 100);
  assert.equal(Defaults.mergeSettings({}).jkExitInsert, true);
  assert.equal(Defaults.mergeSettings({}).jkExitTimeoutMs, 220);
});

test('isCtrlBracketExit matches Ctrl+[ without extra modifiers', () => {
  assert.equal(DomainUtils.isCtrlBracketExit({ ctrlKey: true, key: '[', code: 'BracketLeft' }), true);
  assert.equal(DomainUtils.isCtrlBracketExit({ ctrlKey: true, key: 'Dead', code: 'BracketLeft' }), true);
  assert.equal(DomainUtils.isCtrlBracketExit({ ctrlKey: true, shiftKey: true, key: '{', code: 'BracketLeft' }), false);
  assert.equal(DomainUtils.isCtrlBracketExit({ ctrlKey: true, altKey: true, key: '[', code: 'BracketLeft' }), false);
  assert.equal(DomainUtils.isCtrlBracketExit({ ctrlKey: false, key: '[', code: 'BracketLeft' }), false);
  assert.equal(DomainUtils.isCtrlBracketExit({ ctrlKey: true, key: ']', code: 'BracketRight' }), false);
});

test('isAltAExit matches Alt+a without extra modifiers', () => {
  assert.equal(DomainUtils.isAltAExit({ altKey: true, key: 'a', code: 'KeyA' }), true);
  assert.equal(DomainUtils.isAltAExit({ altKey: true, key: 'A', code: 'KeyA' }), true);
  assert.equal(DomainUtils.isAltAExit({ altKey: true, key: 'å', code: 'KeyA' }), true);
  assert.equal(DomainUtils.isAltAExit({ altKey: true, shiftKey: true, key: 'A', code: 'KeyA' }), false);
  assert.equal(DomainUtils.isAltAExit({ altKey: true, ctrlKey: true, key: 'a', code: 'KeyA' }), false);
  assert.equal(DomainUtils.isAltAExit({ altKey: false, key: 'a', code: 'KeyA' }), false);
  assert.equal(DomainUtils.isAltAExit({ altKey: true, key: 's', code: 'KeyS' }), false);
});

test('pickNextDomainTab cycles across matching-domain tabs deterministically', () => {
  const tabs = [
    { id: 10, windowId: 1, index: 0, url: 'https://news.ycombinator.com/' },
    { id: 11, windowId: 1, index: 1, url: 'https://www.github.com/facebook/react' },
    { id: 12, windowId: 1, index: 2, url: 'https://youtube.com/' },
    { id: 13, windowId: 1, index: 3, url: 'https://github.com/rust-lang/rust' },
    { id: 20, windowId: 2, index: 0, url: 'https://github.com/torvalds/linux' }
  ];

  // From unrelated tab -> jumps to first matching tab
  assert.equal(DomainUtils.pickNextDomainTab(tabs, 10, 'github.com').id, 11);
  // From 1st matching tab -> 2nd matching tab
  assert.equal(DomainUtils.pickNextDomainTab(tabs, 11, 'github.com').id, 13);
  // From 2nd matching tab -> 3rd matching tab (other window)
  assert.equal(DomainUtils.pickNextDomainTab(tabs, 13, 'github.com').id, 20);
  // From last matching tab -> wraps back to 1st
  assert.equal(DomainUtils.pickNextDomainTab(tabs, 20, 'github.com').id, 11);
  // Single matching tab -> returns that tab
  assert.equal(DomainUtils.pickNextDomainTab(tabs, 10, 'youtube.com').id, 12);
  // No matching tab -> null
  assert.equal(DomainUtils.pickNextDomainTab(tabs, 10, 'gitlab.com'), null);
});

test('manifest.json references existing files and valid MV3 structure', () => {
  const rootDir = path.join(__dirname, '..');
  const manifest = JSON.parse(fs.readFileSync(path.join(rootDir, 'manifest.json'), 'utf8'));
  assert.equal(manifest.manifest_version, 3);
  assert.ok(fs.existsSync(path.join(rootDir, manifest.background.service_worker)));
  assert.ok(fs.existsSync(path.join(rootDir, manifest.action.default_popup)));
  assert.ok(fs.existsSync(path.join(rootDir, manifest.options_page)));
  for (const iconPath of Object.values(manifest.icons)) {
    assert.ok(fs.existsSync(path.join(rootDir, iconPath)), `missing icon ${iconPath}`);
  }
  for (const scriptPath of manifest.content_scripts[0].js) {
    assert.ok(fs.existsSync(path.join(rootDir, scriptPath)), `missing content script ${scriptPath}`);
  }
  // Every default command binding ID must exist in defaults
  const defaultSettings = Defaults.mergeSettings({});
  for (const cmd of Constants.COMMAND_CATALOG) {
    assert.equal(typeof defaultSettings.keybindings[cmd.id], 'string');
  }
});
