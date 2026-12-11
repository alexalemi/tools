import {
  basicSetup, EditorState, Compartment, StateEffect, StateField, Prec, EditorView, Decoration, WidgetType, keymap,
  StreamLanguage, HighlightStyle, syntaxHighlighting, clojure, tags, vim, Vim, getCM, MarkdownIt, acceptCompletion, indentMore, indentLess, parinfer,
} from './lib.js';
import { read, rootAt, formAt, atomAt, defName, cells } from './forms.js';

const $ = id => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const prefs = localStorage;
const AOC = prefs['lunapad:aoc-relay'] || 'https://aoc-input.alexalemi.workers.dev';
const modal = matchMedia('(max-width: 64rem), (any-pointer: coarse)'); // one view at a time
const REPO = { repo: 'alexalemi/advent', branch: 'main', dir: '2026/lunula' };
let note = '';
function say(s) { note = s; $('status').textContent = s; }

// ---------- Files: {text, at, base?} by name in IndexedDB. base: the text last pulled from GitHub. ----------
const idb = await new Promise((ok, err) => {
  const r = indexedDB.open('lunapad', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('files');
  r.onsuccess = () => ok(r.result);
  r.onerror = () => err(r.error);
});
function db(mode, fn) {
  return new Promise((ok, err) => {
    const tx = idb.transaction('files', mode), req = fn(tx.objectStore('files'));
    tx.oncomplete = () => ok(req?.result);
    tx.onerror = tx.onabort = () => err(tx.error);
  });
}
const files = new Map();
{
  const [keys, vals] = await Promise.all([db('readonly', s => s.getAllKeys()), db('readonly', s => s.getAll())]);
  keys.forEach((k, i) => files.set(k, vals[i]));
}
const bus = new BroadcastChannel('lunapad');
async function put(name, text, extra = {}) {
  const f = { ...files.get(name), text, at: Date.now(), ...extra };
  files.set(name, f);
  try { await db('readwrite', s => s.put(f, name)); bus.postMessage({ name, f }); } catch (e) { console.error(e); say('could not save!'); }
}
const isInput = n => n.startsWith('input/'), isPuzzle = n => n.startsWith('puzzle/');
bus.onmessage = ({ data: { name, f } }) => { // another tab saved a file
  if (f) files.set(name, f); else files.delete(name);
  if (f && name === current && !saveTimer && f.text !== text()) load(f.text);
};
navigator.storage?.persist?.();

// ---------- Lunula ----------
let worker = null, seq = 0;
const waiting = new Map();
const q = s => '"' + s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n').replace(/\r/g, '\\r').replace(/\t/g, '\\t') + '"';
const spit = (name, text) => `(*spit* ${q('/' + name)} ${q(text)})`;
function send(src) {
  if (!worker) boot();
  return new Promise(ok => { waiting.set(++seq, ok); worker.postMessage({ id: seq, src }); busy(); });
}
function boot() {
  const w = worker = new Worker('worker.js');
  w.onmessage = ({ data }) => {
    if (w !== worker) return;
    const ok = waiting.get(data.id);
    waiting.delete(data.id);
    if (data.trap) restart('Lunula crashed, so it was restarted');
    busy();
    ok?.(data);
  };
  w.onerror = e => { e.preventDefault(); restart('Lunula could not start: ' + (e.message || 'reload the page')); };
  send('(try (*mkdir* "/input") (catch e nil))');
  for (const [n, f] of files) if (n !== current && !isPuzzle(n)) send(spit(n, f.text)); // what the code can read and import
}
let busyTimer;
function busy() {
  clearTimeout(busyTimer);
  if (!waiting.size) { $('stop').hidden = true; return; }
  busyTimer = setTimeout(() => { $('stop').hidden = false; }, 400);
}
function restart(why = 'restarted') {
  worker?.terminate();
  worker = null;
  const ws = [...waiting.values()];
  waiting.clear();
  ran = [];
  for (const ok of ws) ok({ out: [], r: '!stopped', gone: true });
  busy();
  say(why);
}

// ---------- Showing values ----------
const esc = s => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const unq = s => s.slice(1, -1).replace(/\\(.)/gs, (_, c) => ({ n: '\n', t: '\t', r: '\r', 0: '\0' })[c] ?? c);
// #html "..." as HTML and a vector of maps with the same keys as a table, as the notebook does; else the text
function valueHTML(r) {
  const html = /^#html ("(?:[^"\\]|\\.)*")$/s.exec(r);
  if (html) return `<div class="html">${unq(html[1])}</div>`;
  if (r.startsWith('[{') && r.length < 200000) {
    const v = read(r)[0], src = f => r.slice(f.from, f.to);
    const rows = v.kids.map(m => r[m.at] === '{' && m.from === m.at && new Map(m.kids.flatMap((k, i) => i % 2 ? [] : [[src(k), src(m.kids[i + 1])]])));
    const keys = rows[0] && [...rows[0].keys()];
    if (keys?.length && keys.every(k => /^[:"]/.test(k)) && rows.every(m => m && m.size === keys.length && keys.every(k => m.has(k)))) {
      const cell = x => esc(x[0] === '"' ? unq(x) : x);
      return `<div class="tbl"><table><tr>${keys.map(k => `<th>${cell(k.replace(/^:/, ''))}</th>`).join('')}</tr>${rows.map(m => `<tr>${keys.map(k => `<td>${cell(m.get(k))}</td>`).join('')}</tr>`).join('')}</table></div>`;
    }
  }
  return `<pre>${esc(r.length > 20000 ? r.slice(0, 20000) + ' …' : r)}</pre>`;
}
function resultHTML({ out, r }, { quiet = false, test = false } = {}) {
  const printed = out.length ? `<pre class="p">${esc(out.join('\n'))}</pre>` : '';
  if (r[0] === '!') return printed + `<pre class="e">${esc(r.slice(1))}</pre>`;
  if (test && r === 'nil') return printed + '<pre class="ok">✓ passed</pre>';
  return printed + (quiet || r === 'nil' ? '' : valueHTML(r));
}
// a lone (def name ...) shows the value it gave name
const withDef = src => { const d = defName(src); return d && read(src).length === 1 ? `${src}\n${d}` : src; };

// ---------- Editor ----------
const setInline = StateEffect.define(), clearInline = StateEffect.define();
class Inline extends WidgetType {
  constructor(s, bad) { super(); this.s = s; this.bad = bad; }
  eq(o) { return o.s === this.s && o.bad === this.bad; }
  toDOM() { return el('span', { className: 'inline' + (this.bad ? ' bad' : ''), textContent: this.s }); }
}
const inline = StateField.define({
  create: () => Decoration.none,
  update(d, tr) {
    d = tr.docChanged ? Decoration.none : d;
    for (const e of tr.effects) {
      if (e.is(clearInline)) d = Decoration.none;
      if (e.is(setInline)) {
        const { from, to, s, bad } = e.value, end = tr.state.doc.lineAt(to).to;
        d = d.update({ filter: (a, b) => b <= from || a > end, add: [
          ...(to > from ? [Decoration.mark({ class: 'flash' }).range(from, to)] : []),
          Decoration.widget({ widget: new Inline(s, bad), side: 1 }).range(end),
        ], sort: true });
      }
    }
    return d;
  },
  provide: f => EditorView.decorations.from(f),
});
const vimC = new Compartment();
const highlight = HighlightStyle.define([
  { tag: tags.comment, color: 'var(--muted)', fontStyle: 'italic' }, { tag: tags.string, color: 'var(--str)' },
  { tag: [tags.number, tags.atom, tags.bool], color: 'var(--num)' }, { tag: tags.keyword, fontWeight: 'bold' },
  { tag: [tags.definition(tags.variableName), tags.standard(tags.variableName)], color: 'var(--blue)' },
]);
let current = null, view, saveTimer = null;
const text = () => view.state.doc.toString();
const head = () => view.state.selection.main.head;
async function save() {
  clearTimeout(saveTimer);
  saveTimer = null;
  if (current) await put(current, text());
}
// A phone can send a key as text to put in place of the selection. Outside insert mode, only vim changes the text.
// Such a key goes to vim, unless vim has just had it as a key.
let byKey = false, lastKey = { key: '', at: 0 };
const onlyVim = EditorView.inputHandler.of((v, _from, _to, t) => {
  const cm = getCM(v), s = cm?.state.vim;
  if (!s || s.insertMode) return false;
  if (t.length === 1 && t !== '\n' && !(lastKey.key === t && Date.now() - lastKey.at < 100)) setTimeout(() => Vim.handleKey(cm, t, 'user'));
  return true;
});
// A phone's browser can also drop or change its own selection at any time, which would end visual mode. What was
// selected with keys changes only with keys, until the screen is touched.
addEventListener('keydown', e => { byKey = true; lastKey = { key: e.key, at: Date.now() }; }, true);
for (const t of ['pointerdown', 'touchstart']) addEventListener(t, () => { byKey = false; }, true);
const keepVisual = EditorState.transactionFilter.of(tr => byKey && !tr.docChanged && tr.isUserEvent('select') && getCM(view)?.state.vim?.visualMode ? [] : tr);

// ---------- Parinfer ----------
// Each edit also moves the close-parens to match the indentation, as part of the same undo step. It keeps out of a file
// whose indentation and parens already disagree, since it would change what the code means.
const parOn = () => prefs['lunapad:parinfer'] !== 'off' && /\.lun$/.test(current || '');
const cursorOf = st => { const h = st.selection.main.head, l = st.doc.lineAt(h); return { cursorLine: l.number - 1, cursorX: h - l.from }; };
let parDoc = null; // the text as Parinfer last left it
let parPending = false; // parens by the cursor wait until it leaves the line
function lineEdits(doc, t) {
  const out = [], lines = t.split('\n');
  if (lines.length !== doc.lines) return out;
  for (let i = 1; i <= doc.lines; i++) {
    const { from, text: a } = doc.line(i), b = lines[i - 1];
    if (a === b) continue;
    let p = 0, e = 0;
    while (p < a.length && p < b.length && a[p] === b[p]) p++;
    while (e < a.length - p && e < b.length - p && a[a.length - 1 - e] === b[b.length - 1 - e]) e++;
    out.push({ from: from + p, to: from + a.length - e, insert: b.slice(p, b.length - e) });
  }
  return out;
}
const parFilter = EditorState.transactionFilter.of(tr => {
  if (!tr.docChanged || !parOn() || tr.isUserEvent('undo') || tr.isUserEvent('redo') || tr.isUserEvent('parinfer')) return tr;
  parPending = true;
  if (view.composing) return tr;
  const was = tr.startState, old = was.doc.toString(), before = !parDoc?.eq(was.doc) && parinfer.indentMode(old, cursorOf(was));
  if (before.success && before.text !== old) { setTimeout(() => say('Parinfer is paused: ,= fixes the indentation')); return tr; }
  const st = tr.state, c0 = cursorOf(was), changes = [];
  tr.changes.iterChanges((fa, ta, _fb, _tb, ins) => {
    const l = was.doc.lineAt(fa);
    changes.push({ lineNo: l.number - 1, x: fa - l.from, oldText: was.sliceDoc(fa, ta), newText: ins.toString() });
  });
  const opts = { ...cursorOf(st), prevCursorLine: c0.cursorLine, prevCursorX: c0.cursorX };
  const r = changes.length === 1 ? parinfer.smartMode(st.doc.toString(), { ...opts, changes }) : parinfer.indentMode(st.doc.toString(), cursorOf(st));
  const edits = r.success ? lineEdits(st.doc, r.text) : [];
  parDoc = st.changes(edits).apply(st.doc);
  if (!edits.length) return tr;
  const spec = { changes: edits, sequential: true };
  if (st.selection.ranges.length === 1 && st.selection.main.empty && r.cursorX !== undefined) {
    const l = parDoc.line(r.cursorLine + 1);
    spec.selection = { anchor: Math.min(l.to, l.from + r.cursorX) };
  }
  return [tr, spec];
});
function parSettle(u) {
  if (!parPending || u.docChanged || !u.selectionSet || !parOn()) return;
  const a = cursorOf(u.startState).cursorLine, b = cursorOf(u.state).cursorLine;
  if (a === b) return;
  parPending = false;
  setTimeout(() => {
    const st = view.state, t = st.doc.toString();
    if (st.doc !== u.state.doc || view.composing) return;
    // only what the cursor was holding back: if the file was out of step before that, leave it
    if (!parDoc?.eq(st.doc)) return;
    const r = parinfer.indentMode(t, cursorOf(st)), changes = r.success ? lineEdits(st.doc, r.text) : [];
    if (changes.length) view.dispatch({ changes, userEvent: 'parinfer' });
    parDoc = view.state.doc;
  });
}
function fixIndent() {
  const r = parinfer.parenMode(text()), changes = r.success ? lineEdits(view.state.doc, r.text) : [];
  if (changes.length) view.dispatch({ changes, userEvent: 'parinfer' });
  say(!r.success ? `line ${r.error.lineNo + 1}: ${r.error.message}` : changes.length ? `fixed ${changes.length} line${changes.length > 1 ? 's' : ''}` : 'the indentation is fine');
}

// Tab never leaves the editor. It takes a completion or indents; in vim's normal mode it does nothing.
const typing = v => { const s = getCM(v)?.state.vim; return !s || s.insertMode || s.visualMode; };
function tab(v) {
  if (!typing(v) || acceptCompletion(v)) return true;
  if (v.state.selection.ranges.some(r => !r.empty)) return indentMore(v);
  v.dispatch(v.state.replaceSelection('  '), { scrollIntoView: true, userEvent: 'input' });
  return true;
}
const extensions = () => [
  vimC.of(prefs['lunapad:vim'] === 'off' ? [] : vim({ status: true })),
  Prec.high(keymap.of([
    { key: 'Tab', run: tab, shift: v => { if (typing(v)) indentLess(v); return true; } },
    { key: 'Mod-Enter', run: () => { evalRoot(); return true; } },
    { key: 'Mod-s', run: () => { runAll(); return true; } },
  ])),
  onlyVim, keepVisual, parFilter, EditorState.languageData.of(() => [{ closeBrackets: { brackets: parOn() ? ['"'] : ['(', '[', '{', '"'] } }]),
  basicSetup, StreamLanguage.define(clojure), syntaxHighlighting(highlight), inline, EditorView.lineWrapping,
  EditorView.contentAttributes.of({ autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', 'aria-label': 'Code' }),
  EditorView.updateListener.of(u => {
    if (u.docChanged) { clearTimeout(saveTimer); saveTimer = setTimeout(save, 300); markStale(); }
    parSettle(u);
    if (u.selectionSet && document.body.dataset.view === 'both') markHere(head());
  }),
];
function load(t) { parPending = false; parDoc = null; view.setState(EditorState.create({ doc: t, extensions: extensions() })); }
view = new EditorView({ parent: $('ed') });
view.dom.addEventListener('keydown', e => { if (e.key === 'Tab') view.setTabFocusMode(false); }, true); // or Tab soon after Esc would leave
addEventListener('pagehide', () => saveTimer && save());
document.addEventListener('visibilitychange', () => document.hidden && saveTimer && save());

async function evalRange(f, src = text().slice(f.from, f.to)) {
  const name = defName(src), doc = view.state.doc;
  const res = await send(withDef(src));
  if (res.gone) return;
  const bad = res.r[0] === '!';
  const line = bad ? res.r.slice(1).split('\n')[0] : res.r === 'nil' && /^\(test\s/.test(src) ? '✓' : res.r;
  const short = line.replace(/\s+/g, ' ');
  if (view.state.doc === doc) view.dispatch({ effects: setInline.of({ from: f.from, to: f.to, s: short.length > 120 ? short.slice(0, 120) + '…' : short, bad }) });
  // what does not fit on the line goes below
  const full = resultHTML(res, { test: /^\(test\s/.test(src) });
  $('res').hidden = !(bad || res.out.length || res.r.length > 60 || res.r.startsWith('#html'));
  $('res').innerHTML = `<div class="o">${full}</div>`;
  if (name) say('');
}
const evalAt = pick => { const f = pick(text(), head()); if (f) evalRange(f); };
const evalForm = () => evalAt(formAt), evalRoot = () => evalAt(rootAt), evalWord = () => evalAt(atomAt);
function evalSelection() {
  const { from, to } = view.state.selection.main;
  if (to > from) evalRange({ from, to });
}
function clearResults() { view.dispatch({ effects: clearInline.of(null) }); $('res').hidden = true; }

// ---------- Notebook ----------
// ran: [{src, res}] for the code cells run so far in this Lunula. A cell runs again if it or any before it changed.
let ran = [], running = null, again = false, here = 0;
const md = new MarkdownIt({ linkify: true, typographer: false });
function markStale() { for (const c of document.querySelectorAll('#page .cell')) c.classList.add('stale'); }
function runAll() {
  save();
  if (running) { again = true; return running; }
  running = (async () => { do { again = false; await runOnce(); } while (again); running = null; })();
  return running;
}
async function runOnce() {
  const name = current, t0 = performance.now(), blocks = cells(text());
  clearResults();
  const code = blocks.filter(b => b.kind === 'code');
  let same = 0;
  while (same < code.length && ran[same]?.src === code[same].src) same++;
  ran.length = same;
  const done = new Map(code.slice(0, same).map((b, i) => [b, ran[i].res]));
  const nodes = blocks.map(b => {
    const n = el('div', { className: 'block ' + (b.kind === 'prose' ? 'prose' : 'cell') });
    n.dataset.from = b.from;
    if (b.kind === 'prose') { n.innerHTML = md.render(b.text); return n; }
    const pre = el('pre', { className: 'src', textContent: b.src });
    n.append(b.flags.includes('hide-code') ? el('details', {}, el('summary', { textContent: 'Code' }), pre) : pre, el('div', { className: 'o' }));
    if (done.has(b)) paint(n, b, done.get(b)); else n.classList.add('busy');
    return n;
  });
  const top = $('out').scrollTop;
  $('page').replaceChildren(...nodes);
  if (!nodes.length) $('page').append(el('p', { className: 'muted', textContent: 'Nothing here yet. Lines that start with ;; become prose, and each form becomes a cell.' }));
  $('out').scrollTop = top;
  markHere(head());
  let bad = 0;
  for (const [i, b] of blocks.entries()) {
    if (b.kind !== 'code') continue;
    let res = done.get(b);
    if (!res) {
      say('running…');
      res = await send(b.forms.length === 1 ? withDef(b.src) : b.src);
      if (name !== current) return;
      paint(nodes[i], b, res);
      if (res.gone) { for (const n of nodes) n.classList.remove('busy'); return; }
      ran.push({ src: b.src, res });
      if (again) return; // edited meanwhile: start over from what changed
    }
    if (res.r[0] === '!') bad++;
  }
  const secs = ((performance.now() - t0) / 1000).toFixed(1);
  say(bad ? `${bad} cell${bad > 1 ? 's' : ''} failed` : `ran in ${secs} s`);
}
function paint(n, b, res) {
  n.classList.remove('busy', 'stale');
  n.querySelector('.o').innerHTML = b.flags.includes('hide-result') ? '' : resultHTML(res, { quiet: b.quiet, test: /^\(test\s/.test(b.src) });
}
const blockNodes = () => [...document.querySelectorAll('#page .block')];
function select(i, scroll = true) {
  const ns = blockNodes();
  if (!ns.length) return;
  here = Math.max(0, Math.min(i, ns.length - 1));
  ns.forEach((n, k) => n.classList.toggle('here', k === here));
  if (scroll) ns[here].scrollIntoView({ block: 'nearest' });
}
function markHere(pos) { select(blockNodes().findLastIndex(n => Number(n.dataset.from) <= pos)); }
function editHere() {
  const n = blockNodes()[here];
  if (n) {
    const pos = Math.min(Number(n.dataset.from), view.state.doc.length);
    const inside = head() >= pos && head() < Number(blockNodes()[here + 1]?.dataset.from ?? Infinity);
    if (!inside) view.dispatch({ selection: { anchor: pos } });
  }
  setView(document.body.dataset.view === 'both' ? 'both' : 'code');
  view.dispatch({ effects: EditorView.scrollIntoView(head(), { y: 'center' }) });
}
$('out').addEventListener('keydown', e => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const go = { j: () => select(here + 1), k: () => select(here - 1), G: () => select(1e9), g: () => select(0), r: () => { ran = []; restart(''); runAll(); }, i: editHere, Enter: editHere, Escape: editHere }[e.key];
  if (go && !(e.key === 'Enter' && e.target.closest('summary, a'))) { e.preventDefault(); go(); }
});
$('page').addEventListener('click', e => { const i = blockNodes().indexOf(e.target.closest('.block')); if (i >= 0) select(i, false); });
$('page').addEventListener('dblclick', e => { if (e.target.closest('.src, .prose')) editHere(); });

// ---------- Views ----------
function setView(v) {
  if (modal.matches && v === 'both') v = 'code';
  document.body.dataset.view = v;
  prefs['lunapad:view'] = v;
  $('flip').textContent = v === 'nb' ? 'code' : 'notebook';
  for (const b of document.querySelectorAll('[data-set-view]')) b.ariaPressed = String(b.dataset.setView === v);
  if (v === 'nb') { $('out').focus(); markHere(head()); } else { view.requestMeasure(); view.focus(); }
  if (v !== 'code') runAll();
}
function flip() {
  if (document.body.dataset.view === 'nb') editHere();
  else if (document.body.dataset.view === 'both') { if ($('out').contains(document.activeElement)) editHere(); else { runAll(); $('out').focus(); } }
  else setView('nb');
}
modal.onchange = () => { if (modal.matches && document.body.dataset.view === 'both') setView('code'); };
$('flip').onclick = () => flip();
for (const b of document.querySelectorAll('[data-set-view]')) b.onclick = () => setView(b.dataset.setView);
addEventListener('keydown', e => {
  if (!(e.metaKey || e.ctrlKey)) return;
  if (e.key === ';') { e.preventDefault(); flip(); }
  if (e.key === 's' && !e.defaultPrevented) { e.preventDefault(); runAll(); }
});

// ---------- Vim ----------
Vim.defineEx('write', 'w', () => { runAll(); });
Vim.defineEx('edit', 'e', (_cm, p) => { setTimeout(() => { if (p.args?.[0]) openFile(p.args[0]); else showFiles(); }); }); // once vim is done with this editor state
Vim.unmap(','); // it would run before ,ee could be typed
const keys = { ee: evalForm, er: evalRoot, ew: evalWord, eb: runAll, ec: clearResults, nn: flip, rr: () => restart(), ff: showFiles, gi: () => getInput(), pp: () => showPuzzle(), '=': fixIndent, gp: () => push(), gl: () => pull() };
for (const [k, fn] of Object.entries({ ...keys, E: evalSelection })) {
  Vim.defineAction('luna-' + k, () => fn());
  for (const leader of [',', '\\']) Vim.mapCommand(leader + k, 'action', 'luna-' + k, {}, { context: k === 'E' ? 'visual' : 'normal' });
}

// ---------- Opening files ----------
const okName = n => /^[\w.-]+(\/[\w.-]+)*$/.test(n) && !n.includes('..');
const day = () => /\d+/.exec(current || '')?.[0] ?? '';
async function openFile(name) {
  if (!/\.\w+$/.test(name)) name += '.lun';
  if (!okName(name)) { say('names can have letters, digits, . - _ and /'); return; }
  if (saveTimer) await save();
  if (!files.has(name)) {
    const n = /^p(\d+)\.lun$/.exec(name)?.[1];
    await put(name, n ? `;; # Advent of Code 2026 - Day ${Number(n)}\n\n(def data-string (*slurp* "../input/${n}.txt")) ;\n\n` : '');
  }
  current = name;
  prefs['lunapad:file'] = name;
  restart('');
  load(files.get(name).text);
  $('title').textContent = document.title = name;
  $('page').replaceChildren();
  $('res').hidden = true;
  setView(document.body.dataset.view);
  if (prefs['lunapad:aoc'] && /^p\d+\.lun$/.test(name) && !(files.has(`input/${day()}.txt`) && files.has(`puzzle/${day()}.html`))) getInput();
}
function showFiles() {
  $('fileList').replaceChildren(...[...files.keys()].sort().map(n => {
    const a = el('button', { type: 'button', className: 'name', textContent: n }), x = el('button', { type: 'button', className: 'rm', textContent: 'delete' });
    if (n === current) { a.setAttribute('aria-current', 'page'); x.hidden = true; }
    a.onclick = () => { $('filesDlg').close(); if (isInput(n)) editInput(n); else if (isPuzzle(n)) showPuzzle(/\d+/.exec(n)[0]); else openFile(n); };
    let armed = false;
    x.onclick = async () => {
      if (!armed) { armed = true; x.textContent = 'really?'; setTimeout(() => { armed = false; x.textContent = 'delete'; }, 3000); return; }
      files.delete(n);
      await db('readwrite', s => s.delete(n));
      bus.postMessage({ name: n });
      showFiles();
    };
    return el('li', {}, a, x);
  }));
  if (!$('filesDlg').open) $('filesDlg').showModal();
}
$('files').onclick = showFiles;
$('newForm').onsubmit = e => { e.preventDefault(); const n = $('newName').value.trim(); if (n) { $('filesDlg').close(); $('newName').value = ''; openFile(n); } };

// ---------- Menu ----------
function editInput(name = `input/${day() || '01'}.txt`) {
  $('inputName').value = name.replace(/^input\//, '');
  $('inputText').value = files.get(name)?.text ?? '';
  showPath();
  $('inputDlg').showModal();
  $('inputText').focus();
}
const showPath = () => { $('inputPath').textContent = `(*slurp* "../input/${$('inputName').value}")`; };
$('inputName').oninput = showPath;
$('inputDlg').onclose = async () => {
  const n = 'input/' + $('inputName').value.trim();
  if ($('inputDlg').returnValue !== 'save') return;
  $('inputDlg').returnValue = '';
  if (!okName(n)) { say('that is not a name for an input'); return; }
  await put(n, $('inputText').value);
  restart('input saved');
};
// Inputs never change, so each is fetched once and kept. A puzzle changes once, when part two opens.
async function aoc(path) {
  let r;
  try { r = await fetch(`${AOC}/${REPO.dir.split('/')[0]}/${path}`, { headers: { Authorization: 'Bearer ' + prefs['lunapad:aoc'] } }); } catch { throw new Error(navigator.onLine ? 'could not reach the relay' : 'you are offline'); }
  const t = await r.text();
  if (!r.ok) throw Object.assign(new Error(t.slice(0, 80)), { status: r.status });
  return t;
}
async function getDay(d, again = false) { // -> the names of what was new
  const input = `input/${d}.txt`, puzzle = `puzzle/${d}.html`, got = [];
  if (!files.has(input)) { await put(input, await aoc(Number(d))); got.push(input); }
  if (again || !files.has(puzzle)) {
    const t = await aoc(Number(d) + '/puzzle');
    if (t !== files.get(puzzle)?.text) { await put(puzzle, t); got.push(puzzle); }
  }
  return got;
}
const parts = d => files.get(`puzzle/${d}.html`)?.text.split('<article').length - 1 || 0;
async function getInput(again = false) {
  const d = day(), n = Number(d), file = current;
  if (!(n >= 1 && n <= 25)) { say('open a day first, such as p09.lun'); return; }
  if (!again && files.has(`input/${d}.txt`) && files.has(`puzzle/${d}.html`)) { say(`already have day ${n}`); return; }
  if (!prefs['lunapad:aoc']) { askToken(); return; }
  const had = files.has(`input/${d}.txt`);
  say(`getting day ${n}…`);
  try {
    const got = await getDay(d, again);
    if (current !== file) return;
    if (!had) restart('');
    say(got.length ? `got day ${n}` : `nothing new for day ${n}`);
    if (!had && document.body.dataset.view !== 'code') runAll();
  } catch (e) { if (current === file) say(`day ${n}: ${e.message}`); }
  if ($('puzzleDlg').open && current === file) drawPuzzle(d);
}
async function saveAll() {
  if (!prefs['lunapad:aoc']) { askToken(); return; }
  let n = 1, fresh = 0;
  const hadNow = files.has(`input/${day()}.txt`);
  try {
    for (; n <= 25; n++) {
      const d = String(n).padStart(2, '0');
      say(`saving day ${n}…`);
      fresh += (await getDay(d, parts(d) < 2)).length;
    }
  } catch (e) { if (e.status !== 404 || n === 1) { say(`stopped at day ${n}: ${e.message}`); return; } } // 404: not out yet
  if (!hadNow && files.has(`input/${day()}.txt`)) restart('');
  say(`days 1 to ${n - 1} are saved` + (fresh ? '' : ', nothing new'));
}

// ---------- The puzzle ----------
// Only plain markup from the page: this one holds tokens.
const TAGS = new Set('ARTICLE H2 P A EM STRONG B I CODE PRE UL OL LI SPAN BR S SUB SUP TABLE TBODY THEAD TR TD TH'.split(' '));
function plain(html) {
  const walk = n => {
    if (n.nodeType === 3) return [n.data];
    if (n.nodeType !== 1 || ['SCRIPT', 'STYLE', 'TEMPLATE'].includes(n.tagName)) return [];
    const kids = [...n.childNodes].flatMap(walk);
    if (!TAGS.has(n.tagName)) return kids;
    const e = el(n.tagName, {}, ...kids);
    if (n.title) e.title = n.title;
    const href = n.getAttribute('href');
    if (n.tagName === 'A' && href) {
      const u = new URL(href, `https://adventofcode.com/${REPO.dir.split('/')[0]}/day/`);
      if (u.protocol === 'https:' || u.protocol === 'http:') Object.assign(e, { href: u.href, target: '_blank', rel: 'noopener' });
    }
    return [e];
  };
  return [...new DOMParser().parseFromString(html, 'text/html').body.childNodes].flatMap(walk);
}
let shown = ''; // the puzzle in the dialog: reopening it keeps the place
function drawPuzzle(d) {
  const f = files.get(`puzzle/${d}.html`);
  $('puzzleNote').textContent = f ? note : '';
  if (f && shown === d + f.text) return;
  const same = shown.startsWith(d), top = $('puzzleText').scrollTop;
  shown = f ? d + f.text : '';
  $('puzzleText').replaceChildren(...(f ? plain(f.text) : [el('p', { textContent: note || 'This puzzle is not saved yet.' })]));
  $('puzzleText').scrollTop = same ? top : 0;
}
function showPuzzle(d = day()) {
  if (!(Number(d) >= 1)) { say('open a day first, such as p09.lun'); return; }
  const have = files.has(`puzzle/${d}.html`);
  if (!have && !prefs['lunapad:aoc']) { askToken(); return; }
  say('');
  drawPuzzle(d);
  if (!$('puzzleDlg').open) $('puzzleDlg').showModal();
  $('puzzleText').focus();
  $('puzzleAgain').hidden = d !== day();
  if (!have) { $('puzzleNote').textContent = 'getting it…'; getInput(); }
}
function puzzleAgain() { if (!$('puzzleAgain').hidden) { $('puzzleNote').textContent = 'getting it again…'; getInput(true); } }
$('puzzle').onclick = () => showPuzzle();
$('puzzleAgain').onclick = puzzleAgain;
$('puzzleClose').onclick = () => $('puzzleDlg').close();
$('puzzleDlg').addEventListener('keydown', e => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const t = $('puzzleText'), by = y => () => t.scrollBy(0, y), close = () => $('puzzleDlg').close();
  const go = { j: by(60), k: by(-60), d: by(t.clientHeight / 2), u: by(-t.clientHeight / 2), g: by(-1e6), G: by(1e6), r: puzzleAgain, p: close, q: close }[e.key];
  if (go) { e.preventDefault(); go(); }
});
function askToken() { $('tokenText').value = prefs['lunapad:aoc'] || ''; $('tokenDlg').showModal(); }
$('tokenDlg').onclose = () => {
  if ($('tokenDlg').returnValue !== 'save') return;
  $('tokenDlg').returnValue = '';
  const t = $('tokenText').value.trim().replace(/^session=/, '');
  $('tokenText').value = '';
  if (t) { prefs['lunapad:aoc'] = t; getInput(); } else { delete prefs['lunapad:aoc']; say('token forgotten'); }
};
async function pull() {
  say('pulling…');
  try {
    const r = await fetch(`https://api.github.com/repos/${REPO.repo}/contents/${REPO.dir}?ref=${REPO.branch}`, { cache: 'no-store', headers: ghAuth() });
    if (!r.ok) throw new Error(`GitHub said ${r.status}`);
    let got = 0, kept = 0, both = 0;
    if (saveTimer) await save();
    for (const f of (await r.json()).filter(f => f.type === 'file' && f.name.endsWith('.lun'))) {
      const b = await fetch(`https://api.github.com/repos/${REPO.repo}/git/blobs/${f.sha}`, { headers: { Accept: 'application/vnd.github.raw+json', ...ghAuth() } });
      if (!b.ok) throw new Error(`GitHub said ${b.status}`);
      const theirs = await b.text(), mine = files.get(f.name);
      if (mine?.text === theirs) { if (mine.base !== theirs) await put(f.name, theirs, { base: theirs }); }
      else if (!mine || mine.text === mine.base) { await put(f.name, theirs, { base: theirs }); if (f.name === current) load(theirs); got++; }
      else if (mine.base === theirs) kept++;
      else { await put(f.name.replace(/\.lun$/, '.github.lun'), theirs); await put(f.name, mine.text, { base: theirs }); both++; }
    }
    restart([`${got} pulled`, kept && `${kept} changed here`, both && `${both} changed in both: see .github.lun`].filter(Boolean).join(', '));
  } catch (e) { say('could not pull: ' + e.message); }
}
// Push: one commit, on top of what GitHub has. A file that also changed there since the last pull stops it.
const ghAuth = () => prefs['lunapad:gh'] ? { Authorization: 'Bearer ' + prefs['lunapad:gh'] } : {};
async function gh(path, method = 'GET', body) {
  let r;
  try {
    r = await fetch(`https://api.github.com/repos/${REPO.repo}/git/${path}`, { method, cache: 'no-store', headers: { Accept: 'application/vnd.github+json', ...ghAuth() }, body: body && JSON.stringify(body) });
  } catch { throw new Error('no connection to GitHub'); }
  if (r.ok) return r.json();
  if (r.status === 401) throw new Error('GitHub did not accept the token');
  if (r.status === 403 || r.status === 404) throw new Error('the token cannot write to ' + REPO.repo);
  if (method === 'PATCH' && r.status === 422) throw new Error('GitHub changed meanwhile: push again');
  throw new Error(`GitHub said ${r.status}`);
}
async function blobSha(t) {
  const b = new TextEncoder().encode(t), h = new TextEncoder().encode(`blob ${b.length}\0`), all = new Uint8Array(h.length + b.length);
  all.set(h);
  all.set(b, h.length);
  return [...new Uint8Array(await crypto.subtle.digest('SHA-1', all))].map(x => x.toString(16).padStart(2, '0')).join('');
}
const changed = () => [...files].filter(([n, f]) => n.endsWith('.lun') && !isInput(n) && !n.endsWith('.github.lun') && n !== 'hello.lun' && f.text !== f.base).map(([n]) => n).sort();
async function push() {
  if (saveTimer) await save();
  if (!prefs['lunapad:gh']) { askGh(); return; }
  const names = changed();
  if (!names.length) { say('nothing to push'); return; }
  $('pushList').replaceChildren(...names.map(n => el('label', {}, el('input', { type: 'checkbox', value: n, checked: true }), ' ' + n + (files.get(n).base === undefined ? ' (new)' : ''))));
  $('pushMsg').value = '2026: ' + names.map(n => n.replace(/\.lun$/, '')).join(', ');
  $('pushDlg').returnValue = '';
  $('pushDlg').showModal();
  $('pushMsg').focus();
  $('pushMsg').select();
}
$('pushCancel').onclick = () => $('pushDlg').close('');
$('pushDlg').onclose = () => {
  if ($('pushDlg').returnValue === 'push') commit([...$('pushList').querySelectorAll(':checked')].map(c => c.value), $('pushMsg').value.trim());
};
async function commit(names, message) {
  if (!names.length) { say('nothing to push'); return; }
  say('pushing…');
  try {
    const unmerged = names.find(n => files.has(n.replace(/\.lun$/, '.github.lun')));
    if (unmerged) throw new Error(`merge ${unmerged.replace(/\.lun$/, '.github.lun')} into ${unmerged}, then delete it`);
    const parent = (await gh(`ref/heads/${REPO.branch}`)).object.sha;
    const base_tree = (await gh(`commits/${parent}`)).tree.sha;
    const all = await gh(`trees/${base_tree}?recursive=1`);
    if (all.truncated) throw new Error('the repository is too big to check');
    const theirs = new Map(all.tree.map(t => [t.path, t.sha]));
    const sent = new Map(names.map(n => [n, files.get(n).text])), tree = [];
    for (const [n, t] of sent) {
      const path = `${REPO.dir}/${n}`, sha = theirs.get(path), { base } = files.get(n);
      if (sha === await blobSha(t)) continue; // already there
      if (sha !== (base === undefined ? undefined : await blobSha(base))) throw new Error(`${n} changed on GitHub: pull first`);
      tree.push({ path, mode: '100644', type: 'blob', content: t });
    }
    if (tree.length) {
      const t = await gh('trees', 'POST', { base_tree, tree });
      const c = await gh('commits', 'POST', { message: message || '2026', tree: t.sha, parents: [parent] });
      await gh(`refs/heads/${REPO.branch}`, 'PATCH', { sha: c.sha, force: false });
    }
    for (const [n, t] of sent) if (files.has(n)) await put(n, files.get(n).text, { base: t });
    say(tree.length ? `pushed ${tree.length} file${tree.length > 1 ? 's' : ''}` : 'GitHub already has these');
  } catch (e) { say('not pushed: ' + e.message); }
}
function askGh() { $('ghText').value = prefs['lunapad:gh'] || ''; $('ghDlg').returnValue = ''; $('ghDlg').showModal(); $('ghText').focus(); }
$('ghCancel').onclick = () => $('ghDlg').close('');
$('ghDlg').onclose = () => {
  const t = $('ghText').value.trim();
  $('ghText').value = '';
  if ($('ghDlg').returnValue !== 'save') return;
  if (t) { prefs['lunapad:gh'] = t; push(); } else { delete prefs['lunapad:gh']; say('token forgotten'); }
};
async function copy() { await navigator.clipboard.writeText(text()); say('copied'); }
const menu = {
  get: () => getInput(), all: saveAll, token: askToken, input: () => editInput(), restart: () => restart(), pull, copy,
  push: () => push(), ghtoken: askGh,
  ghedit: () => {
    const w = open('about:blank', '_blank'), known = files.get(current).base !== undefined;
    copy().finally(() => { w.location = known ? `https://github.com/${REPO.repo}/edit/${REPO.branch}/${REPO.dir}/${current}` : `https://github.com/${REPO.repo}/new/${REPO.branch}/${REPO.dir}?filename=${current}`; });
  },
  download: () => { const a = el('a', { href: URL.createObjectURL(new Blob([text()])), download: current.split('/').pop() }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); },
  parinfer: () => { const on = prefs['lunapad:parinfer'] === 'off'; prefs['lunapad:parinfer'] = on ? 'on' : 'off'; $('parinfer').ariaPressed = String(on); },
  vim: () => {
    const on = prefs['lunapad:vim'] === 'off';
    prefs['lunapad:vim'] = on ? 'on' : 'off';
    view.dispatch({ effects: vimC.reconfigure(on ? vim({ status: true }) : []) });
    $('vim').ariaPressed = String(on);
  },
  dark: () => { const d = isDark() ? 'light' : 'dark'; document.documentElement.dataset.theme = prefs['lunapad:theme'] = d; $('dark').ariaPressed = String(isDark()); },
  help: () => $('helpDlg').showModal(),
};
const isDark = () => (document.documentElement.dataset.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')) === 'dark';
for (const [id, fn] of Object.entries(menu)) $(id).onclick = () => { $('menu').hidePopover(); fn(); };
$('parinfer').ariaPressed = String(prefs['lunapad:parinfer'] !== 'off');
$('vim').ariaPressed = String(prefs['lunapad:vim'] !== 'off');
$('dark').ariaPressed = String(isDark());
$('run').onclick = () => { if (document.body.dataset.view === 'code') setView(modal.matches ? 'nb' : 'both'); else runAll(); };
$('stop').onclick = () => restart('stopped');

// ---------- Start ----------
if (!files.size) await put('hello.lun', `;; # Hello, moon
;;
;; Lines that start with \`;;\` are prose. Each form is a cell.
;; Put the cursor in one and type \`,ee\`. Type \`,nn\` for the notebook, and \`Enter\` there to come back.
;; **more → Pull from GitHub** brings in your Advent files.

(defn fibs [a b] (lazy-cons a (fibs b (+ a b))))

(take 10 (fibs 0 1))

(test (nth (fibs 0 1) 10) 55)

(tagged 'html (str "<svg width='220' viewBox='0 0 110 30'>" (str/join "" (map (fn [i] (str "<circle cx='" (+ 10 (* 10 i)) "' cy='15' r='" (/ i 2.0) "' fill='steelblue'/>")) (range 10))) "</svg>"))
`);
document.body.dataset.view = prefs['lunapad:view'] || 'code';
await openFile(files.has(prefs['lunapad:file']) ? prefs['lunapad:file'] : [...files.keys()].filter(n => !isInput(n) && !isPuzzle(n)).sort().pop());
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(e => console.warn(e));
