// Worker: statyczna strona (assets) + API raportów odbioru (Durable Object z SQLite) + proxy ADS-B.

const JSON_HEADERS = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" };
const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: JSON_HEADERS });

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname === "/api/reports") {
      const stub = env.REPORTS.get(env.REPORTS.idFromName("global"));
      return stub.fetch(request);
    }
    if (url.pathname === "/api/planes") return planes(url, ctx);
    if (url.pathname.startsWith("/api/")) return json({ error: "not found" }, 404);
    return env.ASSETS.fetch(request);
  },
};

// ---------- Samoloty (ADS-B) ----------
async function planes(url, ctx) {
  const lat = clamp(parseFloat(url.searchParams.get("lat")) || 50.06, 48, 52);
  const lon = clamp(parseFloat(url.searchParams.get("lon")) || 19.94, 17, 23);
  const nm = Math.round(clamp(parseFloat(url.searchParams.get("nm")) || 60, 5, 120));
  // zaokrąglenie, żeby cache działał dla bliskich punktów
  const key = `https://planes.cache/${lat.toFixed(1)}/${lon.toFixed(1)}/${nm}`;
  const cache = caches.default;
  const hit = await cache.match(key);
  if (hit) return hit;

  // Oba źródła naraz – mają różne sieci odbiorników, razem widzą więcej maszyn.
  const sources = [
    `https://api.adsb.lol/v2/lat/${lat.toFixed(3)}/lon/${lon.toFixed(3)}/dist/${nm}`,
    `https://opendata.adsb.fi/api/v2/lat/${lat.toFixed(3)}/lon/${lon.toFixed(3)}/dist/${nm}`,
  ];
  const results = await Promise.all(sources.map(async (src) => {
    try {
      const r = await fetch(src, { headers: { "user-agent": "czestotliwosci-krakow (hobby radio map)" }, cf: { cacheTtl: 5 } });
      if (!r.ok) return null;
      const d = await r.json();
      return { host: new URL(src).host, ac: d.ac || d.aircraft || [] };
    } catch (e) { return null; }
  }));
  const ok = results.filter(Boolean);
  if (ok.length) {
    const byHex = new Map();
    for (const { ac } of ok) for (const a of ac) {
      // pozycja bieżąca albo ostatnia znana sprzed < 60 s
      const lp = a.lastPosition && a.lastPosition.seen_pos < 60 ? a.lastPosition : null;
      const la = typeof a.lat === "number" ? a.lat : lp && lp.lat, lo = typeof a.lon === "number" ? a.lon : lp && lp.lon;
      if (typeof la !== "number" || typeof lo !== "number") continue;
      const age = a.seen_pos ?? (lp ? lp.seen_pos : 99);
      const prev = byHex.get(a.hex);
      if (prev && prev.age <= age) { // uzupełnij brakujące pola z drugiego źródła
        prev.type ||= a.t || ""; prev.reg ||= a.r || ""; prev.cat ||= a.category || ""; prev.flight ||= (a.flight || "").trim();
        continue;
      }
      byHex.set(a.hex, {
        hex: a.hex, flight: (a.flight || "").trim() || (prev && prev.flight) || "", type: a.t || (prev && prev.type) || "",
        reg: a.r || (prev && prev.reg) || "", cat: a.category || (prev && prev.cat) || "", desc: a.desc || "",
        lat: la, lon: lo, alt: a.alt_baro === "ground" ? 0 : (a.alt_baro ?? a.alt_geom ?? null),
        gs: a.gs ?? null, track: a.track ?? a.true_heading ?? null, squawk: a.squawk || "", age,
        mil: !!((a.dbFlags || 0) & 1), emerg: a.emergency && a.emergency !== "none" ? a.emergency : "", vr: a.baro_rate ?? a.geom_rate ?? null,
      });
    }
    const res = new Response(JSON.stringify({ src: ok.map((x) => x.host).join(" + "), time: Date.now(), ac: [...byHex.values()] }), {
      headers: { ...JSON_HEADERS, "cache-control": "public, max-age=8" },
    });
    ctx.waitUntil(cache.put(key, res.clone()));
    return res;
  }
  return json({ error: "Brak danych ADS-B (źródła niedostępne)", ac: [] }, 502);
}

function clamp(v, a, b) { return Math.min(b, Math.max(a, v)); }

// ---------- Raporty odbioru ----------
export class ReportsDO {
  constructor(state, env) {
    this.state = state;
    this.sql = state.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS reports (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      t INTEGER NOT NULL, station TEXT NOT NULL, heard INTEGER NOT NULL, q INTEGER,
      lat REAL NOT NULL, lon REAL NOT NULL, radio TEXT, ant TEXT, place TEXT, note TEXT, nick TEXT, ipk TEXT
    )`);
    this.sql.exec(`CREATE INDEX IF NOT EXISTS reports_t ON reports(t)`);
    this.recent = new Map(); // ip -> [timestamps]
  }

  async fetch(request) {
    if (request.method === "GET") {
      const url = new URL(request.url);
      const since = parseInt(url.searchParams.get("since") || "0", 10) || 0;
      const station = (url.searchParams.get("station") || "").slice(0, 40);
      const rows = station
        ? this.sql.exec(`SELECT id,t,station,heard,q,lat,lon,radio,ant,place,note,nick FROM reports WHERE t>? AND station=? ORDER BY t DESC LIMIT 2000`, since, station).toArray()
        : this.sql.exec(`SELECT id,t,station,heard,q,lat,lon,radio,ant,place,note,nick FROM reports WHERE t>? ORDER BY t DESC LIMIT 2000`, since).toArray();
      return json({ reports: rows });
    }
    if (request.method === "POST") {
      const ip = request.headers.get("cf-connecting-ip") || "x";
      const now = Date.now();
      const arr = (this.recent.get(ip) || []).filter((t) => now - t < 60_000);
      if (arr.length >= 10) return json({ error: "Za dużo raportów naraz – spróbuj za minutę." }, 429);
      let b;
      try { b = await request.json(); } catch { return json({ error: "Zły format" }, 400); }
      const list = Array.isArray(b) ? b.slice(0, 20) : [b];
      const saved = [];
      for (const r of list) {
        const v = validate(r);
        if (v.error) return json(v, 400);
        const ipk = await hash(ip);
        const cur = this.sql.exec(
          `INSERT INTO reports (t,station,heard,q,lat,lon,radio,ant,place,note,nick,ipk) VALUES (?,?,?,?,?,?,?,?,?,?,?,?) RETURNING id`,
          v.t, v.station, v.heard, v.q, v.lat, v.lon, v.radio, v.ant, v.place, v.note, v.nick, ipk
        ).one();
        saved.push(cur.id);
        arr.push(now);
      }
      this.recent.set(ip, arr);
      return json({ ok: true, ids: saved });
    }
    return json({ error: "method" }, 405);
  }
}

function str(v, n) { return typeof v === "string" ? v.replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, n) : ""; }

function validate(r) {
  if (!r || typeof r !== "object") return { error: "Brak danych" };
  const station = str(r.station, 40);
  if (!/^[a-z0-9-]{2,40}$/.test(station)) return { error: "Zła stacja" };
  const lat = Number(r.lat), lon = Number(r.lon);
  if (!(lat > 48.5 && lat < 51.5 && lon > 18 && lon < 22)) return { error: "Lokalizacja poza obszarem (Małopolska i okolice)" };
  const heard = r.heard ? 1 : 0;
  const q = heard ? Math.max(1, Math.min(5, parseInt(r.q, 10) || 3)) : 0;
  let t = parseInt(r.t, 10) || Date.now();
  if (t > Date.now() + 60_000 || t < Date.now() - 30 * 864e5) t = Date.now();
  const radio = ["k6", "dm32", "inne"].includes(r.radio) ? r.radio : "inne";
  const ant = ["fabryczna", "nagoya", "zewnetrzna", "samochodowa"].includes(r.ant) ? r.ant : "fabryczna";
  const place = ["ulica", "budynek", "balkon", "wzgorze", "samochod"].includes(r.place) ? r.place : "ulica";
  return {
    station, heard, q, t, radio, ant, place,
    lat: Math.round(lat * 1000) / 1000, lon: Math.round(lon * 1000) / 1000, // ~100 m – bez dokładnego adresu
    note: str(r.note, 200), nick: str(r.nick, 20),
  };
}

async function hash(s) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("ck-salt-" + s));
  return [...new Uint8Array(d)].slice(0, 6).map((x) => x.toString(16).padStart(2, "0")).join("");
}
