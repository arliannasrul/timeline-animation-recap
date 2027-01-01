# Jejak Perjalanan — situs web publik

Ubah file **Timeline** Google Maps milikmu sendiri menjadi film peta sinematik 28 detik (9:16, 1080×1920, 30 fps) langsung di browser. Termasuk tutorial ekspor lengkap dan **pemilih rentang waktu** yang membangun ulang chapter, teks, dan rute untuk rentang tanggal yang dipilih.

Dibangun dengan **Next.js 16 (App Router)** + React 19, tanpa TypeScript.

## Menjalankan

```bash
cd web
npm install
npm run dev          # http://localhost:3000
# atau produksi
npm run build && npm start
```

Variabel lingkungan opsional:

| Variabel | Kegunaan |
| --- | --- |
| `NEXT_PUBLIC_SITE_URL` | URL publik situs (untuk `metadataBase` / gambar Open Graph), mis. `https://jejak.example.com` |
| `PORT` | Port server produksi (default 3000) |

Tidak ada API key yang dibutuhkan. Peta memakai tile Esri World Imagery (gratis, dengan atribusi) dan label OpenStreetMap lewat Overpass.

## Halaman

- `/` — landing: hero dengan contoh film, dropzone unggah (JSON/ZIP), tiga langkah, fitur, FAQ.
- `/tutorial` — panduan ekspor langkah demi langkah: Android, iPhone, Google Takeout, format file, cara unggah, cara memakai pemilih rentang, dan pemecahan masalah.
- `/viewer?demo=1` — contoh 2026 (Malang Raya) dengan data label yang sudah disiapkan (`public/data/demo-geo.json`).
- `/viewer` — film dari file yang diunggah pengguna (tersimpan di IndexedDB perangkat).

## Alur data

1. **Unggah** (`src/components/UploadZone.jsx` → `src/lib/timeline.js`)
   - File JSON atau ZIP (dibaca dengan `fflate`) diproses sepenuhnya di browser.
   - Format didukung: `semanticSegments` (Timeline Android / `location-history.json` iPhone / Semantic Location History Takeout), `timelineObjects` (Takeout 2018–2021), `locations` (`Records.json`), atau array langsung.
   - `buildSource()` meringkas data menjadi sumber ringkas (`{v, kind, home, work, days, pts}`) lalu disimpan di **IndexedDB** (`src/lib/db.js`). File asli tidak pernah dikirim ke server.
2. **Rentang waktu** (`src/components/RangePicker.jsx`, `src/lib/processor.js`)
   - `buildRangeInfo(source)` menghasilkan daftar hari, kilometer per hari, dan chip bulan.
   - `buildDatasetFromSource(source, {range})` memfilter hari di dalam rentang lalu membangun ulang perjalanan, ringkasan, chapter, dan teks (`meta.eyebrow`, `introSubtitle`, `finaleSubtitle`, `periodLabel`, …).
   - Batas aman: maksimal 420 perjalanan, 20.000 titik, dan 400 hari terakhir.
3. **Label peta** (`/api/geo?bbox=w,s,e,n`)
   - Overpass (multi-tier: kota/kabupaten, lalu kecamatan/desa) untuk label tempat; BigDataCloud (fallback Photon) untuk nama provinsi/kota/negara.
   - Hasil di-cache di memori + disk (`.cache/geo`), dengan rate limit per IP (40 permintaan/menit).
   - Jika layanan gagal, film tetap jalan tanpa label dan pemilih menampilkan pemberitahuan.
4. **Mesin film** (`src/lib/engine.js`)
   - `createJejak({ container, data, tilesUrl })` memakai MapLibre GL JS + overlay Canvas 2D di panggung tetap 1080×1920 yang diskalakan CSS.
   - API: `renderAt(t)` (deterministik, menunggu peta idle), `drawFrame(t)`, `play(from, {onTime, onEnd})`, `stop()`, `isPlaying()`, `setData(data)`, `getInfo()`, `destroy()`.
5. **Tile peta** (`/api/tiles/[z]/[y]/[x]`)
   - Proxy Esri World Imagery dengan cache disk (`.cache/tiles`) dan deduplikasi permintaan yang sedang berjalan.

## Struktur singkat

```
web/
├─ public/
│  ├─ data/demo-source.json, demo-geo.json   # data contoh 2026 (sumber ringkas + label)
│  ├─ fonts/                                 # Plus Jakarta Sans (500–800)
│  ├─ media/demo.mp4, demo_poster.jpg, og.jpg
│  └─ vendor/maplibre-gl.js|css, fflate.js, mp4-muxer.js
├─ src/
│  ├─ app/
│  │  ├─ layout.js, globals.css, page.js
│  │  ├─ tutorial/page.js
│  │  ├─ viewer/page.js
│  │  └─ api/geo/route.js, api/tiles/[z]/[y]/[x]/route.js
│  ├─ components/ SiteHeader, SiteFooter, UploadZone, Viewer, RangePicker
│  └─ lib/ processor.js, engine.js, timeline.js, db.js
└─ next.config.mjs
```

## Deployment

- **VPS / Node host** (disarankan): `npm run build && npm start` di belakang reverse proxy HTTPS. Cache tile & geo ditulis ke `web/.cache` sehingga tetap awet antar-restart.
- **Vercel / serverless**: berfungsi, tetapi penyimpanan `.cache` bersifat sementara. Jika filesystem read-only, kegagalan menulis cache diabaikan dan permintaan diteruskan langsung ke sumber.
- Pastikan atribusi **Esri World Imagery** dan **OpenStreetMap contributors** tetap tampil (sudah ada di film dan footer).
- Pemakaian tile mengikuti ketentuan Esri; untuk trafik besar, pertimbangkan cache persisten atau kontrak sendiri.

## Catatan

- Proyek ini adalah penggemar independen dan tidak berafiliasi dengan Google.
- Contoh film 2026 di `public/media/demo.mp4` dirender dari `Timeline.json` di folder induk proyek.
- `mp4-muxer.js` disertakan di `public/vendor/` untuk pengembangan fitur ekspor MP4 di masa depan; viewer saat ini memutar film langsung di browser.
