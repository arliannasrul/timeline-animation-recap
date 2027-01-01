/* Jejak Perjalanan — deterministic frame renderer (MapLibre + Canvas2D overlay).
 * Shared by the interactive viewer: supports deterministic frame capture (renderAt)
 * and realtime playback (play / stop) on a fixed 1080x1920 stage scaled with CSS.
 */
export async function createJejak(options) {
  'use strict';
  const opts = options || {};
  const container = opts.container;
  const tilesUrl = opts.tilesUrl || '/api/tiles/{z}/{y}/{x}.jpg';
  const maplibregl = typeof window !== 'undefined' ? window.maplibregl : null;
  if (!maplibregl) throw new Error('MapLibre GL belum dimuat.');
  if (!container) throw new Error('Elemen container belum disiapkan.');

  const W = 1080, H = 1920, FPS = 30;
  const INTRO_END = 1.05;        // chapters start
  const FINALE_DUR = 3.75;       // finale duration (keeps finale animations intact)
  let DURATION = clampInitialDuration(opts.duration);
  let CH_TOTAL = Math.max(2, DURATION - INTRO_END - FINALE_DUR);
  let FINALE_START = INTRO_END + CH_TOTAL;
  const TRANS_PRE = 0.38, TRANS_POST = 0.32;
  const FONT = '"Plus Jakarta Sans", sans-serif';

  function clampInitialDuration(v) {
    const n = Number(v);
    if (!Number.isFinite(n) || n <= 0) return 28.0;
    return Math.max(10, Math.min(180, n));
  }

  const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
  const lerp = (a, b, t) => a + (b - a) * t;
  const lerpAngle = (a, b, t) => {
    let d = ((b - a + 540) % 360) - 180;
    return a + d * t;
  };
  const smooth = (x) => { x = clamp(x); return x * x * (3 - 2 * x); };
  const smootherstep = (x) => { x = clamp(x); return x * x * x * (x * (x * 6 - 15) + 10); };
  const easeInOutCubic = (x) => { x = clamp(x); return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; };
  const easeOutCubic = (x) => 1 - Math.pow(1 - clamp(x), 3);
  const backOut = (x) => { x = clamp(x); const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2); };
  const hexA = (hex, a) => {
    const n = parseInt(hex.slice(1), 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
  };
  const fmtNum = (n) => Math.round(n).toLocaleString('en-US');
  const fmtDist = (km) => km < 1 ? km.toFixed(1) : Math.round(km).toLocaleString('en-US');

  let DATA = null, map, ctx, glowCanvas, gctx, overlay = null, stageEl = null, ro = null;
  const tripRT = [];        // runtime per trip, indexed by id-1
  const chapterTimes = [];  // {start,end,dur,drawStart,drawEnd}
  let S = [];
  let chapterCams = [], finaleCamBase = null, introCam = null;
  let timeouts = 0;
  let rafPlay = 0, playing = false, playStart = 0, playFrom = 0, destroyed = false, mapReady = false;

  // ---------------------------------------------------------------- DOM + boot
  function buildDom() {
    container.classList.add('jj-root');
    container.innerHTML = '';
    const stage = document.createElement('div');
    stage.className = 'jj-stage';
    const mapEl = document.createElement('div');
    mapEl.className = 'jj-map';
    overlay = document.createElement('canvas');
    overlay.className = 'jj-overlay';
    overlay.width = W;
    overlay.height = H;
    stage.appendChild(mapEl);
    stage.appendChild(overlay);
    container.appendChild(stage);
    stageEl = stage;
    const applyScale = () => {
      const w = container.clientWidth || W;
      stage.style.transform = `scale(${w / W})`;
    };
    applyScale();
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(applyScale);
      ro.observe(container);
    }
    return mapEl;
  }

  async function boot() {
    if (document.fonts && document.fonts.load) {
      try {
        await Promise.all([
          document.fonts.load(`500 24px ${FONT}`),
          document.fonts.load(`600 24px ${FONT}`),
          document.fonts.load(`700 24px ${FONT}`),
          document.fonts.load(`800 24px ${FONT}`),
        ]);
      } catch (e) { /* fonts fall back to sans-serif */ }
    }
    const mapEl = buildDom();
    setData(opts.data);       // parse trips + chapters first so setupMap can read DATA.summary
    setupMap(mapEl);
    await new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('Peta terlalu lama dimuat. Periksa koneksi internet lalu coba lagi.')), 25000);
      map.on('load', () => { clearTimeout(t); resolve(); });
    });
    if (destroyed) return;
    mapReady = true;
    setupCameras();
  }

  function setData(newData) {
    DATA = newData;
    tripRT.length = 0;
    chapterTimes.length = 0;
    S = [];
    chapterCams = [];
    finaleCamBase = null;
    introCam = null;
    setupData();
    if (map && mapReady) setupCameras();
  }

  function setDuration(newDuration) {
    if (destroyed) return DURATION;
    stop();
    DURATION = clampInitialDuration(newDuration);
    CH_TOTAL = Math.max(2, DURATION - INTRO_END - FINALE_DUR);
    FINALE_START = INTRO_END + CH_TOTAL;
    if (DATA) {
      tripRT.length = 0;
      chapterTimes.length = 0;
      S = [];
      setupData();
    }
    return DURATION;
  }

  function setupData() {
    DATA.trips.forEach((t) => {
      // cumulative distance along smoothed points (meters)
      const pts = t.pts;
      const cum = [0];
      let total = 0;
      for (let i = 1; i < pts.length; i++) {
        total += hav(pts[i - 1], pts[i]);
        cum.push(total);
      }
      const rt = {
        ...t, distKm: t.dist / 1000, cum, total: Math.max(total, 1),
        chapter: -1, startT: 0, endT: 0, weight: Math.pow(t.dist / 1000, 0.55),
      };
      tripRT.push(rt);
    });

    // chapter durations weighted by trip weights
    const chWeights = DATA.chapters.map((c) => c.tripIds.reduce((a, id) => a + tripRT[id - 1].weight, 0));
    const sumW = chWeights.reduce((a, b) => a + b, 0);
    S = [INTRO_END];
    for (let i = 0; i < chWeights.length; i++) S.push(S[i] + CH_TOTAL * chWeights[i] / sumW);
    // fix exact end
    S[S.length - 1] = FINALE_START;

    DATA.chapters.forEach((c, i) => {
      const start = S[i], end = S[i + 1], dur = end - start;
      const drawStart = start + (i === 0 ? 0.17 : 0.11);
      const drawEnd = end - 0.045;
      const span = Math.max(0.1, drawEnd - drawStart);
      const ws = c.tripIds.map((id) => tripRT[id - 1].weight);
      const sw = ws.reduce((a, b) => a + b, 0);
      let cur = drawStart;
      c.tripIds.forEach((id, j) => {
        const d = span * ws[j] / sw;
        const rt = tripRT[id - 1];
        rt.chapter = i; rt.startT = cur; rt.endT = cur + d;
        cur += d;
      });
      chapterTimes.push({ start, end, dur, drawStart, drawEnd });
    });
  }

  function hav(a, b) {
    const R = 6371000, toR = Math.PI / 180;
    const dLat = (b[0] - a[0]) * toR, dLng = (b[1] - a[1]) * toR;
    const x = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * toR) * Math.cos(b[0] * toR) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(x));
  }

  function setupMap(mapEl) {
    const b = DATA.summary.bounds;
    const mid = [(b[0][0] + b[1][0]) / 2, (b[0][1] + b[1][1]) / 2];
    const style = {
      version: 8,
      sources: {
        sat: {
          type: 'raster',
          tiles: [tilesUrl],
          tileSize: 256,
          minzoom: 0,
          maxzoom: 17,
          attribution: 'Esri World Imagery',
        },
      },
      layers: [
        { id: 'bg', type: 'background', paint: { 'background-color': '#04070d' } },
        {
          id: 'sat', type: 'raster', source: 'sat',
          paint: {
            'raster-fade-duration': 0,
            'raster-saturation': -0.28,
            'raster-contrast': 0.05,
            'raster-brightness-min': 0.0,
            'raster-brightness-max': 0.77,
            'raster-hue-rotate': 0,
          },
        },
      ],
    };
    map = new maplibregl.Map({
      container: mapEl,
      style,
      center: mid,
      zoom: 8,
      pitch: 38,
      bearing: -6,
      interactive: false,
      attributionControl: false,
      preserveDrawingBuffer: true,
      fadeDuration: 0,
      maxPitch: 60,
      renderWorldCopies: false,
      refreshExpiredTiles: false,
      canvasContextAttributes: { antialias: true, preserveDrawingBuffer: true },
    });
    ctx = overlay.getContext('2d');
    glowCanvas = document.createElement('canvas');
    glowCanvas.width = W / 2; glowCanvas.height = H / 2;
    gctx = glowCanvas.getContext('2d');
  }

  // ---------------------------------------------------------------- cameras
  function setCam(c) {
    map.jumpTo({ center: c.center, zoom: c.zoom, bearing: c.bearing, pitch: c.pitch });
  }

  // Fit bounds so that a set of points stays inside the usable rectangle.
  function fitCam(bounds, opts, testPoints) {
    const { top, bottom, left, right, bearing, pitch, maxZoom = 15.2, minZoom = 6.2 } = opts;
    const pts = testPoints && testPoints.length ? testPoints : [
      [bounds[0][0], bounds[0][1]], [bounds[1][0], bounds[0][1]], [bounds[0][0], bounds[1][1]], [bounds[1][0], bounds[1][1]],
      [(bounds[0][0] + bounds[1][0]) / 2, (bounds[0][1] + bounds[1][1]) / 2],
    ];
    const availW = W - left - right, availH = bottom - top;
    const tx = left + availW / 2, ty = top + availH / 2;

    // initial guess: bbox center, zoom mapped to the larger dimension
    const c = {
      center: [(bounds[0][0] + bounds[1][0]) / 2, (bounds[0][1] + bounds[1][1]) / 2],
      zoom: clamp((opts.zoomGuess || 12.8), minZoom, maxZoom), bearing, pitch,
    };

    for (let iter = 0; iter < 14; iter++) {
      setCam(c);
      let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9;
      for (const [lng, lat] of pts) {
        const p = map.project([lng, lat]);
        if (p.x < minX) minX = p.x; if (p.x > maxX) maxX = p.x;
        if (p.y < minY) minY = p.y; if (p.y > maxY) maxY = p.y;
      }
      const bw = Math.max(maxX - minX, 1), bh = Math.max(maxY - minY, 1);
      const s = Math.min(availW / bw, availH / bh);
      let zoomStep = 0;
      if (s < 0.992) zoomStep = Math.log2(s) * 0.92;
      else if (s > 1.008) zoomStep = Math.min(Math.log2(s) * 0.55, 0.35);
      c.zoom = clamp(c.zoom + zoomStep, minZoom, maxZoom);

      // recenter based on the measured bbox (approximate, iterate to converge)
      const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
      const dx = tx - cx, dy = ty - cy;
      if (Math.abs(dx) > 0.8 || Math.abs(dy) > 0.8) {
        const p0 = map.unproject([W / 2, H / 2]);
        const p1 = map.unproject([W / 2 + dx, H / 2 + dy]);
        c.center = [c.center[0] - (p1.lng - p0.lng), c.center[1] - (p1.lat - p0.lat)];
      }
      if (zoomStep === 0 && Math.abs(dx) <= 1.2 && Math.abs(dy) <= 1.2) break;
    }
    // final safety: shrink if needed
    for (let k = 0; k < 3; k++) {
      setCam(c);
      let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9;
      for (const [lng, lat] of pts) {
        const p = map.project([lng, lat]);
        if (p.x < minX) minX = p.x; if (p.x > maxX) maxX = p.x;
        if (p.y < minY) minY = p.y; if (p.y > maxY) maxY = p.y;
      }
      const s = Math.min(availW / Math.max(maxX - minX, 1), availH / Math.max(maxY - minY, 1));
      if (s < 0.992) c.zoom = clamp(c.zoom + Math.log2(s) * 0.995, minZoom, maxZoom); else break;
    }
    setCam(c);
    return c;
  }

  function setupCameras() {
    // intro camera: wide regional view offset to the north-west of the travelled area
    const sb = DATA.summary.bounds;
    const spanLng = Math.max(sb[1][0] - sb[0][0], 0.015);
    const spanLat = Math.max(sb[1][1] - sb[0][1], 0.015);
    const bc = [(sb[0][0] + sb[1][0]) / 2, (sb[0][1] + sb[1][1]) / 2];
    const introZoom = clamp(Math.log2((30 * 360) / (256 * spanLng)) - 0.1, 3.2, 9.6);
    introCam = {
      center: [bc[0] - 1.65 * spanLng, clamp(bc[1] + 1.15 * spanLat, -78, 78)],
      zoom: introZoom,
      bearing: -6,
      pitch: 36,
    };

    chapterCams = DATA.chapters.map((c, i) => {
      const def = c;
      const pts = [];
      for (const id of c.tripIds) {
        const rt = tripRT[id - 1];
        for (let j = 0; j < rt.pts.length; j += 2) pts.push([rt.pts[j][1], rt.pts[j][0]]);
      }
      const base = fitCam(c.bounds, {
        top: 350, bottom: H - 150, left: 54, right: 54,
        bearing: def.bearing, pitch: def.pitch, maxZoom: 14.9, minZoom: 4.4,
      }, pts);
      return {
        base,
        dx: def.dx, dy: def.dy, dz: def.dz, db: def.db, dp: 0.8,
      };
    });

    const allPts = [];
    for (const rt of tripRT) for (let j = 0; j < rt.pts.length; j += 3) allPts.push([rt.pts[j][1], rt.pts[j][0]]);
    finaleCamBase = fitCam(DATA.summary.bounds, {
      top: 402, bottom: H - 374, left: 46, right: 46,
      bearing: -3, pitch: 43, maxZoom: 14.2, minZoom: 4.4,
    }, allPts);
  }

  // ---------------------------------------------------------------- chapter camera
  // Each chapter holds a steady wide framing of its full route with varied, eased Ken Burns
  // motion (push-in, pull-back reveal, breathing arc, drift-in) so zoom never feels monotonous.
  // Between chapters, camAt() glides with C2 smootherstep easing and a subtle distance-aware
  // parabolic zoom arc (like a drone flyTo).
  function chapterCamAt(t, idx) {
    const n = DATA.chapters.length;
    const i = clamp(idx, 0, n - 1);
    const cc = chapterCams[i];
    const ct = chapterTimes[i];
    const u = clamp((t - ct.start) / Math.max(ct.dur, 1e-6), 0, 1);
    const e = smootherstep(u);
    const arc = Math.sin(Math.PI * u);
    const b = cc.base;

    let zoomDelta = 0;
    let bearingDelta = cc.db * 1.25 * e;
    let pitchDelta = (i % 2 === 0 ? 1.8 : -1.4) * e;
    const mode = i % 4;
    if (mode === 0) {
      // gentle push-in
      zoomDelta = Math.max(0.24, Math.abs(cc.dz) * 1.45) * e;
    } else if (mode === 1) {
      // calm pull-back reveal (starts slightly closer, opens to show the corridor)
      zoomDelta = 0.14 - 0.28 * e;
      bearingDelta = cc.db * 1.15 * (e - 0.5);
    } else if (mode === 2) {
      // breathing arc (gently lifts in and settles out)
      zoomDelta = 0.20 * arc;
      bearingDelta = cc.db * 1.55 * e;
      pitchDelta = 2.0 * arc;
    } else {
      // smooth drift-in with subtle pitch sweep
      zoomDelta = Math.max(0.18, Math.abs(cc.dz) * 1.1) * e;
      pitchDelta = -1.6 * e + 0.8 * arc;
    }

    return {
      center: [b.center[0] + cc.dx * e, b.center[1] + cc.dy * e],
      zoom: clamp(b.zoom + zoomDelta, 4.4, 15.2),
      bearing: b.bearing + bearingDelta,
      pitch: clamp(b.pitch + pitchDelta, 28, 58),
    };
  }

  function transitionWindow(i) {
    const prevDur = i > 0 ? chapterTimes[i - 1].dur : S[0];
    const nextDur = i < chapterTimes.length ? chapterTimes[i].dur : 1.0;
    return {
      pre: Math.min(TRANS_PRE, prevDur * 0.40),
      post: Math.min(TRANS_POST, nextDur * 0.40),
    };
  }

  function mixCam(a, b, e, useArc = false) {
    let zoom = lerp(a.zoom, b.zoom, e);
    if (useArc) {
      const avgZoom = (a.zoom + b.zoom) / 2;
      const distDeg = Math.hypot(b.center[0] - a.center[0], b.center[1] - a.center[1]);
      const viewDeg = (360 * (W / 256)) / Math.pow(2, avgZoom);
      const ratio = distDeg / Math.max(viewDeg, 1e-4);
      if (ratio > 0.35) {
        const dip = clamp(Math.log2(1 + (ratio - 0.35) * 0.85) * 0.9, 0, 1.35);
        zoom = Math.max(4.0, zoom - dip * Math.sin(Math.PI * e));
      }
    }
    return {
      center: [lerp(a.center[0], b.center[0], e), lerp(a.center[1], b.center[1], e)],
      zoom,
      bearing: lerpAngle(a.bearing, b.bearing, e),
      pitch: lerp(a.pitch, b.pitch, e),
    };
  }

  function camAt(t) {
    const n = DATA.chapters.length;
    if (t >= FINALE_START) {
      const u = clamp((t - FINALE_START) / Math.max(DURATION - FINALE_START, 1e-6), 0, 1);
      const eu = smootherstep(u);
      const target = {
        center: [finaleCamBase.center[0] - 0.004 * eu, finaleCamBase.center[1] - 0.003 * eu],
        zoom: finaleCamBase.zoom - 0.14 * eu,
        bearing: finaleCamBase.bearing + 2.8 * eu,
        pitch: finaleCamBase.pitch - 1.5 * eu,
      };
      const x = clamp((t - FINALE_START) / Math.min(1.30, (DURATION - FINALE_START) * 0.75));
      return mixCam(chapterCamAt(FINALE_START, n - 1), target, smootherstep(x), true);
    }
    const introSpan = S[0] + Math.min(TRANS_POST, chapterTimes[0].dur * 0.40);
    if (t < introSpan) {
      // continuous dive from wide regional intro into chapter 0 with zero snap at S[0]
      const x = clamp(t / introSpan);
      return mixCam(introCam, chapterCamAt(t, 0), smootherstep(x), true);
    }
    let i = 0;
    for (let k = 0; k < n; k++) if (t >= S[k]) i = k;
    // Check upcoming boundary transition (pre-window)
    if (i < n - 1) {
      const tw = transitionWindow(i + 1);
      if (t >= S[i + 1] - tw.pre) {
        const x = clamp((t - (S[i + 1] - tw.pre)) / Math.max(tw.pre + tw.post, 1e-6), 0, 1);
        return mixCam(chapterCamAt(t, i), chapterCamAt(t, i + 1), smootherstep(x), true);
      }
    }
    // Check just-passed boundary transition (post-window)
    if (i > 0) {
      const tw = transitionWindow(i);
      if (t < S[i] + tw.post) {
        const x = clamp((t - (S[i] - tw.pre)) / Math.max(tw.pre + tw.post, 1e-6), 0, 1);
        return mixCam(chapterCamAt(t, i - 1), chapterCamAt(t, i), smootherstep(x), true);
      }
    }
    return chapterCamAt(t, i);
  }

  function transitionIntensity(i) {
    if (i <= 0 || i >= chapterCams.length) return 0;
    const a = chapterCamAt(S[i], i - 1);
    const b = chapterCamAt(S[i], i);
    const dz = Math.abs(b.zoom - a.zoom);
    const avgZoom = (a.zoom + b.zoom) / 2;
    const distDeg = Math.hypot(b.center[0] - a.center[0], b.center[1] - a.center[1]);
    const viewDeg = (360 * (W / 256)) / Math.pow(2, avgZoom);
    const panRatio = distDeg / Math.max(viewDeg, 1e-4);
    return clamp(Math.max(dz / 1.4, panRatio * 0.9), 0.25, 1.0);
  }

  function blurAt(t) {
    let b = 0;
    // intro dive
    {
      const introSpan = S[0] + Math.min(TRANS_POST, chapterTimes[0].dur * 0.40) + 0.06;
      const x = clamp(t / introSpan);
      if (x > 0 && x < 1) b = Math.max(b, 5.2 * Math.pow(Math.sin(Math.PI * x), 1.55));
    }
    // chapter transitions scaled by actual zoom/pan jump
    for (let i = 1; i < S.length - 1; i++) {
      const tw = transitionWindow(i);
      const a = S[i] - tw.pre, c = S[i] + tw.post;
      if (t > a && t < c) {
        const x = (t - a) / (c - a);
        const peak = 3.2 * transitionIntensity(i);
        b = Math.max(b, peak * Math.pow(Math.sin(Math.PI * x), 1.4));
      }
    }
    // finale pull-back
    {
      const a = FINALE_START, c = FINALE_START + Math.min(1.30, (DURATION - FINALE_START) * 0.75);
      if (t > a && t < c) {
        const x = (t - a) / (c - a);
        b = Math.max(b, 3.2 * Math.pow(Math.sin(Math.PI * x), 1.4));
      }
    }
    return b;
  }
  function applyBlur(t) {
    const b = blurAt(t);
    const el = map.getCanvas();
    if (b > 0.08) {
      el.style.filter = `blur(${b.toFixed(2)}px) brightness(1.05) saturate(1.05)`;
    } else {
      el.style.filter = 'none';
    }
  }

  // ---------------------------------------------------------------- frame state
  function chapterIdxAt(t) {
    if (t < S[0]) return -1;
    if (t >= FINALE_START) return DATA.chapters.length;
    let i = 0;
    for (let k = 0; k < S.length - 1; k++) if (t >= S[k]) i = k;
    return i;
  }

  function computeStates(t) {
    const states = new Array(tripRT.length);
    let km = 0, active = null;
    for (let i = 0; i < tripRT.length; i++) {
      const rt = tripRT[i];
      let p = 0, phase = 0;
      if (t >= rt.endT) { p = 1; phase = 2; km += rt.distKm; }
      else if (t >= rt.startT) {
        const x = (t - rt.startT) / (rt.endT - rt.startT);
        p = 1 - Math.pow(1 - x, 1.55);
        km += rt.distKm * p;
        phase = 1; active = rt;
      }
      states[i] = { p, phase };
    }
    return { states, km, active };
  }

  // ---------------------------------------------------------------- drawing helpers
  function roundRect(c, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    c.beginPath();
    c.moveTo(x + r, y);
    c.arcTo(x + w, y, x + w, y + h, r);
    c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r);
    c.arcTo(x, y, x + w, y, r);
    c.closePath();
  }

  function projectXY(lat, lng) {
    const p = map.project([lng, lat]);
    return [p.x, p.y];
  }

  // returns flat array [x0,y0,x1,y1,...] and endpoint info for a trip at progress p
  function buildScreenPath(rt, p) {
    if (p <= 0) return null;
    const pts = rt.pts, cum = rt.cum;
    const target = rt.total * Math.min(1, p);
    // binary search: largest idx with cum[idx] <= target
    let lo = 0, hi = cum.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (cum[mid] <= target) lo = mid; else hi = mid - 1;
    }
    let idx = lo;
    const xy = [];
    for (let i = 0; i <= idx; i++) {
      const q = map.project([pts[i][1], pts[i][0]]);
      xy.push(q.x, q.y);
    }
    let endX, endY;
    if (idx >= pts.length - 1 || p >= 1) {
      const q = map.project([pts[pts.length - 1][1], pts[pts.length - 1][0]]);
      xy.push(q.x, q.y); endX = q.x; endY = q.y;
    } else {
      const f = (target - cum[idx]) / Math.max(cum[idx + 1] - cum[idx], 1e-6);
      const lat = pts[idx][0] + (pts[idx + 1][0] - pts[idx][0]) * f;
      const lng = pts[idx][1] + (pts[idx + 1][1] - pts[idx][1]) * f;
      const q = map.project([lng, lat]);
      xy.push(q.x, q.y); endX = q.x; endY = q.y;
    }
    return { xy, endX, endY };
  }

  function strokeXY(c, xy) {
    c.beginPath();
    c.moveTo(xy[0], xy[1]);
    for (let i = 2; i < xy.length; i += 2) c.lineTo(xy[i], xy[i + 1]);
    c.stroke();
  }

  function drawTrails(t, st) {
    const n = tripRT.length;
    const paths = new Array(n);
    // glow canvas (half res)
    gctx.setTransform(0.5, 0, 0, 0.5, 0, 0);
    gctx.clearRect(0, 0, W, H);
    gctx.globalCompositeOperation = 'lighter';
    gctx.lineJoin = 'round'; gctx.lineCap = 'round';

    for (let i = 0; i < n; i++) {
      const s = st.states[i];
      if (s.p <= 0) continue;
      const rt = tripRT[i];
      const sp = buildScreenPath(rt, s.p);
      paths[i] = sp;
      // glow widths (in full-res coords, scaled 0.5)
      gctx.strokeStyle = rt.color;
      gctx.globalAlpha = s.phase === 1 ? 1.0 : 0.80;
      gctx.lineWidth = s.phase === 1 ? 24 : 15;
      strokeXY(gctx, sp.xy);
      gctx.strokeStyle = rt.light;
      gctx.globalAlpha = s.phase === 1 ? 0.9 : 0.42;
      gctx.lineWidth = s.phase === 1 ? 9 : 5;
      strokeXY(gctx, sp.xy);
    }

    // composite bloom
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.filter = 'blur(11px)';
    ctx.globalAlpha = 0.95;
    ctx.drawImage(glowCanvas, 0, 0, W, H);
    ctx.filter = 'blur(3px)';
    ctx.globalAlpha = 0.85;
    ctx.drawImage(glowCanvas, 0, 0, W, H);
    ctx.restore();

    // crisp cores
    ctx.save();
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    for (let i = 0; i < n; i++) {
      const s = st.states[i];
      if (s.p <= 0) continue;
      const rt = tripRT[i], xy = paths[i].xy;
      const act = s.phase === 1;
      ctx.strokeStyle = rt.color;
      ctx.globalAlpha = act ? 1 : 0.94;
      ctx.lineWidth = act ? 7.2 : 5.6;
      strokeXY(ctx, xy);
      ctx.strokeStyle = rt.light;
      ctx.globalAlpha = act ? 0.95 : 0.62;
      ctx.lineWidth = act ? 3.6 : 2.5;
      strokeXY(ctx, xy);
      ctx.strokeStyle = '#ffffff';
      ctx.globalAlpha = act ? 0.86 : 0.34;
      ctx.lineWidth = act ? 1.7 : 1.1;
      strokeXY(ctx, xy);
    }
    ctx.restore();

    // pulse rings for recently started trips + head marker for active trip
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < n; i++) {
      const rt = tripRT[i];
      const age = t - rt.startT;
      if (age < 0 || age > 0.34 || t >= FINALE_START) continue;
      const sp = buildScreenPath(rt, 0.0001);
      if (!sp) continue;
      const x = sp.endX, y = sp.endY;
      const u = age / 0.34;
      ctx.globalAlpha = (1 - u) * 0.85;
      ctx.strokeStyle = rt.light;
      ctx.lineWidth = 3.4;
      ctx.beginPath();
      ctx.arc(x, y, 8 + 46 * easeOutCubic(u), 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = (1 - u) * 0.45;
      ctx.strokeStyle = rt.color;
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.arc(x, y, 4 + 26 * easeOutCubic(u), 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();

    if (st.active && t < FINALE_START) {
      const rt = st.active;
      const idx = rt.id - 1;
      const sp = paths[idx];
      if (sp) {
        const x = sp.endX, y = sp.endY;
        const g = ctx.createRadialGradient(x, y, 0, x, y, 38);
        g.addColorStop(0, 'rgba(255,255,255,1)');
        g.addColorStop(0.22, hexA(rt.light, 0.95));
        g.addColorStop(0.5, hexA(rt.color, 0.55));
        g.addColorStop(1, hexA(rt.color, 0));
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(x, y, 38, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath(); ctx.arc(x, y, 5.4, 0, Math.PI * 2); ctx.fill();
      }
    }
    return { paths };
  }

  function overlap(a, b) {
    return !(a.x + a.w < b.x || b.x + b.w < a.x || a.y + a.h < b.y || b.y + b.h < a.y);
  }

  function drawLabels(t, st, cam) {
    if (t < S[0] - 0.05) return; // keep intro dive clean
    const labelAlpha = clamp(1 - blurAt(t) / 1.9, 0, 1);
    if (labelAlpha <= 0.04) return;
    ctx.save();
    ctx.globalAlpha = labelAlpha;
    drawLabelsInner(t, st, cam);
    ctx.restore();
  }

  function drawLabelsInner(t, st, cam) {
    const zoom = cam.zoom;
    const occupied = [];
    const chip = chipGeom(t, st);
    if (chip) occupied.push({ x: chip.cx - chip.w / 2 - 10, y: chip.cy - chip.h / 2 - 10, w: chip.w + 20, h: chip.h + 20 });
    const chapter = chapterIdxAt(t);
    const isFinale = t >= FINALE_START;
    const headSafe = isFinale ? 370 : 340;

    // active trip chip rect (reserve so labels don't sit on it) -> computed later, approximate skip
    const places = (DATA.labels || []).filter((p) => p && p.name).slice().sort((a, b) => a.rank - b.rank);
    const drawOne = (pl) => {
      if (pl.rank === 2 && zoom < 12.15) return;
      if (pl.rank === 3 && zoom < 13.25) return;
      if (pl.rank === 1 && zoom < 9.5) return;
      const p = map.project([pl.lng, pl.lat]);
      if (p.x < 50 || p.x > W - 50 || p.y < headSafe + 28 || p.y > H - 155) return;
      const big = pl.rank === 1;
      ctx.font = `${big ? 700 : 600} ${big ? 27 : 23}px ${FONT}`;
      const tw = ctx.measureText(pl.name).width;
      if (p.x - tw / 2 < 22 || p.x + tw / 2 > W - 22) return;
      if (isFinale && p.y > 1510) return;
      const rect = { x: p.x - tw / 2 - 10, y: p.y - 46, w: tw + 20, h: 60 };
      if (occupied.some((r) => overlap(r, rect))) return;
      occupied.push(rect);
      // dot
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,0.9)'; ctx.shadowBlur = 6;
      ctx.fillStyle = 'rgba(6,10,18,0.85)';
      ctx.beginPath(); ctx.arc(p.x, p.y, 5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.96)';
      ctx.beginPath(); ctx.arc(p.x, p.y, 3, 0, Math.PI * 2); ctx.fill();
      // text (dark halo + shadow so it stays readable over bright trails)
      ctx.font = `${big ? 700 : 600} ${big ? 27 : 23}px ${FONT}`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
      ctx.lineJoin = 'round';
      ctx.shadowColor = 'transparent';
      ctx.strokeStyle = 'rgba(3,6,12,0.80)'; ctx.lineWidth = 6;
      ctx.strokeText(pl.name, p.x, p.y - 17);
      ctx.shadowColor = 'rgba(0,0,0,0.95)'; ctx.shadowBlur = 8; ctx.shadowOffsetY = 2;
      ctx.fillStyle = big ? 'rgba(255,255,255,0.98)' : 'rgba(255,255,255,0.92)';
      ctx.fillText(pl.name, p.x, p.y - 17);
      ctx.restore();
    };
    // rank 1 first
    places.filter((p) => p.rank === 1).forEach(drawOne);

    // POI pills (Rumah / Kantor)
    if (zoom >= 11.0 && !isFinale) {
      for (const key of ['home', 'work']) {
        const poi = DATA.places && DATA.places[key];
        if (!poi || !isFinite(poi.lat) || !isFinite(poi.lng)) continue;
        const p = map.project([poi.lng, poi.lat]);
        if (p.x < 70 || p.x > W - 70 || p.y < headSafe + 60 || p.y > H - 175) continue;
        ctx.font = `600 22px ${FONT}`;
        const tw = ctx.measureText(poi.name).width;
        const w = tw + 58, h = 40;
        let x = p.x - w / 2, y = p.y - h - 20;
        x = clamp(x, 24, W - w - 24);
        y = Math.max(y, headSafe + 12);
        const rect = { x: x - 4, y: y - 4, w: w + 8, h: h + 34 };
        if (occupied.some((r) => overlap(r, rect))) continue;
        occupied.push(rect);
        ctx.save();
        // stem & dot
        ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x, y + h); ctx.stroke();
        ctx.fillStyle = 'rgba(6,10,18,0.85)';
        ctx.beginPath(); ctx.arc(p.x, p.y, 5.5, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#fff';
        ctx.beginPath(); ctx.arc(p.x, p.y, 3, 0, Math.PI * 2); ctx.fill();
        // pill
        ctx.shadowColor = 'rgba(0,0,0,0.55)'; ctx.shadowBlur = 14; ctx.shadowOffsetY = 4;
        roundRect(ctx, x, y, w, h, 20);
        ctx.fillStyle = 'rgba(7,11,20,0.84)'; ctx.fill();
        ctx.shadowColor = 'transparent';
        ctx.strokeStyle = 'rgba(255,255,255,0.30)'; ctx.lineWidth = 1.5; ctx.stroke();
        // icon
        const ix = x + 18, iy = y + 20;
        ctx.strokeStyle = '#ffffff'; ctx.fillStyle = '#ffffff'; ctx.lineWidth = 2.1; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
        if (key === 'home') {
          ctx.beginPath();
          ctx.moveTo(ix - 8, iy - 1); ctx.lineTo(ix, iy - 8); ctx.lineTo(ix + 8, iy - 1);
          ctx.moveTo(ix - 5.5, iy - 1); ctx.lineTo(ix - 5.5, iy + 6.5); ctx.lineTo(ix + 5.5, iy + 6.5); ctx.lineTo(ix + 5.5, iy - 1);
          ctx.stroke();
        } else {
          roundRect(ctx, ix - 8, iy - 4, 16, 11, 2.5); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(ix - 3.5, iy - 4); ctx.lineTo(ix - 3.5, iy - 7); ctx.lineTo(ix + 3.5, iy - 7); ctx.lineTo(ix + 3.5, iy - 4); ctx.stroke();
        }
        ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
        ctx.font = `600 22px ${FONT}`;
        ctx.fillStyle = 'rgba(255,255,255,0.96)';
        ctx.fillText(poi.name, x + 34, y + h / 2 + 1);
        ctx.restore();
      }
    }

    // rank 2 & 3
    places.filter((p) => p.rank >= 2).forEach(drawOne);
  }

  function chipGeom(t, st) {
    if (!st.active || t >= FINALE_START) return null;
    const rt = st.active;
    const full = buildScreenPath(rt, 1);
    if (!full) return null;
    const xy = full.xy;
    const mid = Math.floor((xy.length / 2) / 2) * 2;
    let ax = xy[mid], ay = xy[mid + 1];
    // if path is very short on screen, use midpoint between ends
    if (Math.hypot(xy[xy.length - 2] - xy[0], xy[xy.length - 1] - xy[1]) < 30) {
      ax = (xy[0] + xy[xy.length - 2]) / 2; ay = (xy[1] + xy[xy.length - 1]) / 2;
    }
    const text = `+${fmtDist(rt.distKm)} km`;
    ctx.save();
    ctx.font = `700 30px ${FONT}`;
    const tw = ctx.measureText(text).width;
    ctx.restore();
    const w = tw + 42, h = 56;
    const age = t - rt.startT;
    const pop = 0.78 + 0.22 * backOut(clamp(age / 0.11));
    const ca = clamp(age / 0.035) * clamp(1 - blurAt(t) / 1.9, 0, 1);
    let cx = clamp(ax, w / 2 + 28, W - w / 2 - 28);
    let cy = ay - 66;
    if (cy - h / 2 < 352) cy = ay + 66;
    cy = clamp(cy, 360 + h / 2, H - 190 - h / 2);
    return { rt, cx, cy, w, h, text, pop, ca };
  }

  function drawChip(t, st) {
    const g = chipGeom(t, st);
    if (!g || g.ca <= 0) return;
    const { rt, cx, cy, w, h, text, pop, ca } = g;
    ctx.save();
    ctx.globalAlpha = ca;
    ctx.translate(cx, cy);
    ctx.scale(pop, pop);
    ctx.shadowColor = 'rgba(0,0,0,0.55)'; ctx.shadowBlur = 18; ctx.shadowOffsetY = 6;
    roundRect(ctx, -w / 2, -h / 2, w, h, h / 2);
    ctx.fillStyle = 'rgba(8,12,22,0.88)'; ctx.fill();
    ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
    ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = 2.4; ctx.stroke();
    // colored dot
    ctx.fillStyle = rt.light;
    ctx.beginPath(); ctx.arc(-w / 2 + 23, 0, 5.2, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = `700 30px ${FONT}`;
    ctx.fillText(text, 11, 2);
    ctx.restore();
  }

  function vignetteAndGradients() {
    ctx.save();
    // radial vignette
    const g = ctx.createRadialGradient(W / 2, H * 0.5, H * 0.28, W / 2, H * 0.5, H * 0.72);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(0.7, 'rgba(0,0,0,0.30)');
    g.addColorStop(1, 'rgba(0,0,0,0.66)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    // bottom fade
    const gb = ctx.createLinearGradient(0, H - 260, 0, H);
    gb.addColorStop(0, 'rgba(3,5,10,0)');
    gb.addColorStop(1, 'rgba(3,5,10,0.86)');
    ctx.fillStyle = gb; ctx.fillRect(0, H - 260, W, 260);
    // top fade
    const gt = ctx.createLinearGradient(0, 0, 0, 380);
    gt.addColorStop(0, 'rgba(3,5,10,0.95)');
    gt.addColorStop(0.62, 'rgba(3,5,10,0.72)');
    gt.addColorStop(1, 'rgba(3,5,10,0)');
    ctx.fillStyle = gt; ctx.fillRect(0, 0, W, 380);
    ctx.restore();
  }

  function drawAttribution() {
    ctx.save();
    ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = 'rgba(255,255,255,0.56)';
    ctx.font = `500 17px ${FONT}`;
    ctx.fillText('Citra satelit: Esri World Imagery — Esri, Maxar, Earthstar Geographics, dan komunitas pengguna GIS', W / 2, H - 66);
    ctx.fillStyle = 'rgba(255,255,255,0.46)';
    const meta = DATA.meta || {};
    const tail = ['Label: OpenStreetMap contributors', 'Data: ' + (meta.sourceName || 'Google Timeline'), meta.periodLabel || ''].filter(Boolean).join('  ·  ');
    ctx.fillText(tail, W / 2, H - 40);
    ctx.restore();
  }

  function drawCounter(km, alpha, scale) {
    if (alpha <= 0) return;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(W / 2, 178);
    ctx.scale(scale, scale);
    ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
    ctx.font = `800 ${106}px ${FONT}`;
    try { ctx.letterSpacing = '-2px'; } catch (e) {}
    ctx.shadowColor = 'rgba(0,0,0,0.65)'; ctx.shadowBlur = 28; ctx.shadowOffsetY = 8;
    ctx.fillStyle = '#ffffff';
    const txt = `${fmtNum(km)} km`;
    // shrink if too wide
    let m = ctx.measureText(txt).width;
    if (m > W - 90) ctx.font = `800 ${Math.floor(106 * (W - 90) / m)}px ${FONT}`;
    ctx.fillText(txt, 0, 0);
    ctx.restore();
  }

  function drawSubtitle(text, y, alpha, slide = 0, color = 'rgba(255,255,255,0.95)') {
    if (alpha <= 0) return;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
    ctx.font = `600 35px ${FONT}`;
    ctx.shadowColor = 'rgba(0,0,0,0.7)'; ctx.shadowBlur = 16; ctx.shadowOffsetY = 4;
    ctx.fillStyle = color;
    ctx.fillText(text, W / 2, y + slide);
    ctx.restore();
  }

  function drawAccent(color, alpha, y = 274, w = 94) {
    if (alpha <= 0) return;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.shadowColor = hexA(color === '#ffffff' ? '#ffffff' : color, 0.85);
    ctx.shadowBlur = 18;
    ctx.fillStyle = color;
    roundRect(ctx, W / 2 - w / 2, y, w, 7, 3.5);
    ctx.fill();
    ctx.restore();
  }

  function chapterAccent(ch, t, st, blendInfo) {
    // pick active trip or nearest trip in chapter
    if (st.active) return st.active.color;
    if (ch < 0) return '#ffffff';
    const chDef = DATA.chapters[Math.min(ch, DATA.chapters.length - 1)];
    for (const id of chDef.tripIds) {
      const rt = tripRT[id - 1];
      if (t < rt.endT) return rt.color;
    }
    return tripRT[chDef.tripIds[chDef.tripIds.length - 1] - 1].color;
  }

  function introSub() {
    const meta = DATA.meta || {};
    return meta.introSubtitle || meta.introMonth || meta.periodLabel || '';
  }

  function drawHeader(t, st) {
    const n = DATA.chapters.length;
    if (t >= FINALE_START) {
      // fade out regular header
      const out = 1 - smooth((t - FINALE_START) / 0.30);
      if (out > 0) {
        drawCounter(st.km, out, 1 + 0.06 * (1 - out));
        const lastCh = n - 1;
        drawSubtitle(DATA.chapters[lastCh].subtitle, 242, out);
        drawAccent(chapterAccent(lastCh, t, st), out);
      }
      drawFinaleHeader(t);
      return;
    }
    // regular header: intro + chapters, crossfade at boundaries
    const introIn = smooth((t + 0.09) / 0.26);

    if (t < S[0]) {
      // intro "chapter -1"
      drawCounter(st.km, introIn, 1);
      const xOut = 1 - smooth((t - (S[0] - 0.13)) / 0.13);
      drawSubtitle(introSub(), 242, introIn * xOut, -10 * (1 - xOut));
      drawAccent('#ffffff', introIn * xOut);
    } else {
      const i = chapterIdxAt(t);
      // outgoing subtitle fades before boundary, incoming fades in after boundary (no overlap)
      let oldA, newA;
      if (i === 0) {
        oldA = 1 - smooth((t - (S[0] - 0.13)) / 0.13);
        newA = smooth((t - (S[0] + 0.02)) / 0.16);
        if (oldA > 0) {
          drawSubtitle(introSub(), 242, oldA * introIn, -10 * (1 - oldA));
          drawAccent('#ffffff', oldA * introIn);
        }
      } else {
        oldA = 1 - smooth((t - (S[i] - 0.13)) / 0.13);
        newA = smooth((t - (S[i] + 0.02)) / 0.16);
        if (oldA > 0) {
          drawSubtitle(DATA.chapters[i - 1].subtitle, 242, oldA, -10 * (1 - oldA));
          drawAccent(chapterAccent(i - 1, t, st), oldA);
        }
      }
      drawCounter(st.km, 1, 1);
      if (newA > 0) {
        drawSubtitle(DATA.chapters[i].subtitle, 242, newA, 10 * (1 - newA));
        drawAccent(chapterAccent(i, t, st), newA);
      }
    }
  }

  function drawFinaleHeader(t) {
    const a = smooth((t - (FINALE_START + 0.16)) / 0.55);
    if (a <= 0) return;
    const slide = 20 * (1 - easeOutCubic((t - (FINALE_START + 0.16)) / 0.6));
    ctx.save();
    ctx.globalAlpha = a;
    ctx.textAlign = 'center';
    ctx.translate(0, slide);
    const meta = DATA.meta || {};
    // eyebrow
    ctx.font = `700 27px ${FONT}`;
    try { ctx.letterSpacing = '5px'; } catch (e) {}
    ctx.fillStyle = '#7DF5D2';
    ctx.shadowColor = 'rgba(125,245,210,0.55)'; ctx.shadowBlur = 16;
    ctx.fillText(String(meta.eyebrow || ''), W / 2, 136);
    try { ctx.letterSpacing = '0px'; } catch (e) {}
    // title
    ctx.shadowColor = 'rgba(0,0,0,0.6)'; ctx.shadowBlur = 26; ctx.shadowOffsetY = 6;
    ctx.fillStyle = '#ffffff';
    const title = String(meta.title || 'Jejak Perjalanan');
    let size = 92;
    ctx.font = `800 ${size}px ${FONT}`;
    let m = ctx.measureText(title).width;
    if (m > W - 110) { size = Math.max(48, Math.floor(size * (W - 110) / m)); ctx.font = `800 ${size}px ${FONT}`; }
    try { ctx.letterSpacing = '-1.5px'; } catch (e) {}
    ctx.fillText(title, W / 2, 232);
    try { ctx.letterSpacing = '0px'; } catch (e) {}
    // subtitle
    ctx.shadowColor = 'rgba(0,0,0,0.7)'; ctx.shadowBlur = 14; ctx.shadowOffsetY = 3;
    ctx.font = `600 34px ${FONT}`;
    ctx.fillStyle = 'rgba(255,255,255,0.94)';
    ctx.fillText(String(meta.finaleSubtitle || `${DATA.summary.calendarDays} hari menjelajah`), W / 2, 288);
    ctx.restore();
    drawAccent('#7DF5D2', a, 320, 94);
  }

  function drawFinaleCards(t) {
    const a0 = smooth((t - (FINALE_START + 0.80)) / 0.42);
    if (a0 <= 0) return;
    const gap = 16, margin = 54;
    const cw = (W - 2 * margin - 2 * gap) / 3, chh = 112;
    const y0 = 1572;
    const items = [
      { v: `${DATA.summary.tripCount}`, l: 'perjalanan' },
      { v: `${DATA.summary.activeDays}`, l: 'hari aktif' },
      { v: `${fmtNum(DATA.summary.totalKm)} km`, l: 'total jarak' },
    ];
    items.forEach((it, i) => {
      const a = smooth((t - (FINALE_START + 0.80 + i * 0.14)) / 0.42);
      if (a <= 0) return;
      const e = easeOutCubic(a);
      const x = margin + i * (cw + gap);
      const y = y0 + (1 - e) * 34;
      ctx.save();
      ctx.globalAlpha = a;
      ctx.shadowColor = 'rgba(0,0,0,0.5)'; ctx.shadowBlur = 24; ctx.shadowOffsetY = 10;
      roundRect(ctx, x, y, cw, chh, 26);
      ctx.fillStyle = 'rgba(8,12,22,0.80)'; ctx.fill();
      ctx.shadowColor = 'transparent';
      ctx.strokeStyle = 'rgba(255,255,255,0.20)'; ctx.lineWidth = 1.5; ctx.stroke();
      ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
      ctx.fillStyle = '#ffffff';
      ctx.font = `800 45px ${FONT}`;
      let fs = 45;
      let m = ctx.measureText(it.v).width;
      if (m > cw - 36) { fs = Math.floor(45 * (cw - 36) / m); ctx.font = `800 ${fs}px ${FONT}`; }
      ctx.fillText(it.v, x + cw / 2, y + 58);
      ctx.fillStyle = 'rgba(255,255,255,0.70)';
      ctx.font = `500 21px ${FONT}`;
      ctx.fillText(it.l, x + cw / 2, y + 90);
      ctx.restore();
    });

    // legend
    const la = smooth((t - (FINALE_START + 1.22)) / 0.45);
    if (la > 0) {
      ctx.save();
      ctx.globalAlpha = la;
      ctx.font = `500 21px ${FONT}`;
      const text = '1 warna = 1 perjalanan';
      const tw = ctx.measureText(text).width;
      const lw = 132, gapL = 14;
      const total = lw + gapL + tw;
      const x0 = (W - total) / 2, y = 1730;
      const grad = ctx.createLinearGradient(x0, 0, x0 + lw, 0);
      [['0', '#ff5d8f'], ['0.17', '#ffb95e'], ['0.34', '#ffe066'], ['0.5', '#7df5a8'], ['0.66', '#4de1f4'], ['0.83', '#8a7dff'], ['1', '#ff6ee7']]
        .forEach(([o, c]) => grad.addColorStop(+o, c));
      ctx.strokeStyle = grad; ctx.lineWidth = 7; ctx.lineCap = 'round';
      ctx.shadowColor = 'rgba(255,255,255,0.28)'; ctx.shadowBlur = 12;
      ctx.beginPath(); ctx.moveTo(x0 + 4, y); ctx.lineTo(x0 + lw - 4, y); ctx.stroke();
      ctx.shadowColor = 'transparent';
      ctx.fillStyle = 'rgba(255,255,255,0.78)';
      ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.fillText(text, x0 + lw + gapL, y + 1);
      ctx.restore();
    }
  }

  // ---------------------------------------------------------------- master draw
  function drawOverlay(t, cam, st) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, W, H);
    drawTrails(t, st);
    vignetteAndGradients();
    drawLabels(t, st, cam);
    drawChip(t, st);
    drawHeader(t, st);
    if (t >= FINALE_START) drawFinaleCards(t);
    drawAttribution();
    // subtle film grain-free fade at very start/end not needed
  }

  // ---------------------------------------------------------------- public render API
  // Deterministic frame: wait for the map to settle (tiles loaded) then draw the overlay.
  async function renderAt(t) {
    if (destroyed || !map) return null;
    t = clamp(t, 0, DURATION);
    const cam = camAt(t);
    setCam(cam);
    applyBlur(t);
    await new Promise((resolve) => {
      let done = false;
      const finish = () => { if (done) return; done = true; resolve(); };
      const t0 = performance.now();
      map.once('idle', () => {
        // give MapLibre one paint
        requestAnimationFrame(() => requestAnimationFrame(finish));
      });
      const poll = () => {
        if (done || destroyed) return;
        if (performance.now() - t0 > 2500) { timeouts++; finish(); return; }
        requestAnimationFrame(poll);
      };
      requestAnimationFrame(poll);
    });
    if (destroyed) return null;
    const st = computeStates(t);
    drawOverlay(t, cam, st);
    return { t, zoom: cam.zoom, timeouts };
  }

  // Realtime frame: move the map and draw the overlay immediately (no idle wait).
  function drawFrame(t) {
    t = clamp(t, 0, DURATION);
    const cam = camAt(t);
    setCam(cam);
    applyBlur(t);
    const st = computeStates(t);
    drawOverlay(t, cam, st);
  }

  function stop() {
    playing = false;
    if (rafPlay) cancelAnimationFrame(rafPlay);
    rafPlay = 0;
  }

  // Play from `from` (seconds). cb: { onTime(t), onEnd() }
  function play(from, cb) {
    stop();
    playing = true;
    playFrom = clamp(from == null ? 0 : from, 0, DURATION);
    if (playFrom >= DURATION - 0.02) playFrom = 0;
    playStart = performance.now() - playFrom * 1000;
    const cbTime = cb && cb.onTime, cbEnd = cb && cb.onEnd;
    const step = (now) => {
      if (!playing || destroyed) return;
      let t = (now - playStart) / 1000;
      if (t >= DURATION) {
        t = DURATION;
        drawFrame(t);
        playing = false;
        rafPlay = 0;
        if (cbTime) cbTime(t);
        if (cbEnd) cbEnd();
        return;
      }
      drawFrame(t);
      if (cbTime) cbTime(t);
      rafPlay = requestAnimationFrame(step);
    };
    rafPlay = requestAnimationFrame(step);
  }

  function getInfo() {
    return {
      duration: DURATION,
      fps: FPS,
      S: S.slice(),
      chapters: DATA.chapters.map((c, i) => ({
        id: c.id, area: c.area || '', range: c.range, subtitle: c.subtitle,
        start: chapterTimes[i].start, end: chapterTimes[i].end,
        drawStart: chapterTimes[i].drawStart, drawEnd: chapterTimes[i].drawEnd,
        km: c.km, trips: c.tripIds.length, firstDay: c.firstDay, lastDay: c.lastDay,
      })),
      summary: DATA.summary,
      meta: DATA.meta,
      places: DATA.places,
    };
  }

  function destroy() {
    destroyed = true;
    stop();
    if (ro) { try { ro.disconnect(); } catch (e) {} ro = null; }
    if (map) { try { map.remove(); } catch (e) {} map = null; }
    container.innerHTML = '';
  }

  await boot();

  // Composite map + overlay onto a 1080x1920 2D context for frame export.
  function compositeFrame(destCtx, t) {
    if (!destCtx || !map || !overlay) return;
    const mapCanvas = map.getCanvas();
    const b = blurAt(t);
    destCtx.save();
    destCtx.fillStyle = '#04070d';
    destCtx.fillRect(0, 0, W, H);
    if ('filter' in destCtx) {
      destCtx.filter = b > 0.08 ? `blur(${b.toFixed(2)}px) brightness(1.05) saturate(1.05)` : 'none';
    }
    destCtx.drawImage(mapCanvas, 0, 0, W, H);
    if ('filter' in destCtx) destCtx.filter = 'none';
    destCtx.drawImage(overlay, 0, 0, W, H);
    destCtx.restore();
  }

  function setTitle(newTitle) {
    if (destroyed || !DATA) return;
    if (!DATA.meta) DATA.meta = {};
    DATA.meta = { ...DATA.meta, title: String(newTitle || '').trim() || 'Jejak Perjalanan' };
  }

  return {
    renderAt,
    drawFrame,
    compositeFrame,
    play,
    stop,
    isPlaying: () => playing,
    setData: async (newData) => { if (!destroyed) { stop(); setData(newData); } },
    setDuration,
    setTitle,
    getDuration: () => DURATION,
    getInfo,
    getDebug: () => ({
      S, chapterTimes,
      cams: chapterCams.map((c) => ({ ...c.base })),
      finaleCamBase, introCam,
      summary: DATA.summary,
    }),
    timeouts: () => timeouts,
    destroy,
    get duration() { return DURATION; },
  };
}
