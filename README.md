# Co złapię w radiu – Kraków ±50 km

Mobilna strona pokazująca, jakie częstotliwości (lotnicze, krótkofalarskie, kolej, straż, PMR446) można odebrać w Krakowie i okolicach na Baofeng K6 i Baofeng DM-32, z zasięgiem liczonym z ukształtowania terenu i zabudowy.

- Strona: czysty HTML/JS w `public/`, bez builda. Dane stacji są w `public/data.js`.
- Serwer: Cloudflare Worker (`src/index.js`) – serwuje stronę, zapisuje raporty odbioru (Durable Object z SQLite) i pośredniczy w danych ADS-B o samolotach.
- Tylko nasłuch na pasmach służb, lotnictwa, kolei i PMR. Nadawanie tylko w pasmach amatorskich, z licencją.

## Wdrożenie na Cloudflare

Projekt to **Cloudflare Worker** (nie Pages), bo raporty odbioru wymagają Durable Object. Darmowy plan wystarcza.

### Sposób 1: z panelu Cloudflare (bez instalowania niczego)

1. Zaloguj się na <https://dash.cloudflare.com> → **Workers & Pages** → **Create** → zakładka **Workers** → **Import a repository**.
2. Połącz konto GitHub i wybierz repozytorium `czestotliwosci-krakow`.
3. Ustawienia:
   - **Project name:** `czestotliwosci-krakow` (musi być takie jak `name` w `wrangler.jsonc`)
   - **Build command:** puste
   - **Deploy command:** `npx wrangler deploy`
   - **Root directory:** `/`
4. **Deploy**. Strona będzie pod adresem `https://czestotliwosci-krakow.<twoja-nazwa>.workers.dev`.
5. Każdy push na gałąź produkcyjną (domyślnie `main`) wdraża się sam.

### Sposób 2: z komputera

```bash
npm install
npx wrangler login
npx wrangler deploy
```

Podgląd lokalny: `npx wrangler dev` → <http://localhost:8787>.

## Samoloty (ADS-B)

Worker łączy trzy źródła i dla każdej maszyny bierze najświeższą pozycję:

- **adsb.lol** i **adsb.fi** – bez konta,
- **OpenSky Network** – opcjonalnie, z darmowym kontem.

### Podłączenie OpenSky

1. Załóż konto na <https://opensky-network.org> i w ustawieniach konta (*Account → API Client*) utwórz klienta API. Dostaniesz `client_id` i `client_secret`.
2. W panelu Cloudflare: *Workers & Pages → czestotliwosci-krakow → Settings → Variables and Secrets → Add*. Dodaj dwa wpisy typu **Secret**:
   - `OPENSKY_CLIENT_ID`
   - `OPENSKY_CLIENT_SECRET`
3. Zapisz (*Deploy*). Nie trzeba nic zmieniać w kodzie. Po chwili w legendzie mapy pojawi się źródło `opensky-network.org`.

Konto ma 4000 kredytów na dobę. Worker pyta o stały prostokąt wokół Krakowa (1 kredyt) najwyżej co 25 s, czyli około 3500 razy na dobę. Gdy kredytów zostaje mniej niż 100 albo OpenSky zwróci błąd 429, robi przerwę. Bez sekretów strona działa normalnie na dwóch pierwszych źródłach.

Lokalnie (`wrangler dev`) sekrety podaje się w pliku `.dev.vars`, który nie trafia do repozytorium.

## Model zasięgu

Liczony w przeglądarce (`public/prop-worker.js`, osobny wątek):

- teren: kafelki wysokości Terrarium (Mapzen / AWS Open Data), ~100 m,
- zabudowa i las: ESA WorldCover 2021 (10 m) uśrednione do siatki ~110 m w `public/clutter.png`
  (bajt = 16 × udział zabudowy 0–15 + udział lasu 0–15; obszar 49.40–50.75°N, 18.90–21.00°E),
- dyfrakcja na przeszkodach: metoda Bullingtona (ITU-R P.526), krzywizna Ziemi k = 4/3,
- tłumienie zabudowy wokół odbiornika: ITU-R P.2108 §3.1, szum miejski: ITU-R P.372,
- moc nadajnika: typowa dla rodzaju stacji (`EIRP` w `public/app.js`) albo pole `erp` [dBm] w `data.js`.

Nakładkę zasięgu wybranej stacji wyłącza przycisk „Wyłącz zasięg” na pasku mapy, klawisz Esc
albo ponowne kliknięcie tej stacji na liście.

`clutter.png` odtworzysz z kafelka `ESA_WorldCover_10m_2021_v200_N48E018_Map.tif`
(bucket `esa-worldcover` na AWS), uśredniając bloki 12 × 18 pikseli.

Dane ESA WorldCover © ESA WorldCover project 2021 / Contains modified Copernicus Sentinel data (2021), licencja CC BY 4.0.
