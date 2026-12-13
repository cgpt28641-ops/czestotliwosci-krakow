// Eksport wybranych stacji: DM-32 CPS (CSV kanałów + stref), CHIRP CSV, TXT.
const Export = (() => {
  const ascii = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/ł/g, "l").replace(/Ł/g, "L").replace(/[^\x20-\x7e]/g, "").replace(/,/g, " ");

  // Zbierz kanały z wybranych stacji, z unikalnymi nazwami
  function collect(stations) {
    const out = [], seenF = new Set(), names = new Set();
    for (const s of stations) {
      for (const c of s.chans || []) {
        const [rx, nm, mode, tone, txf, cc] = c;
        const key = rx.toFixed(5) + mode;
        if (seenF.has(key)) continue;
        seenF.add(key);
        let name = ascii(nm).slice(0, 16).trim() || rx.toFixed(4), n = 2;
        while (names.has(name)) name = (ascii(nm).slice(0, 13) + " " + n++).trim();
        names.add(name);
        out.push({ cat: s.cat, name, rx, tx: s.tx && txf ? txf : rx, txAllowed: !!s.tx, mode, tone: tone || null, cc: cc ?? 1, station: s });
      }
    }
    return out;
  }

  const DM32_HEAD = "No.,Channel Name,Channel Type,RX Frequency[MHz],TX Frequency[MHz],Power,Band Width,Scan List,TX Admit,Emergency System,Squelch Level,APRS Report Type,Forbid TX,APRS Receive,Forbid Talkaround,Auto Scan,Lone Work,Emergency Indicator,Emergency ACK,Analog APRS PTT Mode,Digital APRS PTT Mode,TX Contact,RX Group List,Color Code,Time Slot,Encryption,Encryption ID,APRS Report Channel,Direct Dual Mode,Private Confirm,Short Data Confirm,DMR ID,CTC/DCS Decode,CTC/DCS Encode,Scramble,RX Squelch Mode,Signaling Type,PTT ID,VOX Function,PTT ID Display";

  function dm32(stations) {
    const ch = collect(stations);
    const rows = [DM32_HEAD];
    ch.forEach((c, i) => {
      const dig = c.mode === "DMR";
      const r = [i + 1, c.name, dig ? "Digital" : "Analog", c.rx.toFixed(5), c.tx.toFixed(5), "High", dig ? "12.5KHz" : (c.mode === "AM" ? "25KHz" : "12.5KHz"),
        "None", "Allow TX", "None", 3, "Off", c.txAllowed ? 0 : 1, 0, 0, 0, 0, 0, 0, 0, 0, "None", "None", dig ? c.cc : 0, dig ? "Slot 2" : "Slot 1",
        0, "None", 1, 0, 0, 0, "None", "None", (!dig && c.txAllowed && c.tone) ? c.tone : "None", "None", "Carrier/CTC", "None", "OFF", 0, 0];
      rows.push(r.join(","));
    });
    // Strefy: po kategorii, maks. 16 kanałów (pokrętło)
    const zones = [], byCat = {};
    ch.forEach((c) => (byCat[c.cat] = byCat[c.cat] || []).push(c.name));
    for (const [cat, list] of Object.entries(byCat)) {
      const base = ascii(CATS[cat].name).slice(0, 12);
      for (let i = 0; i < list.length; i += 16) zones.push([list.length > 16 ? `${base} ${i / 16 + 1}` : base, list.slice(i, i + 16)]);
    }
    const zr = ["No.,Zone Name,Channel Members"].concat(zones.map((z, i) => `${i + 1},${z[0]},${z[1].join("|")}`));
    return { channels: rows.join("\r\n") + "\r\n", zones: zr.join("\r\n") + "\r\n", count: ch.length, zonesCount: zones.length };
  }

  function chirp(stations) {
    const ch = collect(stations).filter((c) => c.mode !== "DMR");
    const head = "Location,Name,Frequency,Duplex,Offset,Tone,rToneFreq,cToneFreq,DtcsCode,DtcsPolarity,RxDtcsCode,CrossMode,Mode,TStep,Skip,Power,Comment,URCALL,RPT1CALL,RPT2CALL,DVCODE";
    const rows = [head];
    ch.forEach((c, i) => {
      let duplex = "off", offset = "0.000000";
      if (c.txAllowed) {
        if (Math.abs(c.tx - c.rx) < 1e-6) duplex = "";
        else { duplex = c.tx < c.rx ? "-" : "+"; offset = Math.abs(c.rx - c.tx).toFixed(6); }
      }
      const tone = c.txAllowed && c.tone && /^\d/.test(c.tone) ? "Tone" : "";
      const tf = tone ? c.tone : "88.5";
      rows.push([i + 1, c.name.slice(0, 10), c.rx.toFixed(6), duplex, offset, tone, tf, "88.5", "023", "NN", "023", "Tone->Tone",
        c.mode === "AM" ? "AM" : "NFM", "12.50", "", "High", ascii(c.station.name).slice(0, 40), "", "", "", ""].join(","));
    });
    return { csv: rows.join("\r\n") + "\r\n", count: ch.length, skipped: collect(stations).length - ch.length };
  }

  function txt(stations) {
    const ch = collect(stations);
    const lines = ["Kanaly do radia - Co zlapie w radiu (Krakow)", "Wygenerowano: " + new Date().toLocaleString("pl-PL"), "",
      "Nr  Nazwa             RX MHz      Mod  Ton    TX MHz      Uwagi", "".padEnd(78, "-")];
    ch.forEach((c, i) => {
      lines.push(`${String(i + 1).padEnd(3)} ${c.name.padEnd(17)} ${c.rx.toFixed(4).padEnd(11)} ${c.mode.padEnd(4)} ${(c.tone || (c.mode === "DMR" ? "CC" + c.cc : "-")).padEnd(6)} ${(c.txAllowed ? c.tx.toFixed(4) : "zakaz TX").padEnd(11)} ${ascii(CATS[c.cat].name)}`);
    });
    lines.push("", "Na kanalach bez licencji ustaw blokade nadawania (Forbid TX / BUSY LOCK).");
    return { txt: lines.join("\r\n") + "\r\n", count: ch.length };
  }

  function download(name, text, type = "text/csv") {
    const blob = new Blob([text], { type: type + ";charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }

  return { dm32, chirp, txt, download, collect };
})();
