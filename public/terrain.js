// Teren: wysokości z kafelków Terrarium (Mapzen/AWS Open Data), linia widoczności i zasięg z terenem.
const Terrain = (() => {
  const Z = 10;               // ~150 m na piksel na szerokości Krakowa
  const URL_T = (z, x, y) => `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`;
  const tiles = new Map();    // "x/y" -> Uint8ClampedArray | Promise
  const R = 6371000, K = 4 / 3;

  function tileXY(lat, lon, z = Z) {
    const n = 2 ** z, lr = lat * Math.PI / 180;
    return [(lon + 180) / 360 * n, (1 - Math.log(Math.tan(lr) + 1 / Math.cos(lr)) / Math.PI) / 2 * n];
  }
  async function loadTile(x, y) {
    const key = x + "/" + y;
    if (tiles.has(key)) return tiles.get(key);
    const p = (async () => {
      const r = await fetch(URL_T(Z, x, y), { mode: "cors" });
      if (!r.ok) throw new Error("tile " + r.status);
      const bmp = await createImageBitmap(await r.blob());
      const c = document.createElement("canvas"); c.width = c.height = 256;
      const g = c.getContext("2d", { willReadFrequently: true }); g.drawImage(bmp, 0, 0);
      const d = g.getImageData(0, 0, 256, 256).data;
      tiles.set(key, d); return d;
    })();
    tiles.set(key, p);
    try { return await p; } catch (e) { tiles.delete(key); throw e; }
  }
  // Wczytaj kafelki pokrywające prostokąt
  async function ensure(lat1, lon1, lat2, lon2) {
    const [xa, ya] = tileXY(Math.max(lat1, lat2), Math.min(lon1, lon2));
    const [xb, yb] = tileXY(Math.min(lat1, lat2), Math.max(lon1, lon2));
    const jobs = [];
    for (let x = Math.floor(xa); x <= Math.floor(xb); x++)
      for (let y = Math.floor(ya); y <= Math.floor(yb); y++) jobs.push(loadTile(x, y));
    if (jobs.length > 160) throw new Error("za duży obszar");
    await Promise.all(jobs);
  }
  function elev(lat, lon) {
    const [fx, fy] = tileXY(lat, lon);
    const tx = Math.floor(fx), ty = Math.floor(fy);
    const d = tiles.get(tx + "/" + ty);
    if (!d || d instanceof Promise) return NaN;
    const px = Math.min(255, Math.floor((fx - tx) * 256)), py = Math.min(255, Math.floor((fy - ty) * 256));
    const i = (py * 256 + px) * 4;
    return d[i] * 256 + d[i + 1] + d[i + 2] / 256 - 32768;
  }
  function dest(lat, lon, brgDeg, km) {
    const d = km / 6371, b = brgDeg * Math.PI / 180, l1 = lat * Math.PI / 180, o1 = lon * Math.PI / 180;
    const l2 = Math.asin(Math.sin(l1) * Math.cos(d) + Math.cos(l1) * Math.sin(d) * Math.cos(b));
    const o2 = o1 + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(l1), Math.cos(d) - Math.sin(l1) * Math.sin(l2));
    return [l2 * 180 / Math.PI, o2 * 180 / Math.PI];
  }
  function distKm(a, b) {
    const t = Math.PI / 180, dl = (b[0] - a[0]) * t, dn = (b[1] - a[1]) * t;
    const x = Math.sin(dl / 2) ** 2 + Math.cos(a[0] * t) * Math.cos(b[0] * t) * Math.sin(dn / 2) ** 2;
    return 2 * 6371 * Math.asin(Math.sqrt(x));
  }

  // Linia widoczności nadajnik (a, ha m nad terenem) -> odbiornik (b, hb m nad terenem), f w MHz.
  // Zwraca {state: "ok"|"mid"|"bad", margin m, at km, obstacle m}
  async function los(a, ha, b, hb, fMHz) {
    const D = distKm(a, b);
    const pad = 0.02;
    await ensure(Math.min(a[0], b[0]) - pad, Math.min(a[1], b[1]) - pad, Math.max(a[0], b[0]) + pad, Math.max(a[1], b[1]) + pad);
    const ea = elev(a[0], a[1]), eb = elev(b[0], b[1]);
    if (isNaN(ea) || isNaN(eb)) throw new Error("brak danych terenu");
    const ya = ea + ha, yb = eb + hb, Dm = D * 1000;
    const steps = Math.max(10, Math.ceil(D / 0.15));
    let worst = Infinity, at = 0, obst = 0;
    const lam = 300 / fMHz;
    for (let i = 1; i < steps; i++) {
      const fr = i / steps, d = fr * Dm;
      const lat = a[0] + (b[0] - a[0]) * fr, lon = a[1] + (b[1] - a[1]) * fr;
      const e = elev(lat, lon); if (isNaN(e)) continue;
      const bulge = d * (Dm - d) / (2 * K * R);
      const line = ya + (yb - ya) * fr;
      const fres = Math.sqrt(lam * d * (Dm - d) / Dm);
      const margin = line - (e + bulge) - 0.6 * fres;
      if (margin < worst) { worst = margin; at = d / 1000; obst = e; }
    }
    if (worst === Infinity) worst = 999;
    const clearNoFres = worst > -0.6 * Math.sqrt(lam * Dm / 4) ? worst : worst; // informacyjnie
    const state = worst >= 0 ? "ok" : worst > -25 ? "mid" : "bad";
    return { state, margin: Math.round(worst), at: Math.round(at * 10) / 10, obstacle: Math.round(obst), D, ea: Math.round(ea), eb: Math.round(eb), _: clearNoFres };
  }

  // Zasięg z terenem: najdalszy punkt z linią widoczności na każdym promieniu (do maxKm).
  async function viewshed(a, ha, hb, maxKm, rays = 120, onProgress) {
    const box = 360 / 6371 / Math.PI * maxKm / 2 * 1.1; // stopnie (z zapasem)
    const lonBox = box / Math.cos(a[0] * Math.PI / 180);
    await ensure(a[0] - box, a[1] - lonBox, a[0] + box, a[1] + lonBox);
    const ea = elev(a[0], a[1]); if (isNaN(ea)) throw new Error("brak danych terenu");
    const ya = ea + ha, step = 0.2, pts = [];
    for (let r = 0; r < rays; r++) {
      const brg = r * 360 / rays;
      let maxAng = -Infinity, far = 0;
      for (let km = step; km <= maxKm; km += step) {
        const [lat, lon] = dest(a[0], a[1], brg, km);
        const e = elev(lat, lon); if (isNaN(e)) break;
        const drop = (km * 1000) ** 2 / (2 * K * R);
        const angT = (e - drop - ya) / km;
        const angRx = (e + hb - drop - ya) / km;
        if (angRx >= maxAng) far = km;
        if (angT > maxAng) maxAng = angT;
      }
      pts.push(dest(a[0], a[1], brg, Math.max(far, 0.3)));
      if (onProgress && r % 20 === 0) onProgress(r / rays);
    }
    return pts;
  }

  // Wczytaj z góry kafelki dla Krakowa ±60 km (do pracy offline)
  async function prefetchKrakow() { await ensure(49.52, 19.10, 50.60, 20.78); }

  return { los, viewshed, elev, ensure, distKm, prefetchKrakow };
})();
