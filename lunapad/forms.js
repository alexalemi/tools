// Reading Lunula source: where its forms are, and the cells of the notebook it makes. Forgiving of unfinished code.
const SPACE = /[\s,]/, STOP = /[\s,()[\]{}";]/, CLOSE = { '(': ')', '[': ']', '{': '}' };

// -> [{from, to, kids?, open?}]: top-level forms. kids: a collection's forms. open: never closed.
export function read(s) {
  let i = 0;
  const skip = () => {
    while (i < s.length) {
      if (SPACE.test(s[i])) i++;
      else if (s[i] === ';') { while (i < s.length && s[i] !== '\n') i++; }
      else break;
    }
  };
  function form() {
    const from = i;
    // ' ` ~ ~@ @ and # before a bracket or string belong to the form after them
    while (i < s.length && ("'`~@".includes(s[i]) || (s[i] === '#' && /[({["]/.test(s[i + 1] || '')))) i++;
    const c = s[i];
    if (c === undefined) return { from, to: i };
    if (CLOSE[c]) {
      const at = i++, kids = [];
      for (;;) {
        skip();
        if (i >= s.length) return { from, at, to: i, kids, open: true };
        if (')]}'.includes(s[i])) { i++; return { from, at, to: i, kids }; }
        kids.push(form());
      }
    }
    if (c === '"') {
      for (i++; i < s.length && s[i] !== '"'; i++) if (s[i] === '\\') i++;
      const open = i >= s.length;
      i = Math.min(i + 1, s.length);
      return { from, to: i, open };
    }
    const start = i;
    while (i < s.length && !STOP.test(s[i])) i++;
    if (i === start) i++;
    // #tag form
    if (c === '#' && /[a-zA-Z]/.test(s[start + 1] || '')) {
      const end = i;
      skip();
      if (i < s.length && !')]}'.includes(s[i])) { const f = form(); return { ...f, from }; }
      i = end;
    }
    return { from, to: i };
  }
  const forms = [];
  for (;;) {
    skip();
    if (i >= s.length) return forms;
    if (')]}'.includes(s[i])) { i++; continue; }
    forms.push(form());
  }
}
const hits = (f, pos) => f.from <= pos && pos < f.to;
// the top-level form at pos, or else the last one that ends before it on the same line
export function rootAt(s, pos) {
  const fs = read(s);
  return fs.find(f => hits(f, pos)) || fs.filter(f => f.to <= pos && !s.slice(f.to, pos).includes('\n')).pop() || fs.find(f => f.from > pos && !s.slice(pos, f.from).trim().includes('\n')) || null;
}
// the innermost collection around pos, or the atom there when it is in none
export function formAt(s, pos) {
  let best = null;
  for (let fs = read(s), f; (f = fs.find(f => hits(f, pos))); fs = f.kids || []) if (f.kids || !best) best = f;
  return best || rootAt(s, pos);
}
export function atomAt(s, pos) {
  let f = null;
  for (let fs = read(s), g; (g = fs.find(g => hits(g, pos))); fs = g.kids || []) f = g;
  return f;
}
// the name a lone (def name ...) defines
export const defName = src => /^\(def\s+([^\s()[\]{}"';]+)\s/.exec(src)?.[1] ?? null;

// The notebook: [{kind: 'prose', text, from} | {kind: 'code', src, forms, from, to, quiet, flags}], as docs/notebook.md says.
export function cells(s) {
  const fs = read(s), blocks = [];
  const gaps = [];
  for (let i = 0; i <= fs.length; i++) gaps.push([i ? fs[i - 1].to : 0, i < fs.length ? fs[i].from : s.length]);
  const percent = gaps.some(([a, b]) => /^;;\s*%%/m.test(s.slice(a, b)));
  let prose = [], proseFrom = 0, flags = [], run = null;
  const closeProse = () => {
    const text = prose.join('\n').trim();
    if (text) blocks.push({ kind: 'prose', text, from: proseFrom });
    prose = [];
  };
  const closeRun = () => {
    if (!run) return;
    blocks.push({ kind: 'code', src: s.slice(run.from, run.to), ...run, flags });
    run = null; flags = [];
  };
  gaps.forEach(([a, b], i) => {
    let at = a;
    s.slice(a, b).split('\n').forEach((line, k) => {
      const from = at;
      at += line.length + 1;
      const t = line.trim();
      if (k === 0 && i > 0) { if (run) run.quiet = t === ';'; return; } // the rest of the form's last line
      const dir = /^;;\s*@(hide-code|hide-result)\s*$/.exec(t);
      if (dir) { closeRun(); closeProse(); flags.push(dir[1]); }
      else if (/^;;\s*%%/.test(t)) { closeRun(); closeProse(); }
      else if (/^;;+/.test(line)) { closeRun(); if (!prose.length) proseFrom = from; prose.push(line.replace(/^;;+ ?/, '')); }
      else if (!t && prose.length) prose.push('');
    });
    if (!percent) closeRun();
    const f = fs[i];
    if (!f) return;
    closeProse();
    if (run) { run.to = f.to; run.forms.push(f); } else run = { from: f.from, to: f.to, forms: [f], quiet: false };
  });
  closeRun(); closeProse();
  return blocks;
}
