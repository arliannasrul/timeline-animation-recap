// Client-side Timeline helpers: parse uploads (JSON or ZIP), build datasets for a date
// range, and fetch place labels with local caching.

import {
  buildSource,
  buildDatasetFromSource,
  applyGeo,
  bboxParam,
  sourceInfo,
  addDays,
  dayDiff,
  fmtLongDate,
  sourceDayList,
  CONSTANTS,
} from './processor.js';

export { buildSource, buildDatasetFromSource, applyGeo, bboxParam, sourceInfo, addDays, dayDiff, fmtLongDate, sourceDayList };

// ------------------------------------------------------------------ script loader
const loadedScripts = new Map();
export function loadScript(src) {
  if (typeof document === 'undefined') return Promise.reject(new Error('Tidak ada document.'));
  if (loadedScripts.has(src)) return loadedScripts.get(src);
  const p = new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[data-src="${src}"]`);
    if (existing) {
      if (existing.dataset.loaded === '1') return resolve();
      existing.addEventListener('load', () => resolve());
      existing.addEventListener('error', () => reject(new Error('Gagal memuat ' + src)));
      return;
    }
    const s = document.createElement('script');
    s.src = src;
    s.async = true;
    s.dataset.src = src;
    s.onload = () => {
      s.dataset.loaded = '1';
      resolve();
    };
    s.onerror = () => reject(new Error('Gagal memuat ' + src));
    document.head.appendChild(s);
  });
  loadedScripts.set(src, p);
  return p;
}

export async function ensureMaplibre() {
  if (typeof window === 'undefined') throw new Error('Browser saja.');
  if (!window.maplibregl) await loadScript('/vendor/maplibre-gl.js');
  if (!window.maplibregl) throw new Error('Pustaka peta gagal dimuat.');
}

export async function ensureMp4Muxer() {
  if (typeof window === 'undefined') throw new Error('Browser saja.');
  if (!window.Mp4Muxer) await loadScript('/vendor/mp4-muxer.js');
  if (!window.Mp4Muxer) throw new Error('Pustaka ekspor MP4 gagal dimuat.');
  return window.Mp4Muxer;
}

// ------------------------------------------------------------------ upload parsing
const MAX_JSON_BYTES = 650 * 1024 * 1024;

function isZip(u8) {
  return u8.length > 4 && u8[0] === 0x50 && u8[1] === 0x4b && (u8[2] === 3 || u8[2] === 5 || u8[2] === 7);
}

function decodeText(u8) {
  let text = new TextDecoder('utf-8').decode(u8);
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  return text;
}

/**
 * Accepts a File (Timeline.json, location-history.json, Takeout zip, Records.json, ...)
 * and returns a raw JSON object understood by buildSource().
 */
export async function parseTimelineFile(file) {
  if (!file) throw new Error('Tidak ada file yang dipilih.');
  if (file.size > 900 * 1024 * 1024) {
    throw new Error('File terlalu besar (maksimal ±900 MB). Untuk data bertahun-tahun, pilih rentang ekspor yang lebih pendek dari Google Maps.');
  }
  const buf = await file.arrayBuffer();
  const u8 = new Uint8Array(buf);

  if (isZip(u8)) {
    await loadScript('/vendor/fflate.js');
    const fflate = window.fflate;
    if (!fflate) throw new Error('Pustaka arsip ZIP gagal dimuat.');
    let files;
    let hasEncryptedBackup = false;
    try {
      files = fflate.unzipSync(u8, {
        filter: (f) => {
          const n = String(f.name || '').toLowerCase();
          if (n.endsWith('encrypted backups.txt')) {
            hasEncryptedBackup = true;
            return false;
          }
          if (!n.endsWith('.json')) return false;
          if (n.includes('__macosx') || n.split('/').pop().startsWith('.')) return false;
          if (f.originalSize && f.originalSize > MAX_JSON_BYTES) return false;
          return true;
        },
      });
    } catch (e) {
      throw new Error('Arsip ZIP tidak dapat dibaca: ' + (e && e.message ? e.message : e));
    }
    const entries = Object.entries(files);
    if (!entries.length) {
      if (hasEncryptedBackup) {
        throw new Error('Arsip Takeout ini hanya berisi cadangan terenkripsi. Ekspor data Linimasa langsung dari HP: Android (Setelan → Lokasi → Layanan Lokasi → Linimasa → Ekspor data Linimasa) atau iPhone (Google Maps → Linimasa Anda → ⋮ → Setelan Lokasi & Privasi → Ekspor data Linimasa).');
      }
      throw new Error('Tidak ada file JSON di dalam ZIP ini.');
    }
    // Prefer likely candidates first so we do not parse unrelated huge JSON files.
    const score = (name) => {
      const n = name.toLowerCase();
      if (/semantic location history|timeline|location-history|location_history/.test(n)) return 0;
      if (/records/.test(n)) return 1;
      return 2;
    };
    entries.sort((a, b) => score(a[0]) - score(b[0]));

    let semantic = null;
    let timelineObjects = null;
    let records = null;
    let plain = null;
    let hasTimelineEdits = false;
    let parsedAny = false;
    for (const [, bytes] of entries) {
      if (!bytes || bytes.length > MAX_JSON_BYTES) continue;
      let raw;
      try {
        raw = JSON.parse(decodeText(bytes));
      } catch (e) {
        continue;
      }
      if (!raw || typeof raw !== 'object') continue;
      parsedAny = true;
      if (Array.isArray(raw.semanticSegments)) {
        if (!semantic) semantic = { semanticSegments: [], userLocationProfile: raw.userLocationProfile || null };
        for (const s of raw.semanticSegments) semantic.semanticSegments.push(s);
        if (!semantic.userLocationProfile && raw.userLocationProfile) semantic.userLocationProfile = raw.userLocationProfile;
      } else if (Array.isArray(raw.timelineObjects)) {
        if (!timelineObjects) timelineObjects = { timelineObjects: [] };
        for (const o of raw.timelineObjects) timelineObjects.timelineObjects.push(o);
      } else if (Array.isArray(raw.locations)) {
        if (!records) records = { locations: [] };
        for (const l of raw.locations) records.locations.push(l);
      } else if (Array.isArray(raw.timelineEdits)) {
        hasTimelineEdits = true;
      } else if (Array.isArray(raw) && raw.length) {
        if (!plain) plain = [];
        for (const x of raw) plain.push(x);
      }
    }
    if (!parsedAny) throw new Error('File JSON di dalam ZIP tidak dapat dibaca.');
    if (semantic && semantic.semanticSegments.length) return semantic;
    if (timelineObjects && timelineObjects.timelineObjects.length) return timelineObjects;
    if (records && records.locations.length) return records;
    if (plain && plain.length) return plain;
    if (hasEncryptedBackup || hasTimelineEdits) {
      throw new Error('ZIP Google Takeout ini tidak berisi riwayat lengkap karena Linimasa tersimpan terenkripsi di perangkat (hanya ada Settings.json / Timeline Edits.json / Encrypted Backups.txt). Ekspor langsung dari HP: Android (Setelan → Lokasi → Layanan Lokasi → Linimasa → Ekspor data Linimasa) untuk mendapat Timeline.json, atau iPhone (Google Maps → Linimasa Anda → Setelan Lokasi & Privasi → Ekspor data Linimasa) untuk location-history.json.');
    }
    throw new Error('Tidak menemukan data Linimasa di dalam ZIP. Pastikan arsip berisi Timeline.json / location-history.json / Semantic Location History.');
  }

  let raw;
  try {
    raw = JSON.parse(decodeText(u8));
  } catch (e) {
    throw new Error('File bukan JSON yang valid. Pilih Timeline.json / location-history.json hasil ekspor Google Maps (atau file ZIP-nya).');
  }
  return raw;
}

// ------------------------------------------------------------------ geo labels
const geoMem = new Map();
let demoGeoPromise = null;
const LS_PREFIX = 'jj_geo_v2_';
const LS_INDEX = 'jj_geo_v2_index';
const LS_MAX = 12;

export function loadDemoGeo() {
  if (!demoGeoPromise) {
    demoGeoPromise = fetch('/data/demo-geo.json')
      .then((r) => (r.ok ? r.json() : { labels: [], reverse: {} }))
      .catch(() => ({ labels: [], reverse: {} }));
  }
  return demoGeoPromise;
}

function geoCacheGet(key) {
  try {
    const raw = localStorage.getItem(LS_PREFIX + key);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch (e) {
    return null;
  }
}
function geoCacheSet(key, value) {
  try {
    const idx = JSON.parse(localStorage.getItem(LS_INDEX) || '[]');
    if (!idx.includes(key)) idx.push(key);
    while (idx.length > LS_MAX) {
      const old = idx.shift();
      try {
        localStorage.removeItem(LS_PREFIX + old);
      } catch (e) {
        /* ignore */
      }
    }
    localStorage.setItem(LS_INDEX, JSON.stringify(idx));
    localStorage.setItem(LS_PREFIX + key, JSON.stringify(value));
  } catch (e) {
    /* quota exceeded: ignore */
  }
}

export async function fetchGeo(bbox, { demo = false } = {}) {
  if (demo) return await loadDemoGeo();
  if (geoMem.has(bbox)) return geoMem.get(bbox);
  const cached = geoCacheGet(bbox);
  if (cached) {
    geoMem.set(bbox, cached);
    return cached;
  }
  try {
    const res = await fetch('/api/geo?bbox=' + encodeURIComponent(bbox), { signal: AbortSignal.timeout(35000) });
    if (res.ok) {
      const j = await res.json();
      if (j && !j.degraded) {
        if ((Array.isArray(j.labels) && j.labels.length) || (j.reverse && Object.keys(j.reverse).length)) {
          geoMem.set(bbox, j);
          geoCacheSet(bbox, j);
        }
      }
      return j || { labels: [], reverse: {}, degraded: true };
    }
  } catch (e) {
    /* offline or timeout: degrade gracefully */
  }
  return { labels: [], reverse: {}, degraded: true };
}

/** Builds the dataset for a date range (or the full available window) and applies geo labels. */
export async function buildClientDataset(source, range, { demo = false, full = false } = {}) {
  const ds = full || !range ? buildDatasetFromSource(source, {}) : buildDatasetFromSource(source, { range });
  let geoFailed = false;
  try {
    const geo = await fetchGeo(bboxParam(ds, 0.03), { demo });
    if (geo) {
      applyGeo(ds, geo);
      if (geo.degraded || geo.error) geoFailed = true;
    }
  } catch (e) {
    geoFailed = true;
  }
  return { ds, geoFailed };
}

// ------------------------------------------------------------------ range helpers
/**
 * Available selectable window for the range picker: at most MAX_WINDOW_DAYS ending at
 * the last recorded day (matching the film's 400-day window), plus per-day km totals
 * and month buckets for the quick chips.
 */
export function buildRangeInfo(source) {
  const info = sourceInfo(source);
  const lastDay = info.lastDay;
  const minStart = addDays(lastDay, -(CONSTANTS.MAX_WINDOW_DAYS - 1));
  const availStart = info.firstDay > minStart ? info.firstDay : minStart;
  const dayList = sourceDayList(source, availStart, lastDay);
  const fullBase = buildDatasetFromSource(source, {});
  const idx = new Map(dayList.map((d, i) => [d, i]));
  const kmByDay = new Array(dayList.length).fill(0);
  for (const tr of fullBase.trips) {
    const i = idx.get(tr.day);
    if (i !== undefined) kmByDay[i] += tr.dist / 1000;
  }
  const months = [];
  for (let i = 0; i < dayList.length; i++) {
    const key = dayList[i].slice(0, 7);
    const last = months[months.length - 1];
    if (!last || last.key !== key) {
      const y = +key.slice(0, 4), m = +key.slice(5, 7);
      const names = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
      months.push({ key, label: `${names[m - 1]} ${y}`, i0: i, i1: i });
    } else {
      last.i1 = i;
    }
  }
  return {
    sourceInfo: info,
    availStart,
    availEnd: lastDay,
    dayList,
    kmByDay,
    months,
    fullBase,
    truncated: availStart > info.firstDay,
  };
}
