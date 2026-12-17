// Model propagacji (Web Worker): teren + zabudowa/las + dyfrakcja + szum.
// - teren: kafelki Terrarium (Mapzen / AWS Open Data), zoom 10 (~100 m), interpolacja dwuliniowa
// - zabudowa i las: ESA WorldCover 2021 (10 m) uśrednione do siatki ~110 m (clutter.png)
// - dyfrakcja: metoda Bullingtona (ITU-R P.526), krzywizna Ziemi k = 4/3
// - tłumienie zabudowy przy odbiorniku: ITU-R P.2108 §3.1 (model dyfrakcyjny)
// - szum otoczenia: ITU-R P.372 (miasto / osiedle / wieś)
"use strict";

const Z = 10, R_E = 6371000, K = 4 / 3, KR2 = 2 * K * R_E;
const TILE_URL = (x, y) => `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${Z}/${x}/${y}.png`;
const tiles = new Map(); // "x/y" -> Float32Array(65536) | Promise

// Siatka zabudowy: wiersz 0 = 50.75°N, kolumna 0 = 18.90°E; komórka 0.001° × 0.0015°.
// Bajt = 16 × (udział zabudowy 0–15) + (udział lasu 0–15).
const CL = { lat1: 50.75, lon0: 18.9, dLat: 0.001, dLon: 0.0015, rows: 1350, cols: 1400, data: null, p: null };
const H_BUILT = 12, H_TREE = 10; // średnia wysokość przeszkód ponad model terenu [m]

async function decodePng(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(url + " " + r.status);
  const bmp = await createImageBitmap(await r.blob(), { colorSpaceConversion: "none", premultiplyAlpha: "none" });
  const c = new OffscreenCanvas(bmp.width, bmp.height);
  const g = c.getContext("2d", { willReadFrequently: true });
  g.drawImage(bmp, 0, 0);
  return g.getImageData(0, 0, bmp.width, bmp.height).data;
}
function loadClutter() {
  if (!CL.p) CL.p = decodePng("clutter.png").then((d) => {
    const a = new Uint8Array(CL.rows * CL.cols);
    for (let i = 0; i < a.length; i++) a[i] = d[i * 4];
    CL.data = a;
  }).catch((e) => { CL.p = null; throw e; });
  return CL.p;
}
function clutterAt(lat, lon) {
  if (!CL.data) return 0;
  const r = Math.floor((CL.lat1 - lat) / CL.dLat), c = Math.floor((lon - CL.lon0) / CL.dLon);
  if (r < 0 || c < 0 || r >= CL.rows || c >= CL.cols) return 0;
  return CL.data[r * CL.cols + c];
}
const builtOf = (v) => (v >> 4) / 15, treeOf = (v) => (v & 15) / 15;

function tileXY(lat, lon) {
  const n = 2 ** Z, lr = lat * Math.PI / 180;
  return [(lon + 180) / 360 * n, (1 - Math.log(Math.tan(lr) + 1 / Math.cos(lr)) / Math.PI) / 2 * n];
}
function loadTile(x, y) {
  const key = x + "/" + y;
  if (tiles.has(key)) return tiles.get(key);
  const p = decodePng(TILE_URL(x, y)).then((d) => {
    const e = new Float32Array(65536);
    for (let i = 0; i < 65536; i++) e[i] = d[i * 4] * 256 + d[i * 4 + 1] + d[i * 4 + 2] / 256 - 32768;
    tiles.set(key, e); return e;
  }).catch((err) => { tiles.delete(key); throw err; });
  tiles.set(key, p);
  return p;
}
async function ensure(latS, lonW, latN, lonE) {
  const [xa, ya] = tileXY(latN, lonW), [xb, yb] = tileXY(latS, lonE);
  const jobs = [];
  for (let x = Math.floor(xa); x <= Math.floor(xb); x++)
    for (let y = Math.floor(ya); y <= Math.floor(yb); y++) jobs.push(loadTile(x, y));
  if (jobs.length > 200) throw new Error("za duży obszar");
  await Promise.all(jobs);
}
function px(tx, ty, ix, iy) { // piksel z przejściem na sąsiedni kafelek
  if (ix > 255) { tx++; ix -= 256; } if (iy > 255) { ty++; iy -= 256; }
  const t = tiles.get(tx + "/" + ty);
  return t && !(t instanceof Promise) ? t[iy * 256 + ix] : NaN;
}
function elev(lat, lon) {
  const [fx, fy] = tileXY(lat, lon);
  const gx = fx * 256 - 0.5, gy = fy * 256 - 0.5;
  const x0 = Math.floor(gx), y0 = Math.floor(gy), wx = gx - x0, wy = gy - y0;
  const tx = Math.floor(x0 / 256), ty = Math.floor(y0 / 256), ix = x0 - tx * 256, iy = y0 - ty * 256;
  const a = px(tx, ty, ix, iy), b = px(tx, ty, ix + 1, iy), c = px(tx, ty, ix, iy + 1), d = px(tx, ty, ix + 1, iy + 1);
  return (a * (1 - wx) + b * wx) * (1 - wy) + (c * (1 - wx) + d * wx) * wy;
}

// ---------- fizyka ----------
function J(nu) { return nu > -0.78 ? 6.9 + 20 * Math.log10(Math.sqrt((nu - 0.1) ** 2 + 1) + nu - 0.1) : 0; }

// ITU-R P.2108 §3.1: strata zabudowy przy antenie niższej od otoczenia (model dyfrakcyjny)
function terminalClutter(v, h, fMHz) {
  const b = builtOf(v), t = treeOf(v);
  let R = 0;
  if (b >= 0.5) R = 15; else if (b >= 0.15) R = 10; else if (t >= 0.5) R = 15;
  if (!R || h >= R) return 0;
  const hdif = R - h, theta = Math.atan(hdif / 27) * 180 / Math.PI;
  const nu = 0.342 * Math.sqrt(fMHz / 1000) * Math.sqrt(hdif * theta);
  return Math.max(0, J(nu) - 6.03);
}
// ITU-R P.372: próg szumu odbiornika [dBm] w paśmie 12.5 kHz
function noiseFloor(v, fMHz) {
  const b = builtOf(v), lf = Math.log10(fMHz);
  const Fam = b >= 0.5 ? 76.8 - 27.7 * lf : b >= 0.15 ? 72.5 - 27.7 * lf : 67.2 - 27.7 * lf;
  const NF = 7; // typowy szum ręcznego radia
  return -174 + 10 * Math.log10(12500) + 10 * Math.log10(10 ** (NF / 10) - 1 + 10 ** (Fam / 10));
}
const CNR = { FM: 6, DMR: 7, AM: 10 }; // wymagany odstęp sygnał/szum [dB]

// Profil od nadajnika: ground (teren), top (teren + przeszkody), kod zabudowy w każdym punkcie.
// Punkty liczone na płaszczyźnie lokalnej (błąd < 0.1 % do 80 km).
function profile(lat0, lon0, ex, ny, step, n) {
  const ground = new Float32Array(n + 1), top = new Float32Array(n + 1), cl = new Uint8Array(n + 1);
  const kLon = 1 / (111.32 * Math.cos(lat0 * Math.PI / 180)), kLat = 1 / 110.574;
  for (let i = 0; i <= n; i++) {
    const d = i * step, lat = lat0 + ny * d * kLat, lon = lon0 + ex * d * kLon;
    const e = elev(lat, lon), v = clutterAt(lat, lon);
    ground[i] = e; cl[i] = v;
    top[i] = e + builtOf(v) * H_BUILT + treeOf(v) * H_TREE;
  }
  return { ground, top, cl };
}

// Strata dyfrakcyjna Bullingtona dla odbiornika w punkcie i profilu.
// zTop: wysokości przeszkód z poprawką na krzywiznę (względem nadajnika). Zwraca [Lb dB, km przeszkody lub -1]
// Zabudowę i las w promieniu NEAR_KM od odbiornika pomijamy w profilu – statystycznie liczy je P.2108
// (terminalClutter). Inaczej niska antena za blokiem 300 m dalej dawała w metodzie Bullingtona zawyżone straty.
const NEAR_KM = 1.0;
const nearN = (step) => Math.max(1, Math.ceil(NEAR_KM / step));
function bullington(p, zTop, Htx, i, step, hrx, lam, stimState) {
  const D = i * step * 1000, nn = nearN(step), jFar = i - nn - 1; // j ≤ jFar: z przeszkodami
  const Hrx = p.ground[i] + hrx - (D * D) / KR2;
  // nachylenie od nadajnika do przeszkód: stimState.max = max po j ≤ jFar, dalej sam teren
  let stim = stimState.max;
  for (let jn = Math.max(1, jFar + 1); jn < i; jn++) {
    const dj = jn * step * 1000, zg = p.ground[jn] - (dj * dj) / KR2;
    stim = Math.max(stim, (zg - Htx) / dj);
  }
  const str = (Hrx - Htx) / D;
  let nu, at = -1;
  const stride = Math.max(1, Math.floor(i / 260));
  if (stim < str) { // jest linia widoczności – sprawdź strefę Fresnela
    let numax = -Infinity;
    for (let j = 1; j < i; j += stride) {
      const dj = j * step * 1000, z = j > jFar ? p.ground[j] - (dj * dj) / KR2 : zTop[j];
      const h = z - (Htx * (D - dj) + Hrx * dj) / D;
      const v = h * Math.sqrt(2 * D / (lam * dj * (D - dj)));
      if (v > numax) numax = v;
    }
    nu = numax;
  } else {
    let srim = -Infinity;
    for (let j = 1; j < i; j += stride) {
      const dj = j * step * 1000, z = j > jFar ? p.ground[j] - (dj * dj) / KR2 : zTop[j];
      const s = (z - Hrx) / (D - dj);
      if (s > srim) srim = s;
    }
    let dbp = (Hrx - Htx + srim * D) / (stim + srim);
    if (!(dbp > 1 && dbp < D - 1)) dbp = Math.min(D - 1, Math.max(1, dbp || D / 2));
    nu = (Htx + stim * dbp - (Htx * (D - dbp) + Hrx * dbp) / D) * Math.sqrt(2 * D / (lam * dbp * (D - dbp)));
    at = dbp / 1000;
  }
  const luc = J(nu);
  return [luc + (1 - Math.exp(-luc / 6)) * (10 + 0.02 * D / 1000), at];
}

// Poziom sygnału w odbiorniku [dBm] i zapas ponad próg słyszalności [dB]
function linkBudget(tx, rx, Lb, Dkm, v) {
  const fspl = 32.44 + 20 * Math.log10(tx.f) + 20 * Math.log10(Math.max(Dkm, 0.05));
  const lc = rx.car ? 0 : terminalClutter(v, rx.h, tx.f);
  const dbm = tx.eirp - fspl - Lb - lc + rx.gain;
  return { dbm, margin: dbm - (noiseFloor(v, tx.f) + (CNR[tx.mode] ?? 6)), lc };
}

function prepTx(tx, rxH) {
  const g0 = elev(tx.lat, tx.lon);
  if (isNaN(g0)) throw new Error("brak danych terenu");
  return { Htx: g0 + tx.h, lam: 299.792458 / tx.f, g0 };
}

// ---------- zadania ----------
async function point({ tx, rx, to }) {
  const dx = (to[1] - tx.lon) * 111.32 * Math.cos(tx.lat * Math.PI / 180), dy = (to[0] - tx.lat) * 110.574;
  const Dkm = Math.hypot(dx, dy);
  const pad = 0.02;
  await Promise.all([ensure(Math.min(tx.lat, to[0]) - pad, Math.min(tx.lon, to[1]) - pad, Math.max(tx.lat, to[0]) + pad, Math.max(tx.lon, to[1]) + pad), loadClutter().catch(() => {})]);
  const { Htx, lam } = prepTx(tx);
  const n = Math.max(4, Math.ceil(Dkm / 0.08)), step = Dkm / n;
  const p = profile(tx.lat, tx.lon, Dkm ? dx / Dkm : 0, Dkm ? dy / Dkm : 1, step, n);
  if (isNaN(p.ground[n])) throw new Error("brak danych terenu");
  const zTop = new Float32Array(n + 1);
  const st = { max: -Infinity };
  for (let j = 1; j <= n; j++) { const dj = j * step * 1000; zTop[j] = p.top[j] - (dj * dj) / KR2; if (j <= n - nearN(step) - 1) st.max = Math.max(st.max, (zTop[j] - Htx) / dj); }
  const [Lb, at] = bullington(p, zTop, Htx, n, step, rx.h, lam, st);
  const b = linkBudget(tx, rx, Lb, Dkm, p.cl[n]);
  return { dbm: Math.round(b.dbm), margin: Math.round(b.margin), Lb: Math.round(Lb), lc: Math.round(b.lc), at: at < 0 ? -1 : Math.round(at * 10) / 10, D: Dkm, built: builtOf(p.cl[n]) };
}

async function points({ list, rx }, progress) {
  const out = [];
  for (let k = 0; k < list.length; k++) {
    try { out.push(await point({ tx: list[k].tx, rx: list[k].rx || rx, to: list[k].to })); } catch (e) { out.push({ err: String(e.message || e) }); }
    if (k % 10 === 9) progress((k + 1) / list.length);
  }
  return out;
}

// Mapa zasięgu: obliczenia na promieniach od nadajnika, potem obraz w odwzorowaniu Merkatora.
const LEVELS = [ // [zapas dB, r, g, b, a]
  [20, 34, 197, 94, 135], [10, 132, 204, 22, 125], [4, 250, 204, 21, 120], [0, 249, 115, 22, 110],
];
async function coverage({ tx, rx, maxKm }, progress) {
  const cosL = Math.cos(tx.lat * Math.PI / 180);
  const dLat = maxKm / 110.574, dLon = maxKm / (111.32 * cosL);
  await Promise.all([ensure(tx.lat - dLat, tx.lon - dLon, tx.lat + dLat, tx.lon + dLon), loadClutter().catch(() => {})]);
  const { Htx, lam } = prepTx(tx);
  const step = 0.1, n = Math.floor(maxKm / step);
  const rays = Math.min(1440, Math.max(540, Math.round(maxKm * 16)));
  const grid = new Float32Array(rays * (n + 1)).fill(-99);
  const zTop = new Float32Array(n + 1);
  let t0 = Date.now();
  for (let r = 0; r < rays; r++) {
    const a = (r / rays) * 2 * Math.PI, ex = Math.sin(a), ny = Math.cos(a);
    const p = profile(tx.lat, tx.lon, ex, ny, step, n);
    for (let j = 1; j <= n; j++) { const dj = j * step * 1000; zTop[j] = p.top[j] - (dj * dj) / KR2; }
    const st = { max: -Infinity };
    for (let i = 1; i <= n; i++) {
      const jf = i - nearN(step) - 1;
      if (jf >= 1) st.max = Math.max(st.max, (zTop[jf] - Htx) / (jf * step * 1000));
      if (isNaN(p.ground[i])) break;
      const [Lb] = bullington(p, zTop, Htx, i, step, rx.h, lam, st);
      grid[r * (n + 1) + i] = linkBudget(tx, rx, Lb, i * step, p.cl[i]).margin;
    }
    grid[r * (n + 1)] = 40;
    if (Date.now() - t0 > 120) { t0 = Date.now(); progress(r / rays * 0.95); }
  }
  // obraz: wiersze równomiernie w Merkatorze, żeby pasował do mapy
  const N = tx.lat + dLat, S = tx.lat - dLat, W = tx.lon - dLon, E = tx.lon + dLon;
  const merc = (lat) => Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360));
  const yN = merc(N), yS = merc(S);
  const size = Math.min(1100, Math.ceil(2 * maxKm / 0.1));
  const M = new Float32Array(size * size).fill(NaN);
  for (let row = 0; row < size; row++) {
    const y = yN - (row + 0.5) / size * (yN - yS);
    const lat = (2 * Math.atan(Math.exp(y)) - Math.PI / 2) * 180 / Math.PI;
    const dy = (lat - tx.lat) * 110.574;
    for (let col = 0; col < size; col++) {
      const lon = W + (col + 0.5) / size * (E - W);
      const dx = (lon - tx.lon) * 111.32 * cosL;
      const d = Math.hypot(dx, dy);
      if (d > maxKm) continue;
      let ang = Math.atan2(dx, dy); if (ang < 0) ang += 2 * Math.PI;
      const ri = Math.round(ang / (2 * Math.PI) * rays) % rays;
      M[row * size + col] = grid[ri * (n + 1) + Math.min(n, Math.round(d / step))];
    }
  }
  // wygładzenie do typowego poziomu w otoczeniu ~300 m (pojedyncza komórka 100 m to szum modelu)
  const rad = Math.max(1, Math.round(0.15 / (2 * maxKm / size)));
  blur(M, size, rad, true); blur(M, size, rad, false);
  const img = new Uint8ClampedArray(size * size * 4);
  const stats = [0, 0, 0, 0];
  for (let i = 0; i < M.length; i++) {
    const m = M[i]; if (!(m >= 0)) continue;
    for (let k = 0; k < LEVELS.length; k++) {
      if (m >= LEVELS[k][0]) {
        const o = i * 4, L = LEVELS[k];
        img[o] = L[1]; img[o + 1] = L[2]; img[o + 2] = L[3]; img[o + 3] = L[4];
        stats[k]++;
        break;
      }
    }
  }
  progress(1);
  const cellKm2 = ((2 * maxKm) / size) ** 2;
  return { size, img, bounds: [[S, W], [N, E]], areaKm2: stats.map((c) => Math.round(c * cellKm2)) };
}

// rozmycie pudełkowe (poziomo lub pionowo) z pominięciem pustych pól
function blur(M, size, r, horiz) {
  const line = new Float32Array(size), out = new Float32Array(size);
  for (let a = 0; a < size; a++) {
    for (let b = 0; b < size; b++) line[b] = M[horiz ? a * size + b : b * size + a];
    let sum = 0, cnt = 0;
    for (let b = -r; b < size + r; b++) {
      const add = b + r, rem = b - r - 1;
      if (add < size && add >= 0 && !isNaN(line[add])) { sum += line[add]; cnt++; }
      if (rem >= 0 && rem < size && !isNaN(line[rem])) { sum -= line[rem]; cnt--; }
      if (b >= 0 && b < size) out[b] = isNaN(line[b]) || !cnt ? NaN : sum / cnt;
    }
    for (let b = 0; b < size; b++) M[horiz ? a * size + b : b * size + a] = out[b];
  }
}

async function prefetch({ box }) { await Promise.all([ensure(...box), loadClutter()]); return true; }

async function elevAt({ pts }) {
  for (const [la, lo] of pts) await ensure(la - 0.01, lo - 0.01, la + 0.01, lo + 0.01);
  return pts.map(([la, lo]) => Math.round(elev(la, lo)));
}

const JOBS = { point, points, coverage, prefetch, elevAt };
self.onmessage = async (ev) => {
  const { id, type, args } = ev.data;
  const progress = (p) => self.postMessage({ id, progress: p });
  try {
    const result = await JOBS[type](args, progress);
    self.postMessage({ id, ok: true, result }, result && result.img ? [result.img.buffer] : []);
  } catch (e) {
    self.postMessage({ id, ok: false, error: String(e && e.message || e) });
  }
};
