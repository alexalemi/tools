// Fills in newer features that Trystero and our own pages rely on, for browsers from before about 2024.
// On an iPhone that means every browser, since they all use the engine that came with iOS.
// Load it as an ordinary script, so that it runs before any module.
(() => {
  const add = (target, name, value) => {
    if (!target[name]) Object.defineProperty(target, name, { value, writable: true, configurable: true });
  };
  add(Promise, 'withResolvers', function () {
    let resolve, reject;
    const promise = new this((yes, no) => { resolve = yes; reject = no; });
    return { promise, resolve, reject };
  });
  add(AbortSignal, 'any', signals => {
    const all = [...signals], either = new AbortController();
    const stop = e => {
      either.abort(e.target.reason);
      for (const s of all) s.removeEventListener('abort', stop);
    };
    const already = all.find(s => s.aborted);
    if (already) either.abort(already.reason);
    else for (const s of all) s.addEventListener('abort', stop);
    return either.signal;
  });
  add(Set.prototype, 'difference', function (other) {
    return new Set([...this].filter(x => !other.has(x)));
  });
  add(Array.prototype, 'toSorted', function (compare) { return [...this].sort(compare); });
})();
