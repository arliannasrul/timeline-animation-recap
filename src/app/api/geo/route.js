import { NextResponse } from 'next/server';
import fs from 'node:fs';
import path from 'node:path';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Place labels (OpenStreetMap via Overpass) + region name (reverse geocode) for a bounding box.
// Results are cached in memory and on disk; upstream failures degrade gracefully to empty labels.
const CACHE_DIR = path.join(process.cwd(), '.cache', 'geo');
const mem = new Map();
const MAX_MEM = 150;
const hits = new Map(); // ip -> { count, reset }
const RATE_LIMIT = 40;
const RATE_WINDOW_MS = 60 * 1000;

const OVERPASS_HOSTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];

function fmt(n, d = 4) {
  return (+n).toFixed(d);
}
function bboxStr(w, s, e, n, pad) {
  const lat1 = Math.max(-90, s - pad), lat2 = Math.min(90, n + pad);
  const lng1 = Math.max(-180, w - pad), lng2 = Math.min(180, e + pad);
  return `${fmt(lat1)},${fmt(lng1)},${fmt(lat2)},${fmt(lng2)}`;
}

function buildOverpassQuery(w, s, e, n) {
  const span = Math.max(e - w, n - s);
  const widePlaces = span > 3 ? '^(city|municipality)$' : '^(city|municipality|town)$';
  const padWide = span > 3 ? 0.35 : Math.min(0.35, Math.max(0.11, span * 0.35));
  const padTight = Math.min(0.08, Math.max(0.035, span * 0.08));
  return `[out:json][timeout:22];
(
  node["place"~"${widePlaces}"](${bboxStr(w, s, e, n, padWide)});
  node["place"~"^(suburb|borough|quarter|neighbourhood)$"](${bboxStr(w, s, e, n, padTight)});
  node["place"="village"](${bboxStr(w, s, e, n, padTight)});
);
out tags center 900;`;
}

function parsePopulation(v) {
  if (v == null) return 0;
  const n = +String(v).replace(/[^\d.]/g, '');
  return isFinite(n) ? Math.round(n) : 0;
}

async function fetchOverpass(w, s, e, n) {
  const body = 'data=' + encodeURIComponent(buildOverpassQuery(w, s, e, n));
  let lastErr = null;
  for (const host of OVERPASS_HOSTS) {
    try {
      const res = await fetch(host, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'User-Agent': 'jejak-perjalanan-web/1.0 (Timeline map animation)',
        },
        body,
        cache: 'no-store',
        signal: AbortSignal.timeout(20000),
      });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const json = await res.json();
      const elements = Array.isArray(json.elements) ? json.elements : [];
      const labels = [];
      for (const el of elements) {
        const t = el && el.tags;
        if (!t || !t.name || !t.place) continue;
        const lat = +el.lat, lng = +el.lon;
        if (!isFinite(lat) || !isFinite(lng)) continue;
        labels.push({
          name: String(t.name),
          lat,
          lng,
          place: String(t.place),
          population: parsePopulation(t.population),
        });
      }
      return labels;
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error('Overpass gagal');
}

async function fetchReverse(lat, lng) {
  // 1) BigDataCloud (CORS-friendly, Indonesian admin hierarchy)
  try {
    const res = await fetch(
      `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lng}&localityLanguage=id`,
      { cache: 'no-store', signal: AbortSignal.timeout(9000), headers: { 'User-Agent': 'jejak-perjalanan-web/1.0' } }
    );
    if (res.ok) {
      const j = await res.json();
      const admin = (j.localityInfo && Array.isArray(j.localityInfo.administrative) && j.localityInfo.administrative) || [];
      const prov = admin
        .filter((a) => a && a.adminLevel === 4 && a.name)
        .sort((a, b) => (b.order || 0) - (a.order || 0))[0];
      const cityAdmin = admin
        .filter((a) => a && a.adminLevel === 5 && a.name)
        .sort((a, b) => (b.order || 0) - (a.order || 0))[0];
      const state = prov ? prov.name : '';
      const city = j.city || (cityAdmin ? cityAdmin.name : '');
      const country = j.countryName || '';
      if (state || city || country) {
        return { state, city, country, locality: j.locality || '', source: 'bigdatacloud' };
      }
    }
  } catch (e) {
    /* fall through to Photon */
  }
  // 2) Photon (Komoot / OSM)
  try {
    const res = await fetch(`https://photon.komoot.io/reverse?lat=${lat}&lon=${lng}&limit=1`, {
      cache: 'no-store',
      signal: AbortSignal.timeout(9000),
      headers: { 'User-Agent': 'jejak-perjalanan-web/1.0' },
    });
    if (res.ok) {
      const j = await res.json();
      const f = j && j.features && j.features[0];
      const p = (f && f.properties) || {};
      const state = p.state || '';
      const city = p.city || p.county || p.district || '';
      const country = p.country || '';
      if (state || city || country) return { state, city, country, locality: p.district || '', source: 'photon' };
    }
  } catch (e) {
    /* ignore */
  }
  return {};
}

async function getGeo(w, s, e, n) {
  const key = `${fmt(w, 3)}_${fmt(s, 3)}_${fmt(e, 3)}_${fmt(n, 3)}`;
  if (mem.has(key)) return { ...mem.get(key), cached: true };
  const file = path.join(CACHE_DIR, `${key}.json`);
  try {
    if (fs.existsSync(file)) {
      const stat = fs.statSync(file);
      if (Date.now() - stat.mtimeMs < 30 * 24 * 3600 * 1000) {
        const data = JSON.parse(fs.readFileSync(file, 'utf8'));
        mem.set(key, data);
        return { ...data, cached: true };
      }
    }
  } catch (e) {
    /* ignore corrupt cache */
  }
  const cLat = (s + n) / 2, cLng = (w + e) / 2;
  const [labelsRes, revRes] = await Promise.allSettled([fetchOverpass(w, s, e, n), fetchReverse(cLat, cLng)]);
  const labels = labelsRes.status === 'fulfilled' ? labelsRes.value : [];
  const reverse = revRes.status === 'fulfilled' ? revRes.value : {};
  const data = {
    labels,
    reverse,
    degraded: labelsRes.status !== 'fulfilled',
    error: labelsRes.status === 'rejected' ? String(labelsRes.reason && labelsRes.reason.message) : '',
  };
  // only cache successful-ish results so a transient outage can recover on retry
  if (!data.degraded) {
    try {
      fs.mkdirSync(CACHE_DIR, { recursive: true });
      fs.writeFileSync(file, JSON.stringify(data));
    } catch (e) {
      /* ignore */
    }
    mem.set(key, data);
    if (mem.size > MAX_MEM) mem.delete(mem.keys().next().value);
  }
  return { ...data, cached: false };
}

export async function GET(req) {
  try {
    const ip = (req.headers.get('x-forwarded-for') || 'local').split(',')[0].trim();
    const now = Date.now();
    let rl = hits.get(ip);
    if (!rl || now > rl.reset) {
      rl = { count: 0, reset: now + RATE_WINDOW_MS };
      hits.set(ip, rl);
    }
    rl.count++;
    if (hits.size > 5000) hits.clear();
    if (rl.count > RATE_LIMIT) {
      return NextResponse.json({ labels: [], reverse: {}, error: 'Terlalu banyak permintaan label peta. Coba lagi sebentar.' }, { status: 429 });
    }

    const rawParam = req.nextUrl.searchParams.get('bbox') || '';
    const parts = rawParam.split(',').map(Number);
    if (parts.length !== 4 || parts.some((v) => !isFinite(v))) {
      return NextResponse.json({ error: 'Parameter bbox tidak valid (format: w,s,e,n).' }, { status: 400 });
    }
    let [w, s, e, n] = parts;
    if (w > e) [w, e] = [e, w];
    if (s > n) [s, n] = [n, s];
    if (w < -180 || e > 180 || s < -90 || n > 90) {
      return NextResponse.json({ error: 'bbox di luar jangkauan.' }, { status: 400 });
    }
    const spanLng = e - w, spanLat = n - s;
    if (spanLng <= 0 || spanLat <= 0 || spanLng > 30 || spanLat > 25 || spanLng * spanLat > 300) {
      return NextResponse.json({ error: 'Area terlalu besar untuk pencarian label.' }, { status: 400 });
    }
    const data = await getGeo(w, s, e, n);
    return NextResponse.json(data, {
      status: 200,
      headers: { 'Cache-Control': 'public, max-age=3600' },
    });
  } catch (err) {
    return NextResponse.json({ labels: [], reverse: {}, error: String(err && err.message) }, { status: 200 });
  }
}
