// Teren i propagacja: nakładka na prop-worker.js (obliczenia w osobnym wątku).
const Terrain = (() => {
  let worker = null, seq = 0;
  const pending = new Map();
  function w() {
    if (worker) return worker;
    worker = new Worker("prop-worker.js");
    worker.onmessage = (ev) => {
      const { id, ok, result, error, progress } = ev.data, p = pending.get(id);
      if (!p) return;
      if (progress != null) { p.onProgress && p.onProgress(progress); return; }
      pending.delete(id);
      ok ? p.resolve(result) : p.reject(new Error(error));
    };
    worker.onerror = (e) => { for (const p of pending.values()) p.reject(new Error(e.message || "worker")); pending.clear(); worker = null; };
    return worker;
  }
  function call(type, args, onProgress) {
    return new Promise((resolve, reject) => {
      const id = ++seq;
      pending.set(id, { resolve, reject, onProgress });
      w().postMessage({ id, type, args });
    });
  }
  function distKm(a, b) {
    const t = Math.PI / 180, dl = (b[0] - a[0]) * t, dn = (b[1] - a[1]) * t;
    const x = Math.sin(dl / 2) ** 2 + Math.cos(a[0] * t) * Math.cos(b[0] * t) * Math.sin(dn / 2) ** 2;
    return 2 * 6371 * Math.asin(Math.sqrt(x));
  }
  return {
    distKm,
    // poziom sygnału w jednym punkcie: {dbm, margin, Lb, lc, at, D}
    point: (tx, rx, to) => call("point", { tx, rx, to }),
    points: (list, rx, onProgress) => call("points", { list, rx }, onProgress),
    // mapa zasięgu: {size, img (RGBA), bounds, areaKm2}
    coverage: (tx, rx, maxKm, onProgress) => call("coverage", { tx, rx, maxKm }, onProgress),
    // kafelki terenu i mapa zabudowy na zapas (praca offline)
    prefetchKrakow: () => call("prefetch", { box: [49.52, 19.10, 50.60, 20.78] }),
  };
})();
