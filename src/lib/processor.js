/* Jejak Perjalanan — Timeline processor (ESM, browser + Node)
 * Converts a Google Maps Timeline export into the dataset consumed by the animation engine.
 * Supported inputs:
 *   - new export:   { semanticSegments: [...] }            (Timeline.json Android / location-history.json iPhone)
 *   - old semantic: { timelineObjects: [...] }             (Takeout Semantic Location History)
 *   - old records:  { locations: [...] }                   (Takeout Records.json)
 */

// ---------------------------------------------------------------- constants
export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
export const MONTHS_UP = ['JAN', 'FEB', 'MAR', 'APR', 'MEI', 'JUN', 'JUL', 'AGU', 'SEP', 'OKT', 'NOV', 'DES'];
const DAY_MS = 86400000;

// trip detection parameters (tuned for minute-resolution timelinePath)
const STEP_MIN_M = 40;       // a step must move at least 40 m ...
const STEP_MIN_SPEED = 55;   // ... at 55 m/min (~3.3 km/h)
const STEP_MAX_GAP_MIN = 20; // ignore steps with larger time gaps
const GAP_MIN = 12;          // a stop longer than 12 min starts a new trip
const MIN_TRIP_M = 300;      // ignore trips shorter than 300 m

// dataset size guards (keep the in-browser film fast)
const MAX_TRIPS = 420;
const MAX_RAW_PTS = 20000;
const MAX_WINDOW_DAYS = 400; // at most ~13 months per film

// camera personalities cycled per chapter
const CAM = {
  bearing: [-11, 9, -7, 14, -15, 6, -12, 11, -8, 13, -13],
  pitch: [52, 49, 54, 51, 48, 53, 50, 54, 49, 52, 50],
  dz: [0.20, 0.17, 0.16, 0.18, 0.17, 0.19, 0.16, 0.18, 0.17, 0.18, 0.20],
  db: [4, -3, 3, -4, 3, -3, 4, -3, 3, -4, 3],
  dx: [0.006, -0.005, 0.004, -0.004, 0.004, -0.003, 0.004, -0.005, 0.004, -0.003, 0.004],
  dy: [-0.004, 0.003, -0.003, 0.004, -0.002, 0.003, -0.004, 0.003, -0.003, 0.003, -0.003],
};

// ---------------------------------------------------------------- utils
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const pad2 = (n) => String(n).padStart(2, '0');

export function hav(a, b) {
  const R = 6371000, toR = Math.PI / 180;
  const dLat = (b[0] - a[0]) * toR, dLng = (b[1] - a[1]) * toR;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * toR) * Math.cos(b[0] * toR) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(x)));
}

function parseLatLng(s) {
  if (s == null) return null;
  if (Array.isArray(s) && s.length >= 2) return [+s[0], +s[1]];
  const m = String(s).match(/(-?\d+(?:\.\d+)?)\D+(-?\d+(?:\.\d+)?)/);
  if (!m) return null;
  const lat = +m[1], lng = +m[2];
  if (!isFinite(lat) || !isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  if (lat === 0 && lng === 0) return null;
  return [lat, lng];
}

function dayOfISOString(s) {
  if (typeof s !== 'string') return null;
  const m = s.match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : null;
}
function dayLocal(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}
function dayUTC(ms) {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
}
function parts(day) { return { y: +day.slice(0, 4), m: +day.slice(5, 7), d: +day.slice(8, 10) }; }
function dayToUTC(day) { const p = parts(day); return Date.UTC(p.y, p.m - 1, p.d); }
export function dayDiff(a, b) { return Math.round((dayToUTC(b) - dayToUTC(a)) / DAY_MS); }
export function addDays(day, n) { return new Date(dayToUTC(day) + n * DAY_MS).toISOString().slice(0, 10); }
export function sourceDayList(src, startDay, endDay) {
  const out = [];
  let cur = startDay;
  let guard = 0;
  while (cur <= endDay && guard++ < 5000) {
    out.push(cur);
    cur = addDays(cur, 1);
  }
  return out;
}

// e.g. "12–17 Nov" / "29 Nov–2 Des" / "29 Des 2025–3 Jan 2026" / "12 Nov"
export function fmtRange(aDay, bDay) {
  const A = parts(aDay), B = parts(bDay);
  if (A.y !== B.y) return `${A.d} ${MONTHS[A.m - 1]} ${A.y}–${B.d} ${MONTHS[B.m - 1]} ${B.y}`;
  if (A.m !== B.m) return `${A.d} ${MONTHS[A.m - 1]}–${B.d} ${MONTHS[B.m - 1]}`;
  if (A.d !== B.d) return `${A.d}–${B.d} ${MONTHS[A.m - 1]}`;
  return `${A.d} ${MONTHS[A.m - 1]}`;
}
export function rangeYear(aDay, bDay) {
  const A = parts(aDay), B = parts(bDay);
  return A.y === B.y ? String(A.y) : '';
}
export function fmtLongDate(day) {
  const p = parts(day);
  return `${p.d} ${MONTHS[p.m - 1]} ${p.y}`;
}
export function monthYear(day) { const p = parts(day); return `${MONTHS[p.m - 1]} ${p.y}`; }
export function eyebrowText(firstDay, lastDay) {
  const A = parts(firstDay), B = parts(lastDay);
  if (A.y === B.y && A.m === B.m) return `${MONTHS_UP[A.m - 1]} ${A.y}`;
  if (A.y === B.y) return `${MONTHS_UP[A.m - 1]} – ${MONTHS_UP[B.m - 1]} ${A.y}`;
  return `${MONTHS_UP[A.m - 1]} ${A.y} – ${MONTHS_UP[B.m - 1]} ${B.y}`;
}
export function periodText(firstDay, lastDay) {
  const A = parts(firstDay), B = parts(lastDay);
  if (A.y === B.y && A.m === B.m) return `${MONTHS[A.m - 1]} ${A.y}`;
  if (A.y === B.y) return `${MONTHS[A.m - 1]}–${MONTHS[B.m - 1]} ${A.y}`;
  return `${MONTHS[A.m - 1]} ${A.y} – ${MONTHS[B.m - 1]} ${B.y}`;
}
export function chapterSubtitle(area, range, year) {
  const right = `${range}${year ? ' ' + year : ''}`;
  return area ? `${area} · ${right}` : right;
}

function makeError(message, code) {
  const e = new Error(message);
  e.code = code;
  return e;
}

// ---------------------------------------------------------------- colours
function hslToHex(h, s, l) {
  s /= 100; l /= 100;
  const k = (n) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  const to = (x) => Math.round(255 * x).toString(16).padStart(2, '0');
  return '#' + to(f(0)) + to(f(8)) + to(f(4));
}

// ---------------------------------------------------------------- smoothing (Chaikin) + local metric projection
function smoothTrip(sub, iterations) {
  iterations = iterations == null ? 2 : iterations;
  const lat0 = sub[0][0];
  const kx = 111320 * Math.cos(lat0 * Math.PI / 180);
  const ky = 110540;
  let arr = sub.map((p) => [p[1] * kx, p[0] * ky]);
  for (let it = 0; it < iterations; it++) {
    const out = [arr[0]];
    for (let i = 0; i < arr.length - 1; i++) {
      const x1 = arr[i][0], y1 = arr[i][1], x2 = arr[i + 1][0], y2 = arr[i + 1][1];
      out.push([0.75 * x1 + 0.25 * x2, 0.75 * y1 + 0.25 * y2]);
      out.push([0.25 * x1 + 0.75 * x2, 0.25 * y1 + 0.75 * y2]);
    }
    out.push(arr[arr.length - 1]);
    arr = out;
  }
  return arr.map(([x, y]) => [+(y / ky).toFixed(6), +(x / kx).toFixed(6)]);
}

// ---------------------------------------------------------------- extraction
function blankResult(kind) {
  return { kind, pts: [], home: null, work: null, segCount: 0 };
}
function avgLL(list) {
  if (!list.length) return null;
  let la = 0, ln = 0;
  for (const p of list) { la += p[0]; ln += p[1]; }
  return [la / list.length, ln / list.length];
}

function extractSemantic(segs, profile) {
  const res = blankResult('semanticSegments');
  res.segCount = segs.length;
  const seen = new Set();
  const pw = { HOME: [], WORK: [] };
  for (let s = 0; s < segs.length; s++) {
    const seg = segs[s];
    if (!seg) continue;
    if (Array.isArray(seg.timelinePath)) {
      for (let j = 0; j < seg.timelinePath.length; j++) {
        const p = seg.timelinePath[j];
        if (!p) continue;
        const t = Date.parse(p.time);
        const ll = parseLatLng(p.point);
        if (!isFinite(t) || !ll) continue;
        const key = Math.floor(t / 1000);
        if (seen.has(key)) continue;
        seen.add(key);
        res.pts.push({ t, day: dayOfISOString(p.time) || dayLocal(t), ll });
      }
    }
    const cand = seg.visit && seg.visit.topCandidate;
    if (cand && (cand.semanticType === 'HOME' || cand.semanticType === 'WORK')) {
      const ll = parseLatLng(cand.placeLocation && cand.placeLocation.latLng);
      if (ll) pw[cand.semanticType].push(ll);
    }
  }
  // frequentPlaces from the exported profile are the most reliable source
  if (profile && Array.isArray(profile.frequentPlaces)) {
    for (const fp of profile.frequentPlaces) {
      if (!fp) continue;
      const ll = parseLatLng(fp.placeLocation);
      if (!ll) continue;
      if (fp.label === 'HOME' && !res.home) res.home = ll;
      if (fp.label === 'WORK' && !res.work) res.work = ll;
    }
  }
  if (!res.home) res.home = avgLL(pw.HOME);
  if (!res.work) res.work = avgLL(pw.WORK);
  return res;
}

function extractLegacyObjects(objs) {
  const res = blankResult('timelineObjects');
  res.segCount = objs.length;
  const seen = new Set();
  const pw = { HOME: [], WORK: [] };
  const push = (t, ll) => {
    if (!isFinite(t) || !ll) return;
    const key = Math.floor(t / 1000);
    if (seen.has(key)) return;
    seen.add(key);
    res.pts.push({ t, day: dayUTC(t), ll });
  };
  const e7 = (loc) => {
    if (!loc || typeof loc.latitudeE7 !== 'number' || typeof loc.longitudeE7 !== 'number') return null;
    const ll = [loc.latitudeE7 / 1e7, loc.longitudeE7 / 1e7];
    if (!isFinite(ll[0]) || !isFinite(ll[1]) || Math.abs(ll[0]) > 90 || Math.abs(ll[1]) > 180) return null;
    return ll;
  };
  for (const o of objs) {
    if (!o) continue;
    if (o.placeVisit) {
      const pv = o.placeVisit;
      const loc = pv.location || {};
      const ll = e7(loc);
      const dur = pv.duration || {};
      const st = Date.parse(dur.startTimestamp), en = Date.parse(dur.endTimestamp);
      if (ll) {
        if (loc.semanticType === 'HOME') pw.HOME.push(ll);
        if (loc.semanticType === 'WORK') pw.WORK.push(ll);
        push(st, ll); push(en, ll);
      }
    } else if (o.activitySegment) {
      const a = o.activitySegment;
      const dur = a.duration || {};
      const st = Date.parse(dur.startTimestamp), en = Date.parse(dur.endTimestamp);
      const sll = e7(a.startLocation), ell = e7(a.endLocation);
      if (!isFinite(st) || !isFinite(en)) continue;
      const seq = [];
      const wp = a.waypointPath && a.waypointPath.waypoints;
      const rp = a.simplifiedRawPath && a.simplifiedRawPath.points;
      if (Array.isArray(wp) && wp.length) {
        for (const w of wp) { const ll = e7(w); if (ll) seq.push({ ll }); }
        if (sll && (!seq.length || hav(seq[0].ll, sll) > 30)) seq.unshift({ ll: sll });
        if (ell && hav(seq[seq.length - 1].ll, ell) > 30) seq.push({ ll: ell });
        const n = seq.length;
        seq.forEach((q, i) => push(st + (en - st) * (n === 1 ? 0 : i / (n - 1)), q.ll));
      } else if (Array.isArray(rp) && rp.length) {
        let anyT = false;
        rp.forEach((q) => {
          const ll = e7(q); if (!ll) return;
          const tt = Date.parse(q.timestamp);
          if (isFinite(tt)) { anyT = true; push(tt, ll); }
          else seq.push({ ll });
        });
        if (!anyT && seq.length) {
          const n = seq.length;
          seq.forEach((q, i) => push(st + (en - st) * (n === 1 ? 0 : i / (n - 1)), q.ll));
        }
      } else {
        if (sll) push(st, sll);
        if (ell) push(en, ell);
      }
    }
  }
  res.home = avgLL(pw.HOME);
  res.work = avgLL(pw.WORK);
  return res;
}

function extractRecords(locs) {
  const res = blankResult('records');
  res.segCount = locs.length;
  const seen = new Set();
  for (const l of locs) {
    if (!l) continue;
    if (typeof l.latitudeE7 !== 'number' || typeof l.longitudeE7 !== 'number') continue;
    if (typeof l.accuracy === 'number' && l.accuracy > 150) continue;
    let t;
    if (typeof l.timestamp === 'string') t = Date.parse(l.timestamp);
    else if (typeof l.timestamp === 'number') t = l.timestamp;
    else if (typeof l.timestampMs === 'string' || typeof l.timestampMs === 'number') t = +l.timestampMs;
    if (!isFinite(t)) continue;
    const ll = [l.latitudeE7 / 1e7, l.longitudeE7 / 1e7];
    if (Math.abs(ll[0]) > 90 || Math.abs(ll[1]) > 180 || (ll[0] === 0 && ll[1] === 0)) continue;
    // 1-minute resolution is plenty for trip detection and keeps huge exports manageable
    const key = Math.floor(t / 60000);
    if (seen.has(key)) continue;
    seen.add(key);
    res.pts.push({ t, day: dayLocal(t), ll });
  }
  return res;
}

export function extract(raw) {
  if (!raw || typeof raw !== 'object') {
    throw makeError('File tidak berisi data JSON yang dikenali.', 'UNSUPPORTED_FORMAT');
  }
  let res;
  if (Array.isArray(raw.semanticSegments)) res = extractSemantic(raw.semanticSegments, raw.userLocationProfile);
  else if (Array.isArray(raw.timelineObjects)) res = extractLegacyObjects(raw.timelineObjects);
  else if (Array.isArray(raw.locations)) res = extractRecords(raw.locations);
  else if (Array.isArray(raw)) {
    const first = raw.find(Boolean) || {};
    if (first.timelinePath || first.visit || first.activity || first.startTime) res = extractSemantic(raw, null);
    else if (typeof first.latitudeE7 === 'number') res = extractRecords(raw);
    else throw makeError('Format file tidak didukung.', 'UNSUPPORTED_FORMAT');
  } else {
    throw makeError('Format file tidak didukung. Gunakan file Timeline.json / location-history.json hasil ekspor Google Maps.', 'UNSUPPORTED_FORMAT');
  }
  res.pts.sort((a, b) => a.t - b.t);
  return res;
}

// ---------------------------------------------------------------- compact source (stored in IndexedDB, supports re-filtering by date range)
export function packSource(ex) {
  const days = [];
  const dayIdx = new Map();
  const pts = new Array(ex.pts.length);
  for (let i = 0; i < ex.pts.length; i++) {
    const p = ex.pts[i];
    let di = dayIdx.get(p.day);
    if (di === undefined) { di = days.length; days.push(p.day); dayIdx.set(p.day, di); }
    pts[i] = [p.t, +p.ll[0].toFixed(6), +p.ll[1].toFixed(6), di];
  }
  return {
    v: 1, kind: ex.kind, segCount: ex.segCount,
    home: ex.home ? [+ex.home[0].toFixed(6), +ex.home[1].toFixed(6)] : null,
    work: ex.work ? [+ex.work[0].toFixed(6), +ex.work[1].toFixed(6)] : null,
    days, pts,
  };
}

export function unpackSource(src) {
  const days = src.days || [];
  const pts = new Array(src.pts.length);
  for (let i = 0; i < src.pts.length; i++) {
    const p = src.pts[i];
    pts[i] = { t: p[0], ll: [p[1], p[2]], day: days[p[3]] || days[0] };
  }
  return { kind: src.kind, segCount: src.segCount || 0, home: src.home || null, work: src.work || null, pts };
}

export function sourceInfo(src) {
  const days = src.days || [];
  const n = src.pts.length;
  let firstT = Infinity, lastT = -Infinity;
  for (let i = 0; i < n; i++) { const t = src.pts[i][0]; if (t < firstT) firstT = t; if (t > lastT) lastT = t; }
  const firstDay = days.length ? (src.pts[0] ? days[src.pts[0][3]] : days[0]) : '';
  // first/last day by time (points are sorted, but be safe)
  let firstDayT = '9999-12-31', lastDayT = '0000-01-01';
  for (let i = 0; i < n; i++) {
    const p = src.pts[i];
    if (p[0] === firstT && days[p[3]] < firstDayT) firstDayT = days[p[3]];
    if (p[0] === lastT && days[p[3]] > lastDayT) lastDayT = days[p[3]];
  }
  return {
    firstDay: firstDayT === '9999-12-31' ? firstDay : firstDayT,
    lastDay: lastDayT === '0000-01-01' ? (days[days.length - 1] || '') : lastDayT,
    firstMs: firstT, lastMs: lastT, pointCount: n, kind: src.kind,
    activeDays: days.length,
  };
}

export function buildSource(raw) {
  const ex = extract(raw);
  if (!ex.pts.length) {
    throw makeError('Tidak ada titik lokasi di dalam file ini. Pastikan Linimasa (Timeline) aktif saat kamu bepergian, lalu ekspor ulang.', 'NO_POINTS');
  }
  return packSource(ex);
}

// ---------------------------------------------------------------- trips
function detectTrips(pts) {
  const steps = [];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    const dt = (b.t - a.t) / 60000;
    if (dt <= 0 || dt > STEP_MAX_GAP_MIN) continue;
    const dist = hav(a.ll, b.ll);
    if (dist >= STEP_MIN_M && dist / dt >= STEP_MIN_SPEED) steps.push({ i, dt, dist });
  }
  const bouts = [];
  let cur = null;
  for (const s of steps) {
    const prev = cur ? cur[cur.length - 1] : null;
    const gapMin = prev ? (pts[s.i].t - pts[prev.i].t) / 60000 : null;
    if (cur && gapMin <= GAP_MIN) cur.push(s);
    else { if (cur) bouts.push(cur); cur = [s]; }
  }
  if (cur) bouts.push(cur);

  const trips = [];
  for (const bt of bouts) {
    const si = bt[0].i - 1, ei = bt[bt.length - 1].i;
    const sub = pts.slice(si, ei + 1);
    let dist = 0;
    for (let j = 1; j < sub.length; j++) dist += Math.min(hav(sub[j - 1].ll, sub[j].ll), 2000);
    if (dist < MIN_TRIP_M) continue;
    trips.push({
      day: sub[0].day,
      endDay: sub[sub.length - 1].day,
      st: sub[0].t,
      en: sub[sub.length - 1].t,
      dist,
      n: sub.length,
      raw: sub.map((p) => [+p.ll[0].toFixed(6), +p.ll[1].toFixed(6)]),
    });
  }
  return trips;
}

function totalPts(list) {
  let s = 0;
  for (const t of list) s += t.n;
  return s;
}

// keep the film readable: most recent <= ~13 months, then oldest trimmed until budgets fit
function limitWindow(trips) {
  if (!trips.length) return { trips: [], windowed: false };
  let list = trips.slice();
  let windowed = false;
  const last = list[list.length - 1];
  const cutoff = last.st - (MAX_WINDOW_DAYS - 1) * DAY_MS;
  if (list[0].st < cutoff) {
    const startIdx = list.findIndex((t) => t.st >= cutoff);
    if (startIdx > 0) { list = list.slice(startIdx); windowed = true; }
  }
  let guard = 0;
  while ((list.length > MAX_TRIPS || totalPts(list) > MAX_RAW_PTS) && list.length > 1 && guard++ < 100000) {
    list.shift();
    windowed = true;
  }
  return { trips: list, windowed };
}

// heuristic home/work when the export has no profile hints
function inferPlaces(trips) {
  const clusters = new Map();
  const add = (p, t) => {
    const key = `${Math.round(p[0] / 0.004)}|${Math.round(p[1] / 0.004)}`;
    let c = clusters.get(key);
    if (!c) { c = { lat: 0, lng: 0, n: 0, home: 0, work: 0 }; clusters.set(key, c); }
    c.lat += p[0]; c.lng += p[1]; c.n++;
    const h = new Date(t).getHours();
    if (h >= 22 || h < 6) c.home++;
    if (h >= 9 && h < 17) c.work++;
  };
  for (const tr of trips) {
    if (!tr.raw.length) continue;
    add(tr.raw[0], tr.st);
    add(tr.raw[tr.raw.length - 1], tr.en);
  }
  let best = null;
  for (const c of clusters.values()) {
    const score = c.home * 2.2 + c.work + c.n * 0.4;
    if (!best || score > best.score) best = { c, score };
  }
  if (!best || best.c.n < 3) return { home: null, work: null };
  const h = [best.c.lat / best.c.n, best.c.lng / best.c.n];
  let second = null;
  for (const c of clusters.values()) {
    if (c === best.c) continue;
    const ll = [c.lat / c.n, c.lng / c.n];
    if (hav(ll, h) < 900) continue;
    const score = c.work * 2 + c.n;
    if (!second || score > second.score) second = { ll, score, c };
  }
  const homePt = best.c.n >= 3 ? { name: 'Rumah', lat: +h[0].toFixed(6), lng: +h[1].toFixed(6) } : null;
  let workPt = null;
  if (second && second.c.n >= 3 && second.c.work >= 2) {
    workPt = { name: 'Kantor', lat: +second.ll[0].toFixed(6), lng: +second.ll[1].toFixed(6) };
  }
  return { home: homePt, work: workPt };
}

// ---------------------------------------------------------------- chapters
function weightOf(distM) {
  return Math.pow(distM / 1000, 0.55);
}

function partitionDays(days, dayW, k) {
  // DP: partition days into k contiguous non-empty groups, minimizing squared deviation from target weight
  const n = days.length;
  k = Math.min(k, n);
  const pref = [0];
  for (let i = 0; i < n; i++) pref.push(pref[i] + dayW[i]);
  const target = pref[n] / k;
  const INF = 1e300;
  const dp = Array.from({ length: k + 1 }, () => new Array(n + 1).fill(INF));
  const prev = Array.from({ length: k + 1 }, () => new Array(n + 1).fill(-1));
  dp[0][0] = 0;
  const cost = (i, j) => { const d = pref[j] - pref[i] - target; return d * d; };
  for (let g = 1; g <= k; g++) {
    for (let j = g; j <= n; j++) {
      let best = INF, bi = -1;
      for (let i = g - 1; i < j; i++) {
        const v = dp[g - 1][i] + cost(i, j);
        if (v < best) { best = v; bi = i; }
      }
      dp[g][j] = best; prev[g][j] = bi;
    }
  }
  const groups = [];
  let j = n;
  for (let g = k; g >= 1; g--) {
    const i = prev[g][j];
    groups.push([i, j - 1]);
    j = i;
  }
  groups.reverse();
  return groups;
}

function makeChapters(trips) {
  const byDay = new Map();
  for (const t of trips) {
    if (!byDay.has(t.day)) byDay.set(t.day, []);
    byDay.get(t.day).push(t);
  }
  const days = [...byDay.keys()].sort();
  const dayW = days.map((d) => byDay.get(d).reduce((a, t) => a + weightOf(t.dist), 0));
  const n = days.length;
  let k = clamp(Math.round(n / 3.9), 1, 11);
  k = Math.min(k, n) || 1;
  const groups = partitionDays(days, dayW, k);

  const chapters = [];
  groups.forEach(([gi, gj], idx) => {
    const dayList = days.slice(gi, gj + 1);
    const daySet = new Map(dayList.map((d) => [d, true]));
    const ts = trips.filter((t) => daySet.has(t.day));
    if (!ts.length) return;
    let latMin = 1e9, latMax = -1e9, lngMin = 1e9, lngMax = -1e9;
    let cLat = 0, cLng = 0, km = 0, nPts = 0;
    for (const t of ts) {
      km += t.dist;
      for (const p of t.raw) {
        cLat += p[0]; cLng += p[1]; nPts++;
        if (p[0] < latMin) latMin = p[0]; if (p[0] > latMax) latMax = p[0];
        if (p[1] < lngMin) lngMin = p[1]; if (p[1] > lngMax) lngMax = p[1];
      }
    }
    const c = idx % CAM.bearing.length;
    const firstDay = dayList[0], lastDay = dayList[dayList.length - 1];
    const range = fmtRange(firstDay, lastDay);
    const year = rangeYear(firstDay, lastDay);
    chapters.push({
      id: String.fromCharCode(65 + chapters.length),
      area: '',
      firstDay, lastDay, range, year,
      subtitle: chapterSubtitle('', range, year),
      tripIds: ts.map((t) => t.id),
      bounds: [[+lngMin.toFixed(6), +latMin.toFixed(6)], [+lngMax.toFixed(6), +latMax.toFixed(6)]],
      centroid: [+(cLng / nPts).toFixed(6), +(cLat / nPts).toFixed(6)],
      km: +(km / 1000).toFixed(1),
      weight: +ts.reduce((a, t) => a + weightOf(t.dist), 0).toFixed(2),
      bearing: CAM.bearing[c], pitch: CAM.pitch[c], dz: CAM.dz[c], db: CAM.db[c], dx: CAM.dx[c], dy: CAM.dy[c],
    });
  });
  return chapters;
}

// ---------------------------------------------------------------- base dataset
export function buildDatasetFromSource(src, opts) {
  opts = opts || {};
  const ex = unpackSource(src);
  let pts = ex.pts;
  let range = null;
  if (opts.range && (opts.range.start || opts.range.end)) {
    const s = opts.range.start || '0000-01-01';
    const e = opts.range.end || '9999-12-31';
    range = { start: s, end: e };
    pts = pts.filter((p) => p.day >= s && p.day <= e);
    if (!pts.length) throw makeError('Tidak ada data lokasi pada rentang tanggal yang dipilih.', 'NO_DATA');
  }
  if (!pts.length) throw makeError('Tidak ada titik lokasi di dalam file ini.', 'NO_POINTS');

  const allTrips = detectTrips(pts);
  if (!allTrips.length) {
    throw makeError('Tidak ditemukan perjalanan (minimal 300 m) pada rentang ini. Coba pilih rentang yang lebih lebar.', 'NO_TRIPS');
  }
  const lim = limitWindow(allTrips);
  const kept = lim.trips;

  // finalise trips (smoothing + colour)
  const trips = kept.map((t, idx) => {
    const h = (idx * 137.508 + 188) % 360;
    return {
      id: idx + 1,
      day: t.day,
      endDay: t.endDay,
      st: t.st, en: t.en,
      dist: +t.dist.toFixed(1),
      color: hslToHex(h, 94, 65),
      light: hslToHex(h, 100, 86),
      glow: hslToHex(h, 100, 58),
      hue: +h.toFixed(1),
      raw: t.raw,
      pts: smoothTrip(t.raw, 2),
    };
  });

  // bounds / summary
  let latMin = 1e9, latMax = -1e9, lngMin = 1e9, lngMax = -1e9;
  let totalM = 0;
  const daySet = new Set();
  for (const t of trips) {
    totalM += t.dist;
    daySet.add(t.day);
    for (const p of t.raw) {
      if (p[0] < latMin) latMin = p[0]; if (p[0] > latMax) latMax = p[0];
      if (p[1] < lngMin) lngMin = p[1]; if (p[1] > lngMax) lngMax = p[1];
    }
  }
  const firstTripDay = trips[0].day;
  const lastTripDay = trips.reduce((a, t) => (t.endDay > a ? t.endDay : a), trips[0].endDay || trips[0].day);
  let firstDay;
  if (lim.windowed || range) firstDay = firstTripDay;
  else {
    // include a leading rest day (e.g. arrival evening before the first recorded trip) like the original film
    const firstPtDay = pts[0].day;
    firstDay = firstPtDay < firstTripDay && dayDiff(firstPtDay, firstTripDay) <= 2 ? firstPtDay : firstTripDay;
  }
  if (firstDay > lastTripDay) firstDay = firstTripDay;
  const calendarDays = dayDiff(firstDay, lastTripDay) + 1;
  const totalKm = totalM / 1000;

  // places
  let places = { home: null, work: null };
  if (ex.home || ex.work) {
    if (ex.home) places.home = { name: 'Rumah', lat: +ex.home[0].toFixed(6), lng: +ex.home[1].toFixed(6) };
    if (ex.work) places.work = { name: 'Kantor', lat: +ex.work[0].toFixed(6), lng: +ex.work[1].toFixed(6) };
  } else {
    const inferred = inferPlaces(kept);
    places = { home: inferred.home, work: inferred.work };
  }

  const chapters = makeChapters(trips);
  // safety: any trip not in a chapter (should not happen) gets appended to the last chapter
  const covered = new Set();
  chapters.forEach((c) => c.tripIds.forEach((id) => covered.add(id)));
  const missing = trips.filter((t) => !covered.has(t.id));
  if (missing.length && chapters.length) {
    const lastCh = chapters[chapters.length - 1];
    lastCh.tripIds = lastCh.tripIds.concat(missing.map((t) => t.id)).sort((a, b) => a - b);
    for (const t of missing) {
      for (const p of t.raw) {
        if (p[0] < lastCh.bounds[0][1]) lastCh.bounds[0][1] = p[0];
        if (p[1] < lastCh.bounds[0][0]) lastCh.bounds[0][0] = p[1];
        if (p[0] > lastCh.bounds[1][1]) lastCh.bounds[1][1] = p[0];
        if (p[1] > lastCh.bounds[1][0]) lastCh.bounds[1][0] = p[1];
      }
    }
  }

  const introMonth = monthYear(firstTripDay);
  const eyebrow = eyebrowText(firstTripDay, lastTripDay);
  const periodLabel = periodText(firstTripDay, lastTripDay);

  return {
    version: 2,
    generatedAt: new Date().toISOString(),
    source: { kind: ex.kind, segmentCount: ex.segCount, pointCount: pts.length },
    range,
    meta: {
      title: 'Jejak Perjalanan',
      eyebrow,
      introMonth,
      introSubtitle: introMonth,
      finaleSubtitle: `${calendarDays} hari menjelajah`,
      periodLabel,
      sourceName: opts.sourceName || 'Google Timeline',
      regionIntro: '',
      regionFinale: '',
      windowed: lim.windowed,
      windowNote: lim.windowed
        ? `Menampilkan ${trips.length} perjalanan terakhir (${fmtRange(firstTripDay, lastTripDay)} ${rangeYear(firstTripDay, lastTripDay)}) agar film tetap cepat dan jelas.`
        : '',
    },
    summary: {
      totalKm: +totalKm.toFixed(1),
      totalKmRounded: Math.round(totalKm),
      tripCount: trips.length,
      activeDays: daySet.size,
      calendarDays,
      firstDay,
      lastDay: lastTripDay,
      firstTripDay,
      lastTripDay,
      bounds: [[+lngMin.toFixed(6), +latMin.toFixed(6)], [+lngMax.toFixed(6), +latMax.toFixed(6)]],
      windowed: lim.windowed,
      chapterCount: chapters.length,
    },
    places,
    labels: [],
    chapters,
    trips,
  };
}

export function buildDataset(raw, opts) {
  return buildDatasetFromSource(buildSource(raw), opts);
}

// ---------------------------------------------------------------- geo enrichment
const PLACE_SCORE = { city: 100, municipality: 92, town: 82, borough: 70, suburb: 62, quarter: 56, neighbourhood: 46, village: 42, hamlet: 32, isolated_dwelling: 20 };

function normName(s) {
  return String(s || '').trim().replace(/\s+/g, ' ').toLowerCase();
}
export function cleanCityName(s) {
  return String(s || '').trim().replace(/^(Kota Administrasi|Kota|Kabupaten|Kab\.?|City of|Municipality of|Distrik)\s+/i, '').trim();
}

function nearestTripDist(labels, trips) {
  // spatial hash of trip raw points (~2 km cells; search 9x9 neighbourhood = ~9 km radius)
  const CELL = 0.02;
  const grid = new Map();
  for (const t of trips) {
    for (const p of t.raw) {
      const k = `${Math.floor(p[0] / CELL)}|${Math.floor(p[1] / CELL)}`;
      let arr = grid.get(k);
      if (!arr) { arr = []; grid.set(k, arr); }
      arr.push(p);
    }
  }
  const out = new Float64Array(labels.length);
  for (let li = 0; li < labels.length; li++) {
    const L = labels[li];
    const cy = Math.floor(L.lat / CELL), cx = Math.floor(L.lng / CELL);
    let best = Infinity;
    for (let dy = -10; dy <= 10; dy++) {
      for (let dx = -10; dx <= 10; dx++) {
        const arr = grid.get(`${cy + dy}|${cx + dx}`);
        if (!arr) continue;
        for (let i = 0; i < arr.length; i++) {
          const d = hav([L.lat, L.lng], arr[i]);
          if (d < best) best = d;
        }
      }
    }
    out[li] = best; // Infinity when nothing within ~8 km
  }
  return out;
}

export function applyGeo(dataset, geo) {
  geo = geo || {};
  const rawLabels = Array.isArray(geo.labels) ? geo.labels : [];
  const rev = geo.reverse || {};
  if (!dataset.meta) dataset.meta = {};
  if (!dataset.labels) dataset.labels = [];

  // ---- labels: score, dedupe, rank
  if (rawLabels.length) {
    const valid = [];
    for (const l of rawLabels) {
      if (!l || !l.name) continue;
      const lat = +l.lat, lng = +l.lng;
      if (!isFinite(lat) || !isFinite(lng)) continue;
      const name = String(l.name).trim().replace(/\s+/g, ' ');
      if (name.length < 2 || name.length > 26) continue;
      if (/^\d+$/.test(name)) continue;
      const place = String(l.place || '').toLowerCase();
      const cls = PLACE_SCORE[place];
      if (!cls) continue;
      valid.push({ name, lat, lng, place, population: +l.population || 0, cls });
    }
    const dists = nearestTripDist(valid, dataset.trips);
    const seen = new Map();
    for (let i = 0; i < valid.length; i++) {
      const v = valid[i];
      const dKm = dists[i] === Infinity ? 30 : dists[i] / 1000;
      const popBonus = Math.min(40, Math.log10(Math.max(1, v.population)) * 10);
      const prox = Math.max(0, 34 - dKm * 2.2);
      const score = v.cls + popBonus + prox;
      const key = normName(v.name);
      const cur = seen.get(key);
      if (!cur || score > cur.score) seen.set(key, { ...v, dKm, score });
    }
    const ranked = [...seen.values()].sort((a, b) => b.score - a.score).filter((l) => l.dKm <= 30);
    // rank 1 = cities / towns (prominent), rank 2 = districts (suburbs etc.), rank 3 = local places.
    // Class priority keeps population tags on villages from pushing actual towns out of rank 1.
    const prominent = ranked.filter((l) => l.cls >= 80);
    const localPlaces = ranked.filter((l) => l.cls < 80);
    const picked = [];
    const R1 = 6, R2 = 8, R3 = 8;
    prominent.slice(0, R1).forEach((l) => picked.push({ ...l, rank: 1 }));
    if (prominent.length < R1) {
      localPlaces.slice(0, R1 - prominent.length).forEach((l) => picked.push({ ...l, rank: 1 }));
    }
    localPlaces.slice(0, R2).forEach((l) => picked.push({ ...l, rank: 2 }));
    localPlaces.slice(R2, R2 + R3).forEach((l) => picked.push({ ...l, rank: 3 }));
    dataset.labels = picked.map((l) => ({ name: l.name, lat: +l.lat.toFixed(5), lng: +l.lng.toFixed(5), rank: l.rank, place: l.place }));
  }

  // ---- chapter area names (e.g. "Kota Malang", "Kota Malang–Lawang")
  const tripById = new Map(dataset.trips.map((t) => [t.id, t]));
  const labelUse = dataset.labels.slice().sort((a, b) => a.rank - b.rank);
  const minDistToTrip = (ll, trip) => {
    let best = Infinity;
    const st = Math.max(1, Math.floor(trip.raw.length / 40)); // sample up to ~40 points for speed
    for (let i = 0; i < trip.raw.length; i += st) {
      const d = hav(ll, trip.raw[i]);
      if (d < best) best = d;
    }
    return best;
  };
  for (const ch of dataset.chapters) {
    const ts = ch.tripIds.map((id) => tripById.get(id)).filter(Boolean);
    const near = [];
    for (const l of labelUse) {
      if (l.rank > 2) continue;
      let dmin = Infinity;
      for (const t of ts) {
        const d = minDistToTrip([l.lat, l.lng], t);
        if (d < dmin) dmin = d;
      }
      const tol = l.rank === 1 ? 2500 : 1200;
      if (dmin <= tol) near.push({ l, dc: hav([l.lat, l.lng], [ch.centroid[1], ch.centroid[0]]) });
    }
    let area = '';
    if (near.length) {
      near.sort((a, b) => a.l.rank - b.l.rank || a.dc - b.dc);
      const primary = near[0].l;
      // prefer a different prominent label when the chapter reaches another town (> 8 km apart)
      let second = null;
      for (let i = 1; i < near.length; i++) {
        if (near[i].l.name !== primary.name && hav([near[i].l.lat, near[i].l.lng], [primary.lat, primary.lng]) > 8000) { second = near[i].l; break; }
      }
      area = second ? `${primary.name}–${second.name}` : primary.name;
    } else {
      let best = null;
      for (const l of labelUse) {
        const d = hav([l.lat, l.lng], [ch.centroid[1], ch.centroid[0]]);
        if (d <= 25000 && (!best || d < best.d)) best = { l, d };
      }
      if (best) area = best.l.name;
    }
    ch.area = area;
    ch.subtitle = chapterSubtitle(area, ch.range, ch.year);
  }

  // ---- region strings for intro & finale
  const state = String(rev.state || '').trim();
  const cityRaw = String(rev.city || rev.town || rev.county || '').trim();
  const city = cleanCityName(cityRaw);
  const country = String(rev.country || '').trim();
  const b = dataset.summary.bounds;
  const diagKm = hav([b[0][1], b[0][0]], [b[1][1], b[1][0]]) / 1000;
  // if the trip area is far from the reverse-geocoded point (huge country-level bbox), prefer the state
  let regionIntro = state || city || country || '';
  let regionFinale = '';
  if (city && diagKm <= 150) regionFinale = `${city} Raya`;
  else if (state) regionFinale = state;
  else if (city) regionFinale = city;
  else regionFinale = country;

  if (!regionIntro && dataset.labels.length) {
    const top = dataset.labels.slice().sort((a, b2) => a.rank - b2.rank)[0];
    if (top) regionFinale = top.name;
  }

  dataset.meta.regionIntro = regionIntro;
  dataset.meta.regionFinale = regionFinale;
  dataset.meta.introSubtitle = [regionIntro, dataset.meta.introMonth].filter(Boolean).join(' · ');
  dataset.meta.finaleSubtitle = `${dataset.summary.calendarDays} hari menjelajah${regionFinale ? ' ' + regionFinale : ''}`;
  return dataset;
}

export function bboxParam(dataset, pad) {
  const b = dataset.summary.bounds;
  const p = pad == null ? 0.03 : pad;
  return [b[0][0] - p, b[0][1] - p, b[1][0] + p, b[1][1] + p].map((x) => +x.toFixed(4)).join(',');
}

export const CONSTANTS = { STEP_MIN_M, STEP_MIN_SPEED, GAP_MIN, MIN_TRIP_M, MAX_TRIPS, MAX_RAW_PTS, MAX_WINDOW_DAYS };
