(function () {
  "use strict";
  const RYNEK = [50.0617, 19.9373];
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const LS = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
  };

  // ---------- stan ----------
  let me = RYNEK.slice(), meIsGps = false;
  const activeCats = new Set(LS.get("ck_cats", Object.keys(CATS)));
  // nowe kategorie (np. po podziale „Inne służby”) włączone domyślnie także u osób z zapisanymi filtrami
  {
    const known = LS.get("ck_cats_known", ["lot", "amat", "sat", "kolej", "psp", "med", "sluzby", "firmy", "pmr"]);
    for (const k of Object.keys(CATS)) if (!known.includes(k)) activeCats.add(k);
    for (const k of [...activeCats]) if (!CATS[k]) activeCats.delete(k);
    LS.set("ck_cats_known", Object.keys(CATS)); LS.set("ck_cats", [...activeCats]);
  }
  let radio = LS.get("ck_radio", "all");
  const picked = new Set(LS.get("ck_picked", []));
  let focusId = null;
  let reports = LS.get("ck_reports_cache", []);
  const losCache = new Map(); // id -> wynik
  const PLACE = { ulica: { f: 1, h: 1.5 }, balkon: { f: 1.3, h: 10 }, wysoko: { f: 1.7, h: 35 }, wzgorze: { f: 1.6, h: 1.5 }, samochod: { f: 1.35, h: 2 } };
  const ANT = { fabryczna: 1, nagoya: 1.25 };
  // Moc wypromieniowana nadajników [dBm EIRP], gdy stacja nie ma własnej (pole erp w data.js)
  const EIRP = { lot: 46, amat: 46, kolej: 43, psp: 46, med: 46, pol: 44, sm: 42, gopr: 44, kryzys: 44, lasy: 44, firmy: 42, pmr: 27, sat: 40 };
  const modelable = (s) => !s.local && s.cat !== "sat";
  $("place").value = LS.get("ck_place", "ulica");
  $("ant").value = LS.get("ck_ant", "fabryczna");
  $("ddate").textContent = DATA_DATE.split(" ")[0];

  const byId = Object.fromEntries(STATIONS.map((s) => [s.id, s]));

  // ---------- mapa ----------
  const map = L.map("map", { zoomControl: false }).setView([50.06, 19.94], 9);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 18, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).addTo(map);
  L.control.zoom({ position: "bottomleft" }).addTo(map);
  [40, 50].forEach((k) => L.circle(RYNEK, { radius: k * 1000, color: "#475569", weight: 1, dashArray: "4 6", fill: false, interactive: false }).addTo(map));
  const stLayer = L.layerGroup().addTo(map);
  const rangeLayer = L.layerGroup().addTo(map);
  const focusLayer = L.layerGroup().addTo(map);
  const repLayer = L.layerGroup().addTo(map);
  const planeLayer = L.layerGroup();
  let meMarker = null;

  // ---------- ikony kategorii (linie, kolor z kategorii) ----------
  const ICON_PATHS = {
    lot: '<path d="M21 15.5v-2l-8-5V3.8a1.5 1.5 0 0 0-3 0v4.7l-8 5v2l8-2.5v5l-2 1.5V21l3.5-1 3.5 1v-1.5l-2-1.5v-5z"/>',
    amat: '<path d="M12 21V11"/><circle cx="12" cy="9" r="1.6"/><path d="M8.5 12.5a5 5 0 0 1 0-7M15.5 5.5a5 5 0 0 1 0 7M5.7 15.3a9 9 0 0 1 0-12.6M18.3 2.7a9 9 0 0 1 0 12.6"/>',
    sat: '<rect x="9" y="9" width="6" height="6" rx="1" transform="rotate(45 12 12)"/><path d="M4 4l4 4M16 16l4 4M2.5 9.5l3-3 4 4-3 3zM14.5 21.5l3-3-4-4-3 3z"/>',
    kolej: '<rect x="6" y="3" width="12" height="13" rx="3"/><path d="M6 11h12M9 20l-2 2M15 20l2 2M9 16v2M15 16v2"/><circle cx="9.5" cy="13.5" r=".6"/><circle cx="14.5" cy="13.5" r=".6"/>',
    psp: '<path d="M12 22c4 0 7-2.8 7-7 0-4.5-4-7-4.5-11-2.5 2-3.5 4.5-3.5 6.5C10 9 9 8 8.5 6.5 6.5 8.5 5 11.5 5 15c0 4.2 3 7 7 7z"/>',
    med: '<rect x="3" y="3" width="18" height="18" rx="4"/><path d="M12 7.5v9M7.5 12h9"/>',
    pol: '<path d="M12 2.5l8 3v6c0 5-3.5 8.6-8 10-4.5-1.4-8-5-8-10v-6z"/><path d="M12 8l1.2 2.5 2.7.3-2 1.9.6 2.7L12 14l-2.5 1.4.6-2.7-2-1.9 2.7-.3z"/>',
    sm: '<path d="M3 21h18M5 21V9l7-5 7 5v12"/><path d="M10 21v-6h4v6"/>',
    gopr: '<path d="M2 20l7-12 4 6 3-4 6 10z"/><path d="M7.5 10.5l1.5 1.5 1.5-1.5"/>',
    kryzys: '<path d="M12 3l10 18H2z"/><path d="M12 10v5M12 18v.5"/>',
    lasy: '<path d="M12 2l6 9h-3.5l4.5 7H5l4.5-7H6z"/><path d="M12 18v4"/>',
    firmy: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2M3 13h18"/>',
    pmr: '<rect x="7" y="7" width="10" height="15" rx="2"/><path d="M14 7V2M10 11h4M10 14h4"/>',
  };
  const icon = (k, cls = "ico") => `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true">${ICON_PATHS[k] || ICON_PATHS.amat}</svg>`;
  // dekoracyjna „fala” – jaśniejsza, im mocniejszy sygnał (0–4)
  const WAVE_H = [5, 9, 6, 13, 8, 17, 11, 15, 7, 12, 5, 9, 4];
  function wave(n) {
    const lit = Math.round((n / 4) * WAVE_H.length);
    return `<svg class="wave" viewBox="0 0 ${WAVE_H.length * 5} 20" aria-hidden="true">${WAVE_H.map((h, i) =>
      `<rect x="${i * 5 + 1}" y="${10 - h / 2}" width="2.2" height="${h}" rx="1.1"${i < lit ? "" : ' class="d"'}/>`).join("")}</svg>`;
  }

  // ---------- narzędzia ----------
  const km = (a, b) => Terrain.distKm(a, b);
  function toast(t) { const e = $("toast"); e.textContent = t; e.classList.add("show"); clearTimeout(toast.t); toast.t = setTimeout(() => e.classList.remove("show"), 1800); }
  function effR(s) { return s.r * PLACE[$("place").value].f * ANT[$("ant").value]; }
  function txParams(s) {
    return { lat: s.pos[0], lon: s.pos[1], h: s.h || 25, eirp: s.erp ?? EIRP[s.cat] ?? 44, f: mainFreq(s), mode: s.mod };
  }
  function rxParams(f) {
    const pl = $("place").value, uhf = f > 300;
    const gain = pl === "samochod" ? 0 : $("ant").value === "nagoya" ? (uhf ? -2 : -4) : (uhf ? -4 : -7); // antena + ciało
    return { h: PLACE[pl].h, gain, car: pl === "samochod" };
  }
  const covKm = (s) => Math.min(70, Math.max(25, s.r * 1.6));
  function sigClass(m) { return m >= 20 ? ["in", "mocny sygnał"] : m >= 10 ? ["in", "dobry sygnał"] : m >= 4 ? ["edge", "słaby sygnał"] : m >= 0 ? ["edge", "na granicy słyszalności"] : ["out", "za słaby sygnał"]; }
  function status(s) {
    if (s.radio === "none") return { d: null, cls: "out", txt: "nie do odsłuchu" };
    if (s.local) return { d: null, cls: "in", txt: s.cat === "sat" ? "podczas przelotu" : "lokalnie, do ~" + s.r + " km" };
    const d = km(me, s.pos), pr = losCache.get(s.id);
    if (pr && !pr.err) { const [cls, txt] = sigClass(pr.margin); return { d, cls, txt }; }
    const r = effR(s);
    if (d <= r * 0.75) return { d, cls: "in", txt: "w zasięgu (szac.)" };
    if (d <= r * 1.25) return { d, cls: "edge", txt: "na granicy (szac.)" };
    return { d, cls: "out", txt: "raczej poza zasięgiem" };
  }
  function radioOk(s) {
    if (radio === "k6") return s.radio !== "dm32";
    return true;
  }
  function mainFreq(s) { return s.chans && s.chans[0] ? s.chans[0][0] : parseFloat(s.f); }
  function repStats(id) {
    let y = 0, n = 0, near = 0;
    for (const r of reports) if (r.station === id) { r.heard ? y++ : n++; if (r.heard && km(me, [r.lat, r.lon]) < 5) near++; }
    return { y, n, near };
  }
  function matches(s, q) {
    if (!q) return true;
    q = q.toLowerCase().replace(",", ".");
    const num = parseFloat(q);
    if (!isNaN(num) && /^\d/.test(q)) {
      if ((s.chans || []).some((c) => c[0].toFixed(4).startsWith(q) || (c[4] && c[4].toFixed(4).startsWith(q)))) return true;
      if ((s.f + " " + (s.dial || "")).replace(/,/g, ".").includes(q)) return true;
    }
    const strip = (t) => t.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/ł/g, "l");
    return strip([s.name, s.note, s.dial, CATS[s.cat].name, s.id].join(" ")).includes(strip(q));
  }

  // ---------- "Teraz włącz" ----------
  function activeNow(s, now) {
    const h = now.getHours(), dow = now.getDay(), mon = now.getMonth() + 1;
    switch (s.when) {
      case "always": return [1, "nadaje cały czas"];
      case "day": return h >= 6 && h < 23 ? [0.8, "ruch w ciągu dnia"] : [0.25, "w nocy mało ruchu"];
      case "weekend": return (dow === 0 || dow === 6) && h >= 9 && h < 18 && mon >= 4 && mon <= 10 ? [0.7, "weekend w sezonie"] : [0.05, "głównie weekendy IV–X"];
      case "pass": return [0.02, "tylko przy przelocie"];
      default: return [0.15, "sporadycznie"];
    }
  }
  function renderNow() {
    const now = new Date();
    $("nowwhen").textContent = now.toLocaleTimeString("pl-PL", { hour: "2-digit", minute: "2-digit" }) ;
    const confW = { pewna: 1, prawdopodobna: 0.75, stara: 0.4 };
    const stW = { in: 1, edge: 0.55, out: 0.1 };
    const scored = STATIONS.filter(radioOk).map((s) => {
      const st = status(s), [a, why] = activeNow(s, now), rs = repStats(s.id);
      let sc = a * stW[st.cls] * confW[s.conf] * (s.local ? 0.6 : 1) + Math.min(rs.near, 5) * 0.08 - (rs.n > rs.y + 2 ? 0.2 : 0);
      return { s, sc, why: rs.near ? `${why} · ${rs.near} raport(y) obok` : why };
    }).sort((a, b) => b.sc - a.sc);
    const seen = new Set(), top = [];
    for (const x of scored) { const k = mainFreq(x.s).toFixed(3); if (seen.has(k)) continue; seen.add(k); top.push(x); if (top.length === 6) break; }
    $("nowlist").innerHTML = top.map(({ s, why }) => `<div class="nowitem" style="--c:${CATS[s.cat].color}" data-id="${s.id}">
      <div class="nt"><div class="f">${esc((s.dial && /^[\d.]+$/.test(s.dial) ? s.dial : mainFreq(s).toFixed(4).replace(/0+$/, "").replace(/\.$/, ".0")))} <small>MHz</small></div>
      <div class="n">${esc(s.name)} <span>· ${esc(why)}</span></div></div>${wave(level(status(s), losCache.get(s.id)))}</div>`).join("");
    $("nowlist").querySelectorAll(".nowitem").forEach((el) => (el.onclick = () => focus(el.dataset.id, true)));
  }

  // ---------- filtry ----------
  const cats = $("cats");
  const setAllCats = (on) => {
    for (const k of Object.keys(CATS)) on ? activeCats.add(k) : activeCats.delete(k);
    cats.querySelectorAll(".chip.cat").forEach((b) => b.classList.toggle("off", !on));
    LS.set("ck_cats", [...activeCats]); render();
  };
  [["wszystkie", true], ["żadna", false]].forEach(([n, on]) => {
    const b = document.createElement("button");
    b.className = "allnone"; b.textContent = n; b.onclick = () => setAllCats(on);
    $("catall").appendChild(b);
  });
  Object.entries(CATS).forEach(([k, c]) => {
    const b = document.createElement("button");
    b.className = "chip cat" + (activeCats.has(k) ? "" : " off");
    b.style.setProperty("--c", c.color);
    b.innerHTML = `${icon(k)}<span>${c.name}</span>`;
    b.onclick = () => { activeCats.has(k) ? activeCats.delete(k) : activeCats.add(k); b.classList.toggle("off"); LS.set("ck_cats", [...activeCats]); render(); };
    cats.appendChild(b);
  });
  const radios = $("radios");
  [["k6", "Baofeng K6"], ["dm32", "DM-32 (DMR)"], ["all", "Oba radia"]].forEach(([k, n]) => {
    const b = document.createElement("button");
    b.className = "segb" + (k === radio ? " sel" : ""); b.textContent = n; b.dataset.k = k;
    b.onclick = () => { radio = k; LS.set("ck_radio", k); [...radios.children].forEach((x) => x.classList.toggle("sel", x.dataset.k === k)); render(); };
    radios.appendChild(b);
  });
  $("onlyIn").onchange = render;
  $("q").oninput = () => { clearTimeout(render.t); render.t = setTimeout(render, 150); };
  $("place").onchange = () => { LS.set("ck_place", $("place").value); recalc(); };
  $("ant").onchange = () => { LS.set("ck_ant", $("ant").value); recalc(); };
  function recalc() { runPredict(); if (focusId) focus(focusId, false); }

  $("locate").onclick = () => {
    const w = $("where");
    if (!navigator.geolocation) { w.textContent = "Brak GPS w przeglądarce"; return; }
    w.textContent = "Szukam…";
    navigator.geolocation.getCurrentPosition((p) => {
      me = [p.coords.latitude, p.coords.longitude]; meIsGps = true;
      map.setView(me, 10); runPredict();
    }, () => { w.textContent = "Nie udało się pobrać lokalizacji – sprawdź zgodę na lokalizację."; }, { enableHighAccuracy: true, timeout: 12000 });
  };

  // ---------- poziom sygnału w Twoim miejscu (teren + zabudowa) ----------
  let predGen = 0;
  const whereBase = () => meIsGps ? `Liczę od Twojej lokalizacji (${km(RYNEK, me).toFixed(1)} km od Rynku)` : "Liczę od Rynku Głównego";
  async function runPredict() {
    const gen = ++predGen, w = $("where");
    if (losCache.size) { losCache.clear(); render(); } // przy starcie lista jest już narysowana
    const cand = STATIONS.filter((s) => modelable(s) && km(me, s.pos) < 90);
    w.textContent = whereBase() + " · liczę sygnał z terenu i zabudowy…";
    try {
      const res = await Terrain.points(cand.map((s) => ({ tx: txParams(s), rx: rxParams(mainFreq(s)), to: me })), null,
        (p) => { if (gen === predGen) w.textContent = whereBase() + ` · liczę sygnał… ${Math.round(p * 100)}%`; });
      if (gen !== predGen) return;
      cand.forEach((s, i) => losCache.set(s.id, res[i]));
      w.textContent = whereBase() + " · sygnał policzony z terenu i zabudowy";
    } catch (e) {
      if (gen !== predGen) return;
      w.textContent = whereBase() + " · brak danych terenu (offline?) – pokazuję szacunek";
    }
    render();
  }
  // poziom sygnału: 0–4 kreski
  function level(st, l) {
    if (l && !l.err) return l.margin >= 20 ? 4 : l.margin >= 10 ? 3 : l.margin >= 4 ? 2 : l.margin >= 0 ? 1 : 0;
    return st.cls === "in" ? 3 : st.cls === "edge" ? 1 : 0;
  }
  function bars(st, l) {
    let n;
    if (l && !l.err) n = l.margin >= 20 ? 4 : l.margin >= 10 ? 3 : l.margin >= 4 ? 2 : l.margin >= 0 ? 1 : 0;
    else n = st.cls === "in" ? 3 : st.cls === "edge" ? 1 : 0;
    return `<span class="bars b${n}" aria-hidden="true"><i></i><i></i><i></i><i></i></span>`;
  }
  function losMeta(id) {
    const l = losCache.get(id);
    if (!l) return [];
    if (l.err) return ["teren: brak danych"];
    const tip = `Zapas ${l.margin} dB ponad próg słyszalności · przeszkody na trasie: ${l.Lb} dB · zabudowa wokół Ciebie: ${l.lc} dB`;
    if (l.Lb >= 15 && l.at > 0) return [`<span title="${tip}">przeszkoda ~${l.at} km od nadajnika</span>`];
    if (l.Lb < 6) return [`<span title="${tip}">w zasięgu wzroku</span>`];
    return [`<span title="${tip}">teren częściowo zasłania</span>`];
  }

  function updLoc() {
    $("locname").textContent = meIsGps ? "Twoja lokalizacja" : "Rynek Główny, Kraków";
    $("locant").textContent = "Antena " + $("ant").selectedOptions[0].text.toLowerCase();
    $("locradio").textContent = (radio === "k6" ? "Baofeng K6" : radio === "dm32" ? "Baofeng DM-32" : "Baofeng K6 / DM-32") + " · " + $("place").selectedOptions[0].text;
  }
  const tick = () => { $("clock").textContent = new Date().toLocaleTimeString("pl-PL", { hour: "2-digit", minute: "2-digit" }); };
  tick(); setInterval(tick, 10000);
  const setHdr = () => { document.documentElement.style.setProperty("--hdr", document.querySelector(".hdr").offsetHeight + "px"); map.invalidateSize(); };
  addEventListener("resize", setHdr); setHdr();

  // ---------- render ----------
  function drawStations(items) {
    stLayer.clearLayers(); rangeLayer.clearLayers();
    if (meMarker) map.removeLayer(meMarker);
    meMarker = L.circleMarker(me, { radius: 7, color: "#fff", weight: 2, fillColor: "#38bdf8", fillOpacity: 1 }).addTo(map).bindPopup(meIsGps ? "Ty" : "Rynek Główny (punkt odniesienia)");
    const showR = $("tRanges").classList.contains("on"), drawn = new Set();
    items.forEach(({ s }) => {
      if (s.local) return;
      const c = CATS[s.cat].color;
      if (showR) {
        const key = s.pos.join() + s.r;
        if (!drawn.has(key)) { drawn.add(key); L.circle(s.pos, { radius: effR(s) * 1000, color: c, weight: 1, opacity: 0.5, fillColor: c, fillOpacity: 0.04, interactive: false }).addTo(rangeLayer); }
      }
      const pr = losCache.get(s.id);
      L.circleMarker(s.pos, { radius: 6, color: "#0b1220", weight: 1.5, fillColor: c, fillOpacity: 1, bubblingMouseEvents: false })
        .bindPopup(`<b>${esc(s.name)}</b><br>${esc(s.f)} MHz ${esc(s.mod)}<br>${pr && !pr.err ? `u Ciebie ≈ ${pr.dbm} dBm (${sigClass(pr.margin)[1]})` : `zasięg ~${Math.round(effR(s))} km (szacunek)`}`)
        .on("click", () => focus(s.id, false)).addTo(stLayer);
    });
  }

  const CONF_TXT = { pewna: "dane pewne", prawdopodobna: "dane prawdopodobne", stara: "dane stare" };
  function card(s, st) {
    const c = CATS[s.cat];
    const radioTxt = s.radio === "none" ? "szyfrowane – nie do odsłuchu" : s.radio === "dm32" ? "tylko DM-32" : "K6 + DM-32";
    const srcs = s.src.map((k) => `<a href="${esc(SOURCES[k].url)}" target="_blank" rel="noopener">${esc(SOURCES[k].name)}</a>`).join(" · ");
    const rs = repStats(s.id), l = losCache.get(s.id), n = level(st, l);
    const canPick = (s.chans || []).length > 0, isPicked = picked.has(s.id);
    const dbm = l && !l.err ? `${String(l.dbm).replace("-", "−")} dBm · ` : "";
    const tags = [CONF_TXT[s.conf] || s.conf, ...losMeta(s.id), radioTxt, s.tx ? "TX z licencją" : "tylko nasłuch"];
    if (rs.y + rs.n) tags.push(`raporty: ${rs.y} tak / ${rs.n} nie`);
    const long = s.f.length > 20;
    const unit = /^[\d.]+$/.test(s.f) ? `<small>MHz</small>` : "";
    return `<article class="card${isPicked ? " picked" : ""}${focusId === s.id ? " focus" : ""}" style="--c:${c.color}" data-id="${s.id}">
      <div class="top">${icon(s.cat)}<span>${esc(c.name)}</span>${st.d == null ? "" : `<span class="dist">· ${st.d.toFixed(1)} km${meIsGps ? "" : " od Rynku"}</span>`}</div>
      <div class="nm">${esc(s.name)}</div>
      <div class="fqrow">
        <div class="fq${long ? " long" : ""}" data-copy="${esc(s.dial && /^[\d.]+$/.test(s.dial) ? s.dial : mainFreq(s))}" title="Kliknij, żeby skopiować">${esc(s.f)}${long ? "" : unit}${long ? "" : `<span class="mod">${esc(s.mod)}</span>`}</div>
        ${s.radio === "none" ? "" : wave(n)}
      </div>
      ${long ? `<div class="modl">MHz · ${esc(s.mod)}</div>` : ""}
      <div class="sig ${st.cls}">${bars(st, l)}<span>${dbm}${esc(st.txt)}</span></div>
      ${s.dial && s.dial !== s.f ? `<div class="dial">Ustaw: <span>${esc(s.dial)}</span></div>` : ""}
      <div class="tags">${tags.map((x, i) => `<span class="tag${i === 0 ? " conf " + s.conf : ""}">${x}</span>`).join("")}</div>
      ${s.note ? `<p class="note">${esc(s.note)}</p>` : ""}
      <div class="src">Źródło: ${srcs}</div>
      <div class="acts">
        <button class="yes" data-act="yes"><svg viewBox="0 0 24 24"><path d="M4 9v6h4l5 4V5L8 9z"/><path d="M16 9a4 4 0 0 1 0 6M18.5 6.5a7.5 7.5 0 0 1 0 11" fill="none"/></svg>Słyszę</button>
        <button class="no" data-act="no"><svg viewBox="0 0 24 24"><path d="M4 9v6h4l5 4V5L8 9z"/><path d="M16 9l5 6M21 9l-5 6" fill="none"/></svg>Nie słyszę</button>
        ${modelable(s) ? '<button data-act="terrain"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" fill="none"/><path d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z" fill="none"/></svg>Mapa zasięgu</button>' : ""}
        ${canPick ? `<label class="pick"><input type="checkbox" data-act="pick" ${isPicked ? "checked" : ""}><svg viewBox="0 0 24 24"><path d="M12 3l2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 16.8 6.6 19.7l1.1-6.1-4.5-4.2 6.1-.8z"/></svg>Do radia</label>` : ""}
      </div></article>`;
  }

  function render() {
    const q = $("q").value.trim(), onlyIn = $("onlyIn").checked;
    let items = STATIONS.filter((s) => activeCats.has(s.cat) && radioOk(s) && matches(s, q)).map((s) => ({ s, st: status(s) }));
    if (onlyIn) items = items.filter((x) => x.st.cls !== "out");
    const rank = { in: 0, edge: 1, out: 2 };
    items.sort((a, b) => rank[a.st.cls] - rank[b.st.cls] || (!!a.s.local - !!b.s.local) || (a.st.d ?? 0) - (b.st.d ?? 0));
    drawStations(items);
    drawReports();
    const list = $("list");
    let bandHtml = "";
    const qn = parseFloat(q.replace(",", "."));
    if (/^\d{2,3}([.,]\d+)?$/.test(q) && qn >= 30 && qn <= 1000) {
      const b = bandOf(qn);
      bandHtml = `<div class="bandinfo"><b>${qn.toString()} MHz</b> – ${b ? esc(b[2]) + ` <small>(${b[0]}–${b[1]} MHz, ${esc(b[3])})</small>` : "brak danych o tym zakresie"}<br><small>Przeznaczenie pasma wg tabeli <a href="https://diver.net.pl/czestotliwosci" target="_blank" rel="noopener">diver.net.pl</a> – to nie znaczy, że ktoś tu na pewno nadaje w Krakowie.</small></div>`;
    }
    const nIn = items.filter((x) => x.st.cls !== "out").length;
    $("count").textContent = `(${items.length}, w zasięgu ${nIn})`;
    updLoc();
    list.innerHTML = bandHtml + (items.length ? items.map(({ s, st }) => card(s, st)).join("") : '<div class="empty">Nic nie pasuje do filtrów</div>');
    renderNow();
    updateExportBar();
  }

  // delegacja zdarzeń na liście
  $("list").addEventListener("click", (e) => {
    const cardEl = e.target.closest(".card"); if (!cardEl) return;
    const s = byId[cardEl.dataset.id];
    const act = e.target.dataset.act;
    if (e.target.closest(".fq")) {
      const v = e.target.closest(".fq").dataset.copy;
      (navigator.clipboard ? navigator.clipboard.writeText(String(v)) : Promise.reject()).then(() => toast("Skopiowano " + v), () => toast(String(v)));
      return;
    }
    if (e.target.tagName === "A") return;
    if (act === "pick") { e.target.checked ? picked.add(s.id) : picked.delete(s.id); LS.set("ck_picked", [...picked]); cardEl.classList.toggle("picked", e.target.checked); updateExportBar(); return; }
    if (e.target.closest("label")) return;
    if (act === "yes" || act === "no") return openReport(s, act === "yes");
    if (act === "terrain") return focus(s.id, true);
    if (!s.local) focusId === s.id ? unfocus() : focus(s.id, true);
  });

  const DEFAULT_LEGEND = "Dotknij stację na mapie lub na liście, żeby zobaczyć jej zasięg.";
  function unfocus() {
    if (!focusId) return;
    focusId = null; covGen++; focusLayer.clearLayers(); map.closePopup();
    $("legend").textContent = DEFAULT_LEGEND; $("tCovOff").hidden = true;
    drawReports(); document.querySelectorAll(".card.focus").forEach((e) => e.classList.remove("focus"));
  }
  $("tCovOff").onclick = unfocus;
  addEventListener("keydown", (e) => { if (e.key === "Escape" && focusId && !document.querySelector("dialog[open]")) unfocus(); });
  function focus(id, scroll) {
    const s = byId[id]; if (!s) return;
    focusId = id; focusLayer.clearLayers(); covGen++;
    document.querySelectorAll(".card.focus").forEach((e) => e.classList.remove("focus"));
    const ce = document.querySelector(`.card[data-id="${id}"]`); if (ce) ce.classList.add("focus");
    $("legend").innerHTML = `Pokazuję: <b>${esc(s.name)}</b> · raporty tylko dla tej stacji · <a href="#" id="unfocus">pokaż wszystko</a><div id="covinfo"></div>`;
    $("unfocus").onclick = (ev) => { ev.preventDefault(); unfocus(); };
    $("tCovOff").title = "Wyłącz nakładkę zasięgu: " + s.name + " (Esc)"; $("tCovOff").hidden = false;
    if (!s.local) {
      const c = CATS[s.cat].color;
      const circ = L.circle(s.pos, { radius: effR(s) * 1000, color: c, weight: 2, dashArray: "6 5", fillColor: c, fillOpacity: 0.06, interactive: false }).addTo(focusLayer);
      L.circleMarker(s.pos, { radius: 8, color: "#fff", weight: 2, fillColor: c, fillOpacity: 1, interactive: false }).addTo(focusLayer);
      map.fitBounds(L.latLng(s.pos).toBounds((modelable(s) ? covKm(s) : effR(s)) * 1700));
      if (modelable(s)) showCoverage(s, circ);
    }
    drawReports();
    if (scroll) { if (innerWidth >= 1000) { if (ce) ce.scrollIntoView({ behavior: "smooth", block: "nearest" }); } else $("mapwrap").scrollIntoView({ behavior: "smooth" }); }
  }

  // ---------- mapa zasięgu z terenu i zabudowy ----------
  const covCache = new Map(); // klucz -> {url, bounds, area, maxKm}
  let covGen = 0;
  const covKey = (s) => [s.id, $("place").value, $("ant").value].join("|");
  async function showCoverage(s, circ) {
    const gen = ++covGen, info = (h) => { if (gen === covGen && $("covinfo")) $("covinfo").innerHTML = h; };
    const key = covKey(s);
    let c = covCache.get(key);
    if (!c) {
      info(`<div class="covbar"><span style="width:0%"></span></div>Liczę zasięg z ukształtowania terenu i zabudowy…`);
      try {
        const maxKm = covKm(s);
        const r = await Terrain.coverage(txParams(s), rxParams(mainFreq(s)), maxKm, (p) => {
          const b = gen === covGen && document.querySelector("#covinfo .covbar span"); if (b) b.style.width = Math.round(p * 100) + "%";
        });
        const cv = document.createElement("canvas"); cv.width = cv.height = r.size;
        cv.getContext("2d").putImageData(new ImageData(r.img, r.size, r.size), 0, 0);
        const blob = await new Promise((ok) => cv.toBlob(ok));
        c = { url: URL.createObjectURL(blob), bounds: r.bounds, area: r.areaKm2, maxKm };
        covCache.set(key, c);
        if (covCache.size > 10) { const [k0, v0] = covCache.entries().next().value; URL.revokeObjectURL(v0.url); covCache.delete(k0); }
      } catch (e) {
        info("Nie udało się pobrać danych terenu – pokazuję szacunkowe kółko.");
        return;
      }
    }
    if (gen !== covGen || focusId !== s.id) return;
    focusLayer.removeLayer(circ);
    L.imageOverlay(c.url, c.bounds, { interactive: false, className: "covimg" }).addTo(focusLayer);
    L.circle(s.pos, { radius: c.maxKm * 1000, color: "#94a3b8", weight: 1, dashArray: "2 6", fill: false, interactive: false }).addTo(focusLayer);
    const pl = $("place").selectedOptions[0].textContent.trim();
    info(`<div class="covkey"><span><i style="background:#22c55e"></i>mocny</span><span><i style="background:#84cc16"></i>dobry</span><span><i style="background:#facc15"></i>słaby</span><span><i style="background:#f97316"></i>na granicy</span></div>
      Zasięg z terenu i zabudowy dla: ${esc(pl)}, ${$("ant").value === "nagoya" ? "Nagoya" : "antena fabryczna"}. Dotknij mapy, żeby sprawdzić sygnał w dowolnym miejscu.`);
  }
  map.on("click", async (e) => {
    const s = focusId && byId[focusId];
    if (!s || !modelable(s)) return;
    const to = [e.latlng.lat, e.latlng.lng];
    const pop = L.popup().setLatLng(e.latlng).setContent("Liczę…").openOn(map);
    try {
      const r = await Terrain.point(txParams(s), rxParams(mainFreq(s)), to);
      const [cls, txt] = sigClass(r.margin);
      pop.setContent(`<b>${esc(s.name)}</b><br><span class="tag ${cls === "in" ? "los-ok" : cls === "edge" ? "los-mid" : "los-bad"}">${txt}</span> ≈ ${r.dbm} dBm<br>
        <small>${r.D.toFixed(1)} km od nadajnika · przeszkody ${r.Lb} dB · zabudowa ${r.lc} dB${r.Lb >= 15 && r.at > 0 ? ` · zasłania ~${r.at} km od nadajnika` : ""}</small>`);
    } catch { pop.setContent("Brak danych terenu dla tego miejsca"); }
  });

  // ---------- raporty odbioru ----------
  function drawReports() {
    repLayer.clearLayers();
    if (!$("tReports").classList.contains("on")) return;
    const queued = LS.get("ck_queue", []);
    const all = reports.concat(queued.map((r) => ({ ...r, pending: true })));
    for (const r of all) {
      if (focusId && r.station !== focusId) continue;
      const s = byId[r.station]; if (!s || !activeCats.has(s.cat)) continue;
      const col = r.heard ? ["#ef4444", "#f97316", "#facc15", "#a3e635", "#22c55e"][Math.max(0, (r.q || 3) - 1)] : "#64748b";
      L.circleMarker([r.lat, r.lon], { radius: r.heard ? 5 : 4, color: r.heard ? "#0b1220" : "#f87171", weight: r.heard ? 1 : 2, fillColor: col, fillOpacity: r.pending ? 0.5 : 0.95, bubblingMouseEvents: false })
        .bindPopup(`<b>${esc(s.name)}</b><br>${r.heard ? "słychać, jakość " + r.q + "/5" : "nie słychać"} · ${esc((r.radio || "").toUpperCase())}<br>${new Date(r.t).toLocaleString("pl-PL")}${r.note ? "<br>„" + esc(r.note) + "”" : ""}${r.nick ? "<br>— " + esc(r.nick) : ""}${r.pending ? "<br><i>czeka na wysłanie</i>" : ""}`)
        .addTo(repLayer);
    }
  }
  async function loadReports() {
    try {
      const since = Date.now() - 180 * 864e5;
      const r = await fetch("/api/reports?since=" + since, { cache: "no-store" });
      if (!r.ok) throw 0;
      reports = (await r.json()).reports || [];
      LS.set("ck_reports_cache", reports.slice(0, 1500));
      render();
    } catch { /* offline – zostaje kopia */ }
  }
  async function flushQueue() {
    const q = LS.get("ck_queue", []);
    if (!q.length || !navigator.onLine) return;
    try {
      const r = await fetch("/api/reports", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(q) });
      if (r.ok) { LS.set("ck_queue", []); toast(`Wysłano ${q.length} raport(y)`); loadReports(); }
    } catch {}
  }

  let repCtx = null, repQ = 3;
  const stars = $("stars");
  for (let i = 1; i <= 5; i++) {
    const b = document.createElement("button"); b.type = "button"; b.textContent = i;
    b.onclick = () => { repQ = i; [...stars.children].forEach((x, j) => x.classList.toggle("on", j < i)); };
    stars.appendChild(b);
  }
  function openReport(s, heard) {
    if (!meIsGps) {
      toast("Najpierw ustaw lokalizację");
      $("locate").click();
      return;
    }
    repCtx = { s, heard };
    $("rtitle").textContent = (heard ? "Słyszę: " : "Nie słyszę: ") + s.name;
    $("rheardwrap").style.display = heard ? "" : "none";
    repQ = 3; [...stars.children].forEach((x, j) => x.classList.toggle("on", j < 3));
    $("rradio").value = LS.get("ck_lastradio", s.radio === "dm32" ? "dm32" : "dm32");
    $("rnick").value = LS.get("ck_nick", "");
    $("rnote").value = "";
    $("rloc").textContent = `Pozycja: ${me[0].toFixed(3)}, ${me[1].toFixed(3)} (zaokrąglona) · miejsce: ${$("place").selectedOptions[0].text} · ${$("ant").selectedOptions[0].text}`;
    $("dlg").showModal();
  }
  $("dlg").addEventListener("close", async () => {
    if ($("dlg").returnValue !== "ok" || !repCtx) return;
    const rep = {
      station: repCtx.s.id, heard: repCtx.heard, q: repCtx.heard ? repQ : 0, t: Date.now(),
      lat: Math.round(me[0] * 1000) / 1000, lon: Math.round(me[1] * 1000) / 1000,
      radio: $("rradio").value, ant: $("ant").value, place: $("place").value === "wysoko" ? "budynek" : $("place").value,
      note: $("rnote").value.trim(), nick: $("rnick").value.trim(),
    };
    LS.set("ck_lastradio", rep.radio); LS.set("ck_nick", rep.nick);
    const q = LS.get("ck_queue", []); q.push(rep); LS.set("ck_queue", q);
    drawReports(); toast("Zapisano raport");
    await flushQueue();
    render();
  });
  $("tReports").onclick = (e) => { e.currentTarget.classList.toggle("on"); drawReports(); };
  $("tRanges").onclick = (e) => { e.currentTarget.classList.toggle("on"); render(); };

  // ---------- samoloty ----------
  const HELI = /^(B06|B06T|B407|B412|B429|B505|EC20|EC30|EC35|EC45|EC55|H125|H130|H135|H145|H160|AS50|AS55|AS65|A109|A119|A139|A169|AW09|AW39|S70|S76|S92|H60|W3|MI2|MI8|MI17|R22|R44|R66|K226|SW4|BK17)$/i;
  let planeTimer = null;
  $("tPlanes").onclick = (e) => {
    const on = e.currentTarget.classList.toggle("on");
    $("tNotify").hidden = !on;
    if (on) { trailLayer.addTo(map); planeLayer.addTo(map); loadPlanes(); planeTimer = setInterval(loadPlanes, 10000); }
    else { clearInterval(planeTimer); clearInterval(animTimer); animTimer = null; map.removeLayer(planeLayer); map.removeLayer(trailLayer); planeLayer.clearLayers(); trailLayer.clearLayers(); planes.clear(); selHex = null; $("overhead").hidden = true; }
  };
  // sylwetki z góry (dziób do góry, obracane wg kursu)
  const AC_JET = '<path d="M12 1.8c.9 0 1.4 1 1.4 2.2v5.1l8 4.7v2.1l-8-2.4v4.6l2.3 1.7v1.6L12 20.4l-3.7 1v-1.6l2.3-1.7v-4.6l-8 2.4v-2.1l8-4.7V4c0-1.2.5-2.2 1.4-2.2z"/>';
  const AC_LIGHT = '<path d="M12 3c.7 0 1.1.8 1.1 1.7V8.6h8.1v2.3l-8.1 1v4.6l2.6 1.3v1.8l-3.7-.6-3.7.6v-1.8l2.6-1.3v-4.6l-8.1-1V8.6h8.1V4.7C10.9 3.8 11.3 3 12 3z"/>';
  const AC_HELI = '<circle class="disc" cx="12" cy="10" r="9"/><path d="M12 5.6c2 0 3.2 1.9 3.2 4.4 0 2.2-1 3.8-2.1 4.4v5.2h2.5v1.8H8.4v-1.8h2.5v-5.2c-1.1-.6-2.1-2.2-2.1-4.4 0-2.5 1.2-4.4 3.2-4.4z"/><path class="rotor" d="M3 10h18M12 1v18"/>';
  const LIGHT = /^(C15\d|C17\d|C18\d|C20\d|C21\d|P28\w|PA\d\d|DA\d\d|DA4\w|SR2\d|EV97|EVSS|WT9|WT10|S22T|NG5|SIRA|TB\d+|M20\w|BE\d\d|AAT3|ULAC|GLID|ZLIN|Z\d\d\d|PNR\d|VL3|DV20|AT\d)$/i;
  // Samoloty poruszają się płynnie: między odświeżeniami (co 10 s) pozycja jest przewidywana z prędkości i kursu,
  // a po nowych danych ewentualna różnica wygasza się przez 2 s zamiast skoku.
  const trailLayer = L.layerGroup();
  // ślad zbierany w tle dla wszystkich maszyn, rysowany tylko dla klikniętej
  let selHex = null;
  const selLine = L.polyline([], { weight: 3, opacity: 0.85, interactive: false });
  const selDots = L.layerGroup();
  function showTrail(hex) {
    selHex = hex; selDots.clearLayers();
    const p = hex && planes.get(hex);
    if (!p || !p.trail.length) { trailLayer.removeLayer(selLine); trailLayer.removeLayer(selDots); return; }
    selLine.setStyle({ color: p.col }).setLatLngs(p.trail.concat([p.m.getLatLng()]));
    // punkty co ~1 min, żeby było widać tempo lotu
    p.trail.forEach((q, i) => { if (i % 6 === 0) L.circleMarker(q, { radius: 2.5, color: p.col, weight: 1, fillOpacity: 1, interactive: false }).addTo(selDots); });
    trailLayer.addLayer(selLine); trailLayer.addLayer(selDots);
  }
  const KIND_TXT = { emerg: "ALARM", lpr: "LPR", pol: "POLICJA", sg: "SG", mil: "WOJSKO" };
  // Lotnictwo Policji: rejestracje państwowe SN-xxXP (baza tar1090-db, XII 2026); SG: xxXG
  const POL_REG = { "48f3a5": "SN-73XP", "48f3a6": "SN-74XP", "48f3a7": "SN-80XP", "48f3a8": "SN-81XP", "48f3a9": "SN-82XP", "48f3ab": "SN-83XP", "48f3ac": "SN-84XP", "48f3ad": "SN-85XP", "48f3ae": "SN-86XP" };
  const POL_HEX = new Set(Object.keys(POL_REG));
  const EMERG = { "7700": "awaria / niebezpieczeństwo", "7600": "utrata łączności radiowej", "7500": "bezprawne przejęcie" };
  const KIND_LONG = {
    emerg: (a) => `ALARM: ${EMERG[a.squawk] || a.emerg || "sytuacja awaryjna"} (${esc(a.squawk || a.emerg)})`,
    lpr: () => "Lotnicze Pogotowie Ratunkowe",
    pol: () => "Lotnictwo Policji",
    sg: () => "Straż Graniczna",
    mil: (a) => { const m = milInfo(a); return `Lot wojskowy · ${m.branch || "wojsko " + (m.c ? m.c[4] : "")}${m.c && m.branch && !m.branch.startsWith(m.c[3].split(" ")[0]) && !m.branch.includes(m.c[3]) ? " (" + m.c[3] + ")" : ""}`; },
  };
  // Kraj z adresu ICAO (pule 24-bit przydzielone państwom) – nazwy w dopełniaczu: „Wojsko Polski”
  const ICAO_CC = [
    [0x488000, 0x48ffff, "PL", "Polska", "Polski"], [0x3c0000, 0x3fffff, "DE", "Niemcy", "Niemiec"], [0xa00000, 0xafffff, "US", "USA", "USA"],
    [0x400000, 0x43ffff, "GB", "Wielka Brytania", "Wielkiej Brytanii"], [0x498000, 0x49ffff, "CZ", "Czechy", "Czech"], [0x505c00, 0x505fff, "SK", "Słowacja", "Słowacji"],
    [0x470000, 0x477fff, "HU", "Węgry", "Węgier"], [0x440000, 0x447fff, "AT", "Austria", "Austrii"], [0x508000, 0x50ffff, "UA", "Ukraina", "Ukrainy"],
    [0x503c00, 0x503fff, "LT", "Litwa", "Litwy"], [0x502c00, 0x502fff, "LV", "Łotwa", "Łotwy"], [0x511000, 0x5113ff, "EE", "Estonia", "Estonii"],
    [0x4a0000, 0x4a7fff, "RO", "Rumunia", "Rumunii"], [0x450000, 0x457fff, "BG", "Bułgaria", "Bułgarii"], [0x380000, 0x3bffff, "FR", "Francja", "Francji"],
    [0x300000, 0x33ffff, "IT", "Włochy", "Włoch"], [0x340000, 0x37ffff, "ES", "Hiszpania", "Hiszpanii"], [0x480000, 0x487fff, "NL", "Holandia", "Holandii"],
    [0x448000, 0x44ffff, "BE", "Belgia", "Belgii"], [0x458000, 0x45ffff, "DK", "Dania", "Danii"], [0x4a8000, 0x4affff, "SE", "Szwecja", "Szwecji"],
    [0x478000, 0x47ffff, "NO", "Norwegia", "Norwegii"], [0x460000, 0x467fff, "FI", "Finlandia", "Finlandii"], [0x4b8000, 0x4bffff, "TR", "Turcja", "Turcji"],
    [0x4b0000, 0x4b7fff, "CH", "Szwajcaria", "Szwajcarii"], [0xc00000, 0xc3ffff, "CA", "Kanada", "Kanady"], [0x4d0000, 0x4d03ff, "NATO", "NATO (rej. Luksemburg)", "NATO"],
    [0x100000, 0x1fffff, "RU", "Rosja", "Rosji"], [0x510000, 0x5103ff, "BY", "Białoruś", "Białorusi"], [0x468000, 0x46ffff, "GR", "Grecja", "Grecji"],
    [0x490000, 0x497fff, "PT", "Portugalia", "Portugalii"], [0x501c00, 0x501fff, "HR", "Chorwacja", "Chorwacji"], [0x506c00, 0x506fff, "SI", "Słowenia", "Słowenii"],
    [0x4ca000, 0x4cafff, "IE", "Irlandia", "Irlandii"], [0x738000, 0x73ffff, "IL", "Izrael", "Izraela"], [0x7c0000, 0x7fffff, "AU", "Australia", "Australii"],
  ];
  function country(hex) {
    const n = parseInt(hex, 16);
    return ICAO_CC.find((c) => n >= c[0] && n <= c[1]) || null;
  }
  // Znaki wywoławcze sił zbrojnych (prefiks ICAO)
  const MIL_CS = {
    PLF: "Siły Powietrzne RP", RCH: "Siły Powietrzne USA – transport (REACH)", SAM: "Siły Powietrzne USA – loty specjalne",
    PAT: "Armia USA – transport", CNV: "Marynarka Wojenna USA", RRR: "Królewskie Siły Powietrzne (RAF)", GAF: "Luftwaffe (Niemcy)",
    GAM: "Wojska Lądowe Niemiec", CEF: "Siły Powietrzne Czech", HUF: "Siły Powietrzne Węgier", NATO: "NATO – AWACS",
    CFC: "Siły Zbrojne Kanady", FAF: "Siły Powietrzne Francji", IAM: "Siły Powietrzne Włoch", BAF: "Siły Powietrzne Belgii",
    NAF: "Siły Powietrzne Holandii", SVF: "Siły Zbrojne Szwecji",
  };
  function milInfo(a) {
    const cs = (a.flight || "").toUpperCase(), pre = Object.keys(MIL_CS).find((p) => cs.startsWith(p));
    const c = country(a.hex);
    let branch = pre ? MIL_CS[pre] : "";
    if (!branch && c && c[2] === "PL") branch = HELI.test(a.type || "") || a.cat === "A7" ? "Wojsko Polskie – śmigłowiec" : "Wojsko Polskie";
    return { c, branch, byCs: !!pre };
  }

  // LPR: śmigłowce SP-HX* i znaki „LPR…”; wojsko: flaga z bazy ADS-B; alarm: squawk 7700/7600/7500
  function special(a) {
    if (EMERG[a.squawk] || a.emerg) return "emerg";
    if (POL_HEX.has(a.hex) || /^SN-?\d+XP$/i.test(a.reg || "")) return "pol";
    if (/^S[NP]-?\d+XG$/i.test(a.reg || "")) return "sg";
    if (/^SP-?HX/i.test(a.reg || "") || /^SPHX/i.test(a.flight || "") || /^LPR/i.test(a.flight || "")) return "lpr";
    if (a.mil || milInfo(a).byCs) return "mil";
    return "";
  }
  // najbliższe podejście do Ciebie w ciągu 5 min (lot po prostej)
  function cpa(a) {
    if (!a.gs || a.gs < 30 || a.track == null || a.alt === 0) return null;
    const cl = Math.cos((me[0] * Math.PI) / 180);
    const x = (a.lon - me[1]) * 111320 * cl, y = (a.lat - me[0]) * 111320;
    const v = a.gs * 0.514444, tr = (a.track * Math.PI) / 180, vx = v * Math.sin(tr), vy = v * Math.cos(tr);
    const t = Math.min(Math.max(-(x * vx + y * vy) / (v * v), 0), 300);
    return { t, d: Math.hypot(x + vx * t, y + vy * t) / 1000 };
  }
  const notified = new Map();
  let notifyOn = LS.get("ck_notify", false);
  function notify(key, title, body) {
    const now = Date.now();
    if (notified.has(key) && now - notified.get(key) < 15 * 60000) return;
    notified.set(key, now);
    toast(title);
    if (!notifyOn || !("Notification" in window) || Notification.permission !== "granted") return;
    const opt = { body, tag: key, icon: "icons/icon-192.png" };
    if (navigator.serviceWorker && navigator.serviceWorker.controller) navigator.serviceWorker.ready.then((r) => r.showNotification(title, opt)).catch(() => {});
    else try { new Notification(title, opt); } catch {}
  }
  function checkAlerts() {
    const over = [];
    for (const p of planes.values()) {
      const a = p.a; if (!a) continue;
      const name = a.flight || a.reg || a.hex;
      if (p.kind === "emerg") notify("e" + a.hex, `Alarm: ${name} – squawk ${a.squawk || a.emerg}`, `${EMERG[a.squawk] || "sytuacja awaryjna"} · ${Math.round(km(me, [a.lat, a.lon]))} km od Ciebie`);
      const c = cpa(a);
      const low = a.alt != null && a.alt < 15000;
      if (c && low && c.d < 4) over.push({ p, a, name, c });
    }
    over.sort((x, y) => x.c.t - y.c.t);
    const el = $("overhead");
    el.hidden = !over.length;
    el.innerHTML = over.length ? `<div class="oh">Nad Tobą</div>` + over.slice(0, 4).map(({ p, a, name, c }) => {
      const when = c.t < 30 ? "teraz" : `za ~${Math.max(1, Math.round(c.t / 60))} min`;
      const alt = Math.round(a.alt * 0.3048);
      return `<div class="ohi" data-hex="${a.hex}"><b>${esc(name)}</b>${p.heli ? " · śmigłowiec" : ""}${p.kind ? ` · ${KIND_TXT[p.kind]}` : ""}<span>${when} · ${c.d.toFixed(1)} km od Ciebie · ${alt} m</span></div>`;
    }).join("") : "";
    el.querySelectorAll(".ohi").forEach((d) => (d.onclick = () => { const p = planes.get(d.dataset.hex); if (p) { map.panTo(p.m.getLatLng()); p.m.openPopup(); } }));
    for (const { a, name, c, p } of over) if (c.t < 150 && (p.heli || p.kind || a.alt < 5000))
      notify("o" + a.hex, `${name} nad Tobą ${c.t < 30 ? "teraz" : "za ~" + Math.max(1, Math.round(c.t / 60)) + " min"}`, `${p.heli ? "Śmigłowiec" : "Samolot"} na ${Math.round(a.alt * 0.3048)} m, minie ok. ${c.d.toFixed(1)} km od Ciebie`);
  }
  const setNotifyBtn = () => $("tNotify").classList.toggle("on", notifyOn && "Notification" in window && Notification.permission === "granted");
  $("tNotify").onclick = async () => {
    if (!("Notification" in window)) { toast("Ta przeglądarka nie obsługuje powiadomień"); return; }
    if (notifyOn && Notification.permission === "granted") { notifyOn = false; LS.set("ck_notify", false); setNotifyBtn(); toast("Powiadomienia wyłączone"); return; }
    const perm = Notification.permission === "granted" ? "granted" : await Notification.requestPermission();
    notifyOn = perm === "granted"; LS.set("ck_notify", notifyOn); setNotifyBtn();
    toast(notifyOn ? "Powiadomię o przelotach nad Tobą i alarmach (gdy strona jest otwarta)" : "Brak zgody na powiadomienia");
  };
  setNotifyBtn();
  const planes = new Map(); // hex -> { m, lat, lon, gs, track, t, off:[dlat,dlon], offT, html }
  function predict(p, now) {
    const dt = Math.min(Math.max((now - p.t) / 1000, 0), 40);
    if (!p.gs || p.track == null || dt === 0) return [p.lat, p.lon];
    const d = p.gs * 0.514444 * dt, tr = (p.track * Math.PI) / 180;
    return [p.lat + (d * Math.cos(tr)) / 111320, p.lon + (d * Math.sin(tr)) / (111320 * Math.cos((p.lat * Math.PI) / 180))];
  }
  function animPlanes() {
    if (document.hidden || !map.hasLayer(planeLayer)) return;
    const now = Date.now(), b = map.getBounds().pad(0.2);
    for (const p of planes.values()) {
      const [la, lo] = predict(p, now), k = Math.max(0, 1 - (now - p.offT) / 2000);
      const pos = [la + p.off[0] * k, lo + p.off[1] * k];
      if (b.contains(pos) || b.contains(p.m.getLatLng())) {
        p.m.setLatLng(pos);
        if (p.a && selHex === p.a.hex && p.trail.length) selLine.setLatLngs(p.trail.concat([pos]));
      }
    }
  }
  let animTimer = null;
  async function loadPlanes() {
    try {
      const c = map.getCenter();
      const r = await fetch(`/api/planes?lat=${c.lat.toFixed(1)}&lon=${c.lng.toFixed(1)}&nm=70`, { cache: "no-store" });
      const d = await r.json(), now = Date.now(), seen = new Set();
      for (const a of d.ac || []) {
        seen.add(a.hex);
        if (!a.reg && POL_REG[a.hex]) a.reg = POL_REG[a.hex];
        const altM = a.alt == null ? null : Math.round(a.alt * 0.3048);
        const fl = a.alt == null ? "?" : a.alt === 0 ? "ziemia" : a.alt >= 6000 ? "FL" + Math.round(a.alt / 100) : altM + " m";
        const heli = HELI.test(a.type || "") || a.cat === "A7";
        const kind = special(a);
        const small = !heli && (a.cat === "A1" || a.cat === "B1" || a.cat === "B4" || LIGHT.test(a.type || ""));
        const col = kind === "emerg" ? "#ff3b30" : kind === "lpr" ? "#ff5d73" : kind === "pol" ? "#4c8dff" : kind === "sg" ? "#3ecf8e" : kind === "mil" ? "#b79cff" : heli ? "#ff7a59" : a.alt != null && a.alt < 5000 ? "#f5a524" : a.alt != null && a.alt < 20000 ? "#f1e6c8" : "#9aa3b0";
        const path = heli ? AC_HELI : small ? AC_LIGHT : AC_JET;
        const vr = a.vr == null || a.alt === 0 ? "" : a.vr > 300 ? " ↑" : a.vr < -300 ? " ↓" : "";
        const mc = kind === "mil" ? milInfo(a).c : null;
        const badge = kind ? `<i class="kb ${kind}">${KIND_TXT[kind]}${mc ? " " + mc[2] : ""}</i>` : "";
        const html = (kind === "emerg" ? '<span class="ring"></span>' : "") + `<svg class="ac${heli ? " heli" : ""}${a.alt === 0 ? " gnd" : ""}" viewBox="0 0 24 24" style="--ac:${col}">${path}</svg>`
          + (a.alt === 0 && !kind ? "" : `<div class="plabel${kind ? " " + kind : ""}">${badge}<b>${esc(a.flight || a.reg || a.hex)}</b> ${fl}${vr}</div>`);
        const nearKrk = km([a.lat, a.lon], [50.0617, 19.9373]) < 20;
        const hint = heli ? (nearKrk ? "Śmigłowiec nad Krakowem: zwykle Wieża 123.250 (strefa lotniska), czasem Zbliżanie 121.075" : "Śmigłowiec poza miastem: zwykle Kraków Informacja 119.275 (FIS)")
          : a.alt != null && a.alt < 6000 ? "Prawdopodobnie Wieża 123.250 / Zbliżanie 121.075" : "Wysoko – ruch przelotowy (kontrola obszaru), na lokalnych kanałach rzadko";
        const pop = `${kind ? `<span class="tag ${kind === "emerg" ? "out" : ""}">${KIND_LONG[kind](a)}</span><br>` : ""}<b>${esc(a.flight || "—")}</b> ${esc(a.type)} ${esc(a.reg)}${a.squawk ? " · squawk " + esc(a.squawk) : ""}<br>wysokość: ${fl}${altM ? " (" + altM + " m)" : ""}<br>prędkość: ${a.gs ? Math.round(a.gs * 1.852) + " km/h" : "?"}${country(a.hex) ? "<br>kraj rejestracji: " + country(a.hex)[3] : ""}<br><small>Ślad: od chwili włączenia warstwy (do 30 min), kropki co ~1 min</small><br><i>${hint}</i>`;
        const t = now - (a.age || 0) * 1000 - Math.min(Math.max(now - (d.time || now), 0), 20000);
        let p = planes.get(a.hex);
        if (!p) {
          const m = L.marker([a.lat, a.lon], { icon: L.divIcon({ className: "acwrap", iconSize: [26, 26], iconAnchor: [13, 13], html }) }).bindPopup(pop).addTo(planeLayer);
          p = { m, html, off: [0, 0], offT: 0, trail: [], col };
          const hex = a.hex;
          m.on("popupopen", () => showTrail(hex)).on("popupclose", () => { if (selHex === hex) showTrail(null); });
          planes.set(a.hex, p);
          Object.assign(p, { lat: a.lat, lon: a.lon, gs: a.alt === 0 ? 0 : a.gs, track: a.track, t });
        } else {
          const cur = p.m.getLatLng();
          Object.assign(p, { lat: a.lat, lon: a.lon, gs: a.alt === 0 ? 0 : a.gs, track: a.track, t });
          const [nl, nn] = predict(p, now);
          const dl = cur.lat - nl, dn = cur.lng - nn;
          // duży rozjazd (> ~3 km) – przeskok, mały – płynne wyrównanie
          p.off = Math.abs(dl) < 0.03 && Math.abs(dn) < 0.045 ? [dl, dn] : [0, 0]; p.offT = now;
          if (p.html !== html) { p.m.setIcon(L.divIcon({ className: "acwrap", iconSize: [26, 26], iconAnchor: [13, 13], html })); p.html = html; }
          p.m.setPopupContent(pop);
        }
        p.a = a; p.kind = kind; p.heli = heli;
        const last = p.trail[p.trail.length - 1];
        if (a.alt !== 0 && (!last || last[0] !== a.lat || last[1] !== a.lon)) p.trail.push([a.lat, a.lon]);
        while (p.trail.length > 180) p.trail.shift(); // do 30 min przy odświeżaniu co 10 s
        p.col = col;
        if (selHex === a.hex) showTrail(a.hex);
        const svg = p.m.getElement() && p.m.getElement().querySelector(".ac");
        if (svg && a.track != null) svg.style.transform = `rotate(${a.track}deg)`;
      }
      for (const [hex, p] of planes) if (!seen.has(hex)) { planeLayer.removeLayer(p.m); if (selHex === hex) showTrail(null); planes.delete(hex); }
      checkAlerts();
      animPlanes();
      if (!animTimer) animTimer = setInterval(animPlanes, 250);
      $("legend").textContent = `${planes.size} maszyn w promieniu ~130 km (pomarańczowe – nisko, jasne – średnio, szare – wysoko, czerwone – śmigłowce; etykiety: LPR, POLICJA, SG, WOJSKO, ALARM) · źródła: ${d.src || "brak"}. Maszyn bez nadajnika ADS-B (np. część śmigłowców LPR i wojska) nie widać.`;
    } catch { $("legend").textContent = "Brak danych o samolotach (offline?)"; }
  }

  // ---------- eksport ----------
  function selected() { return STATIONS.filter((s) => picked.has(s.id)); }
  function updateExportBar() {
    const n = picked.size;
    $("exportbar").classList.toggle("show", n > 0);
    const ch = Export.collect(selected()).length;
    $("selcount").textContent = `${n} stacji · ${ch} kanałów do radia`;
  }
  $("exDm32").onclick = () => {
    const r = Export.dm32(selected());
    Export.download("DM-32 kanaly.csv", r.channels);
    setTimeout(() => Export.download("DM-32 strefy.csv", r.zones), 600);
    toast(`DM-32: ${r.count} kanałów, ${r.zonesCount} stref`);
  };
  $("exChirp").onclick = () => { const r = Export.chirp(selected()); Export.download("CHIRP kanaly.csv", r.csv); toast(`CHIRP: ${r.count} kanałów${r.skipped ? ` (pominięto ${r.skipped} DMR)` : ""}`); };
  $("exTxt").onclick = () => { const r = Export.txt(selected()); Export.download("kanaly do radia.txt", r.txt, "text/plain"); toast(`TXT: ${r.count} kanałów`); };
  $("exClear").onclick = () => { picked.clear(); LS.set("ck_picked", []); render(); };

  // ---------- źródła, sieć, PWA ----------
  $("sources").innerHTML = Object.values(SOURCES).map((s) => `<li><a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.name)}</a></li>`).join("");
  function netState() { const on = navigator.onLine; $("net").textContent = on ? "online" : "offline"; $("net").classList.toggle("off", !on); if (on) flushQueue(); }
  addEventListener("online", netState); addEventListener("offline", netState); netState();
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
  setInterval(renderNow, 60000);

  render();
  runPredict();
  loadReports();
  flushQueue();
  // kafelki terenu na zapas (do pracy offline) – po chwili, żeby nie spowalniać startu
  setTimeout(() => { if (navigator.onLine && !LS.get("ck_terrain_v2", false)) Terrain.prefetchKrakow().then(() => LS.set("ck_terrain_v2", true)).catch(() => {}); }, 5000);
})();
