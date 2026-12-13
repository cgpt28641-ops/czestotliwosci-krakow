// Dane: stan na 13.12.2026. Każda pozycja ma źródło i ocenę pewności.
// f    = częstotliwość / nazwa kanału z wykazu
// dial = co wpisać w radiu (dla kanałów lotniczych 8,33 kHz – częstotliwość nośna)
// r    = szacowany zasięg odbioru na ręczne radio z anteną fabryczną, z poziomu ulicy [km]
// conf = pewna | prawdopodobna | stara (niepotwierdzone / historyczne dane)
// radio: "both" = K6 i DM-32, "dm32" = tylko DM-32 (DMR)

const SOURCES = {
  uke: { name: "UKE – Wykaz pozwoleń: stacje lotniskowe VHF (12.2024)", url: "https://bip.uke.gov.pl/download/gfx/bip/pl/defaultaktualnosci/140/15/120/stacje_lotniskowe_12.2024.pdf" },
  aip: { name: "AIP Polska EPKK (przez metarcentral.com, IV 2026)", url: "https://metarcentral.com/airport/EPKK/charts" },
  przem: { name: "przemienniki.net", url: "https://przemienniki.net/" },
  rb: { name: "RepeaterBook", url: "https://www.repeaterbook.com/" },
  ukeam: { name: "UKE – pozwolenia klubowe (amator.uke.gov.pl)", url: "https://amator.uke.gov.pl/en/club_devices/10" },
  wx: { name: "SP9PLK – stacja pogodowa SR9WXR", url: "https://sp9plk.org.pl/" },
  pkp: { name: "elektronikjk.pl + czestotliwosci.pl.tl (PKP)", url: "https://czestotliwosci.pl.tl/PKP.htm" },
  forum: { name: "forumkolejowe.pl (2021)", url: "https://forumkolejowe.pl/" },
  psp08: { name: "zanotowane.pl – PSP Małopolska (2008)", url: "https://czestotliwosci.pl.tl/" },
  pspgov: { name: "gov.pl – PSP, kanały KRG", url: "https://www.gov.pl/web/kgpsp" },
  sm: { name: "czestotliwosci.pl.tl – Straż Miejska", url: "https://czestotliwosci.pl.tl/Stra%26%23380%3B-Miejska.htm" },
  pol: { name: "czestotliwosci.pl.tl – Policja (dane historyczne)", url: "https://czestotliwosci.pl.tl/Policja.htm" },
  pmr: { name: "Rozporządzenie UKE / ECC – PMR446", url: "https://czestotliwosci.pl.tl/PMR-446%2C-DMR%2C-dPMR%2C-PMR-154-i-LPD-433.htm" },
};

const CATS = {
  lot: { name: "Lotnicze", color: "#0ea5e9" },
  amat: { name: "Krótkofalarskie", color: "#f97316" },
  kolej: { name: "Kolej", color: "#22c55e" },
  psp: { name: "Straż pożarna", color: "#ef4444" },
  sluzby: { name: "Inne służby", color: "#a855f7" },
  pmr: { name: "PMR446", color: "#eab308" },
};

const BALICE = [50.0778, 19.7847];
const ZABIERZOW_RADAR = [50.1092, 19.7794];

const STATIONS = [
  // ---------- LOTNICZE (UKE 12.2024 + AIP) ----------
  { cat: "lot", name: "Kraków Wieża (TWR)", f: "123.255", dial: "123.250", mod: "AM", pos: BALICE, r: 35, conf: "pewna", src: ["uke", "aip"],
    note: "Kontrola lotniska. Kanał 8,33 kHz – w radiu ustaw 123.250. Pilotów w powietrzu słychać dużo dalej niż wieżę." },
  { cat: "lot", name: "Kraków Zbliżanie (APP)", f: "121.075", dial: "121.075", mod: "AM", pos: ZABIERZOW_RADAR, r: 40, conf: "pewna", src: ["uke", "aip"],
    note: "Główny kanał zbliżania. Nadajnik w Balicach i Zabierzowie." },
  { cat: "lot", name: "Kraków Zbliżanie – sektor 2", f: "126.530", dial: "126.525", mod: "AM", pos: ZABIERZOW_RADAR, r: 40, conf: "prawdopodobna", src: ["uke"],
    note: "W wykazie UKE jako KRAKÓW ZBLIŻANIE (Director/sektor). Używany przy większym ruchu." },
  { cat: "lot", name: "Kraków Zbliżanie – 126.975", f: "126.975", dial: "126.975", mod: "AM", pos: ZABIERZOW_RADAR, r: 40, conf: "prawdopodobna", src: ["uke"],
    note: "Kolejny kanał zbliżania z wykazu UKE; aktywny zależnie od konfiguracji sektorów." },
  { cat: "lot", name: "Kraków Ziemia (GND)", f: "118.105", dial: "118.100", mod: "AM", pos: BALICE, r: 12, conf: "pewna", src: ["uke"],
    note: "Kołowanie po lotnisku. Niska moc – dobrze słychać tylko w pobliżu Balic." },
  { cat: "lot", name: "Kraków Delivery (DEL)", f: "121.980", dial: "121.975", mod: "AM", pos: BALICE, r: 12, conf: "pewna", src: ["uke"],
    note: "Zgody na lot przed uruchomieniem silników." },
  { cat: "lot", name: "Kraków ATIS", f: "126.130", dial: "126.125", mod: "AM", pos: BALICE, r: 40, conf: "pewna", src: ["uke"],
    note: "Automatyczna informacja lotniskowa (pogoda, pas w użyciu) nadawana w kółko – najlepszy kanał do testu odbioru AM." },
  { cat: "lot", name: "Kraków Informacja (FIS)", f: "119.275", dial: "119.275", mod: "AM", pos: [49.9569, 20.0844], r: 45, conf: "pewna", src: ["uke"],
    note: "Informacja dla lotów VFR. Nadajniki m.in. Balice, Zabierzów, Mietniów, Wymysłów, Jadowniki." },
  { cat: "lot", name: "Kraków Informacja – 119.950", f: "119.950", dial: "119.950", mod: "AM", pos: [50.3906, 20.3789], r: 45, conf: "pewna", src: ["uke"],
    note: "Drugi kanał FIS (Wymysłów, Jadowniki, Busko-Zdrój)." },
  { cat: "lot", name: "Kanał ratunkowy", f: "121.500", dial: "121.500", mod: "AM", pos: BALICE, r: 40, conf: "pewna", src: ["uke"],
    note: "Międzynarodowy kanał awaryjny. Zwykle cisza – czasem testy lub ELT." },
  { cat: "lot", name: "Czyżyny Radio (EPKC)", f: "135.180", dial: "135.175", mod: "AM", pos: [50.0839, 19.9911], r: 10, conf: "pewna", src: ["uke"],
    note: "Lotnisko Muzeum Lotnictwa – ruch sporadyczny (pokazy, przyloty)." },
  { cat: "lot", name: "Pobiednik Radio (Aeroklub Krakowski)", f: "118.605", dial: "118.600", mod: "AM", pos: [50.0872, 20.2028], r: 15, conf: "pewna", src: ["uke"],
    note: "Lotnisko Pobiednik Wielki – szybowce i awionetki, głównie w weekendy w sezonie." },
  { cat: "lot", name: "Chocznia Radio", f: "119.065", dial: "119.050", mod: "AM", pos: [49.8806, 19.4669], r: 12, conf: "pewna", src: ["uke"],
    note: "Lądowisko pod Wadowicami (~35 km od Krakowa)." },
  { cat: "lot", name: "Kraków Sanitarny (LPR)", f: "129.805", dial: "129.800", mod: "AM", pos: [50.0219, 20.0703], r: 25, conf: "stara", src: ["uke"],
    note: "Baza LPR (Kokotów). Pozwolenie w wykazie ważne do 24.02.2026 – mogło zostać przedłużone lub zmienione." },
  { cat: "lot", name: "Obsługa naziemna Balice (handling)", f: "131.405–131.980", dial: "131.400 / 131.475 / 131.575 / 131.600 / 131.725 / 131.900 / 131.975", mod: "AM", pos: BALICE, r: 8, conf: "pewna", src: ["uke"],
    note: "WAS Kraków, Excel Dispatch, LS Kraków, Welcome/LS Deicing, KRK1, Balice Handling – rozmowy firm obsługujących samoloty." },

  // ---------- KRÓTKOFALARSKIE ----------
  { cat: "amat", name: "APRS – digipeater SR9 (Basztowa 15)", f: "144.800", dial: "144.800", mod: "FM", pos: [50.0655, 19.9425], r: 30, conf: "pewna", src: ["ukeam"],
    note: "Pakiety APRS (to „bzyczenie”). DM-32 dekoduje APRS (pozycje), K6 tylko słyszy dźwięk.", tx: true },
  { cat: "amat", name: "SR9WXR – komunikat pogodowy", f: "144.950", dial: "144.950", mod: "FM", pos: [50.0617, 19.9373], r: 30, conf: "prawdopodobna", src: ["wx"],
    note: "Głosowy komunikat co ok. 15 min. Lokalizacja nadajnika przybliżona (Kraków). Strona źródłowa ma kilka lat." },
  { cat: "amat", name: "SR9UVM – przemiennik DMR (Chorągwica)", f: "439.400", dial: "RX 439.400 / TX 431.800, CC9", mod: "DMR", pos: [49.9587, 20.0820], r: 55, conf: "pewna", src: ["przem", "rb"], radio: "dm32",
    note: "Brandmeister, TG 26094 (Kraków) na TS2. Wysoki maszt RTCN – świetny zasięg.", tx: true },
  { cat: "amat", name: "SR9K – przemiennik FM (Siercza)", f: "145.750", dial: "RX 145.750 / TX 145.150, CTCSS 103.5", mod: "FM", pos: [49.9731, 20.0338], r: 35, conf: "prawdopodobna", src: ["przem"],
    note: "Status niepewny: przemienniki.net pokazuje „wyłączony”, w uwagach „wrócił do żywych”.", tx: true },
  { cat: "amat", name: "Wywoławczy 2 m", local: true, f: "145.500", dial: "145.500", mod: "FM", pos: [50.0617, 19.9373], r: 10, conf: "pewna", src: ["przem"],
    note: "Simplex – zasięg zależy od drugiej stacji, zwykle kilka km w mieście.", tx: true },
  { cat: "amat", name: "Wywoławczy 70 cm", local: true, f: "433.500", dial: "433.500", mod: "FM", pos: [50.0617, 19.9373], r: 8, conf: "pewna", src: ["przem"],
    note: "Simplex UHF.", tx: true },

  // ---------- KOLEJ (analog, PKP PLK – stopniowo GSM-R) ----------
  { cat: "kolej", name: "Kraków Główny", f: "150.100 / 150.150 / 150.375 / 150.575", dial: "kanały 1, 2, 5, 7", mod: "FM", pos: [50.0680, 19.9474], r: 7, conf: "prawdopodobna", src: ["pkp"],
    note: "Manewry: 150.925. Linia z Trzebini/Mydlnik też na k.7 (150.575)." },
  { cat: "kolej", name: "Kraków Płaszów", f: "150.150 / 150.375 / 150.450", dial: "kanały 2, 5, 6", mod: "FM", pos: [50.0335, 19.9750], r: 7, conf: "prawdopodobna", src: ["pkp"] },
  { cat: "kolej", name: "Kraków Bieżanów", f: "150.150", dial: "kanał 2", mod: "FM", pos: [50.0217, 20.0291], r: 6, conf: "prawdopodobna", src: ["pkp"] },
  { cat: "kolej", name: "Kraków Prokocim (manewry)", f: "153.650 / 153.750 / 153.850", dial: "manewrowe", mod: "FM", pos: [50.0170, 20.0150], r: 4, conf: "prawdopodobna", src: ["forum"] },
  { cat: "kolej", name: "Kraków Batowice", f: "150.100 / 150.225", dial: "kanały 1, 3", mod: "FM", pos: [50.1025, 19.9690], r: 6, conf: "prawdopodobna", src: ["pkp"] },
  { cat: "kolej", name: "Kraków Nowa Huta", f: "150.225", dial: "kanał 3", mod: "FM", pos: [50.0703, 20.0840], r: 6, conf: "prawdopodobna", src: ["pkp"] },
  { cat: "kolej", name: "Kraków Mydlniki", f: "150.225", dial: "kanał 3", mod: "FM", pos: [50.0842, 19.8443], r: 6, conf: "prawdopodobna", src: ["pkp"] },
  { cat: "kolej", name: "Kraków Bronowice", f: "150.575", dial: "kanał 7", mod: "FM", pos: [50.0814, 19.8919], r: 5, conf: "prawdopodobna", src: ["pkp"] },
  { cat: "kolej", name: "Kraków Bonarka / Swoszowice", f: "150.450", dial: "kanał 6", mod: "FM", pos: [50.0150, 19.9430], r: 6, conf: "prawdopodobna", src: ["pkp"] },
  { cat: "kolej", name: "Zabierzów", f: "150.575", dial: "kanał 7", mod: "FM", pos: [50.1146, 19.7967], r: 6, conf: "prawdopodobna", src: ["pkp"] },
  { cat: "kolej", name: "Alarm kolejowy (cała sieć)", f: "150.500 / 150.350", dial: "k.8 alarmowy, k.10 Radiostop", mod: "FM", pos: [50.0680, 19.9474], r: 7, conf: "pewna", src: ["pkp"],
    note: "Ogólnopolskie kanały specjalne – zwykle cisza." },

  // ---------- STRAŻ POŻARNA (dane z 2008 – PSP przechodzi na cyfrę z szyfrowaniem) ----------
  { cat: "psp", name: "PSP Kraków (B012)", f: "148.800", dial: "148.800 (przemiennik 164.4875)", mod: "FM", pos: [50.0617, 19.9373], r: 30, conf: "stara", src: ["psp08"],
    note: "Ta sama częstotliwość co Gorlice. Na K6 masz już jako „STRAZ 1”." },
  { cat: "psp", name: "PSP Wieliczka (B042)", f: "149.175", dial: "149.175", mod: "FM", pos: [49.9870, 20.0650], r: 20, conf: "stara", src: ["psp08"] },
  { cat: "psp", name: "PSP Myślenice (B022)", f: "148.925", dial: "148.925", mod: "FM", pos: [49.8340, 19.9400], r: 20, conf: "stara", src: ["psp08"] },
  { cat: "psp", name: "PSP Bochnia (B024)", f: "148.950", dial: "148.950", mod: "FM", pos: [49.9690, 20.4300], r: 20, conf: "stara", src: ["psp08"] },
  { cat: "psp", name: "PSP Chrzanów (B024)", f: "148.950", dial: "148.950", mod: "FM", pos: [50.1350, 19.4000], r: 20, conf: "stara", src: ["psp08"] },
  { cat: "psp", name: "PSP Wadowice (B008)", f: "148.750", dial: "148.750", mod: "FM", pos: [49.8830, 19.4930], r: 20, conf: "stara", src: ["psp08"] },
  { cat: "psp", name: "PSP Proszowice (B043)", f: "149.1875", dial: "149.1875", mod: "FM", pos: [50.1930, 20.2880], r: 20, conf: "stara", src: ["psp08"] },
  { cat: "psp", name: "PSP Miechów (B044)", f: "149.200", dial: "149.200", mod: "FM", pos: [50.3570, 20.0280], r: 20, conf: "stara", src: ["psp08"] },
  { cat: "psp", name: "PSP Olkusz (B026)", f: "148.975", dial: "148.975", mod: "FM", pos: [50.2810, 19.5650], r: 20, conf: "stara", src: ["psp08"] },
  { cat: "psp", name: "PSP Oświęcim (B043)", f: "149.1875", dial: "149.1875", mod: "FM", pos: [50.0380, 19.2110], r: 20, conf: "stara", src: ["psp08"] },
  { cat: "psp", name: "PSP wojewódzki (B055)", f: "149.3375", dial: "149.3375 (przemiennik 165.225)", mod: "FM", pos: [50.0617, 19.9373], r: 40, conf: "stara", src: ["psp08"] },
  { cat: "psp", name: "PSP krajowy KSW (B028)", local: true, f: "149.000", dial: "149.000", mod: "FM", pos: [50.0617, 19.9373], r: 15, conf: "stara", src: ["psp08"],
    note: "Kanał współdziałania na miejscu akcji." },
  { cat: "psp", name: "PSP kanały ratowniczo-gaśnicze KRG 1–8", local: true, f: "148.700 / 149.0875 / 149.1375 / 149.1625 / 149.225 / 149.2375 / 149.2625 / 149.275", dial: "jw.", mod: "FM", pos: [50.0617, 19.9373], r: 3, conf: "prawdopodobna", src: ["pspgov"],
    note: "Kanały na miejscu zdarzenia – słychać tylko blisko akcji (do ~2–3 km)." },

  // ---------- INNE SŁUŻBY ----------
  { cat: "sluzby", name: "Straż Miejska Kraków", f: "147.9375", dial: "147.9375", mod: "FM", pos: [50.0617, 19.9373], r: 15, conf: "stara", src: ["sm"],
    note: "Brak daty w źródle – może być już cyfrowo." },
  { cat: "sluzby", name: "SOK (Straż Ochrony Kolei)", f: "154.550", dial: "154.550", mod: "FM", pos: [50.0680, 19.9474], r: 8, conf: "stara", src: ["pkp"],
    note: "Na K6 jako „SOK”." },
  { cat: "sluzby", name: "Policja Kraków (historyczne)", f: "172.425 / 172.675 / 172.850 / 172.950 / 172.975 / 173.150 / 173.250", dial: "jw.", mod: "FM", pos: [50.0617, 19.9373], r: 20, conf: "stara", src: ["pol"],
    note: "Dane sprzed lat. Policja używa dziś głównie łączności cyfrowej z szyfrowaniem – najpewniej nic nie usłyszysz." },

  // ---------- PMR446 ----------
  { cat: "pmr", name: "PMR446 – kanały 1–16", local: true, f: "446.00625–446.19375", dial: "co 12.5 kHz", mod: "FM", pos: [50.0617, 19.9373], r: 2, conf: "pewna", src: ["pmr"],
    note: "Zasięg zależy od nadającego (0,5 W) – w mieście 0,5–2 km. Z K6/DM-32 na PMR nadawać nie wolno (za duża moc, odpinana antena)." },
];
