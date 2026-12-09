// Lunula, in a worker: source in; what it printed and its printed value (or "!" and an error) out.
importScripts('lunula.js');
const out = [];
const ready = Lunula({ print: s => out.push(s), printErr: s => out.push(s) }).then(m => m.cwrap('lunula_eval', 'string', ['string']));
onmessage = async ({ data: { id, src } }) => {
  const ev = await ready;
  out.length = 0;
  let r, trap = false;
  try { r = ev(src); } catch (e) { r = '!' + e; trap = true; }
  postMessage({ id, out: out.slice(), r, trap });
};
