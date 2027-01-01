'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  CircleAlert,
  Download,
  FileJson,
  Info,
  Loader2,
  Pause,
  Pencil,
  Play,
  RotateCcw,
  Trash2,
  TriangleAlert,
  Upload,
  X,
} from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import { createJejak } from '../lib/engine.js';
import { exportFilmToMp4 } from '../lib/exporter.js';
import { idbGet, idbDel } from '../lib/db.js';
import { ensureMaplibre, buildClientDataset, buildRangeInfo, fmtLongDate } from '../lib/timeline.js';
import RangePicker from './RangePicker.jsx';
import { Brand } from './SiteHeader.jsx';

const DEFAULT_DURATION = 28;
const MIN_DURATION = 10;
const MAX_DURATION = 180;
const DEMO_SOURCE_URL = '/data/demo-source.json';

export default function Viewer({ demo }) {
  const [phase, setPhase] = useState('loading');
  const [bootStatus, setBootStatus] = useState('Menyiapkan peta…');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [rangeError, setRangeError] = useState('');
  const [geoWarn, setGeoWarn] = useState(false);
  const [dataset, setDataset] = useState(null);
  const [rangeInfo, setRangeInfo] = useState(null);
  const [range, setRange] = useState({ i0: 0, i1: 0 });
  const [applied, setApplied] = useState(null);
  const [info, setInfo] = useState(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [activeChapter, setActiveChapter] = useState(-2);
  const [duration, setDuration] = useState(DEFAULT_DURATION);
  const [durationDraft, setDurationDraft] = useState(String(DEFAULT_DURATION));
  const [exporting, setExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState({ frame: 0, totalFrames: 0, percent: 0 });
  const [exportError, setExportError] = useState('');
  const [customTitle, setCustomTitle] = useState('');
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState('');
  const [fileName, setFileName] = useState('');
  const [retryTick, setRetryTick] = useState(0);

  const hostRef = useRef(null);
  const engineRef = useRef(null);
  const sourceRef = useRef(null);
  const rangeInfoRef = useRef(null);
  const infoRef = useRef(null);
  const demoRef = useRef(demo);
  const durationRef = useRef(DEFAULT_DURATION);
  const customTitleRef = useRef('');
  const exportAbortRef = useRef(null);
  const tRef = useRef(0);
  const tokenRef = useRef(0);
  const scrubRef = useRef(null);
  const timeLabelRef = useRef(null);
  const seekTimerRef = useRef(null);
  const activeRef = useRef(-2);
  demoRef.current = demo;
  rangeInfoRef.current = rangeInfo;
  infoRef.current = info;
  durationRef.current = duration;
  customTitleRef.current = customTitle;

  const syncTimeUI = useCallback((t, durOverride) => {
    const d = durOverride ?? durationRef.current;
    tRef.current = t;
    if (scrubRef.current) scrubRef.current.value = String(t);
    if (timeLabelRef.current) timeLabelRef.current.textContent = `${t.toFixed(1)} / ${d.toFixed(1)} dtk`;
  }, []);

  const chapterIndexAt = useCallback((t) => {
    const inf = infoRef.current;
    if (!inf) return -1;
    const S = inf.S;
    const n = inf.chapters.length;
    if (t < S[0]) return -1;
    if (t >= S[n]) return n;
    let i = 0;
    for (let k = 0; k < n; k++) if (t >= S[k]) i = k;
    return i;
  }, []);

  const handleTime = useCallback(
    (t) => {
      syncTimeUI(t);
      const ci = chapterIndexAt(t);
      if (ci !== activeRef.current) {
        activeRef.current = ci;
        setActiveChapter(ci);
      }
    },
    [syncTimeUI, chapterIndexAt]
  );

  // ---------------------------------------------------------------- boot: load source, build dataset, create engine
  useEffect(() => {
    let cancelled = false;
    const host = hostRef.current;
    setPhase('loading');
    setError('');
    setGeoWarn(false);
    setRangeError('');
    setBusy(false);
    setDataset(null);
    setInfo(null);
    setRangeInfo(null);
    setApplied(null);
    setIsPlaying(false);
    setBootStatus('Menyiapkan peta…');
    tRef.current = 0;
    activeRef.current = -99;
    setActiveChapter(-2);

    const run = async () => {
      try {
        await ensureMaplibre();
        if (cancelled) return;
        let source, name;
        if (demo) {
          setBootStatus('Memuat contoh Timeline 2026…');
          const r = await fetch(DEMO_SOURCE_URL);
          if (!r.ok) throw new Error('Data contoh tidak ditemukan.');
          source = await r.json();
          name = 'Contoh — Timeline 2026 (Malang Raya)';
        } else {
          const saved = await idbGet('source');
          if (!saved || !saved.source) {
            if (!cancelled) setPhase('empty');
            return;
          }
          source = saved.source;
          name = saved.name || 'Timeline.json';
        }
        if (cancelled) return;
        setFileName(name);
        sourceRef.current = source;
        localStorage.setItem('jj_last_mode', demo ? 'demo' : 'user');

        setBootStatus('Menyusun chapter dari perjalananmu…');
        await new Promise((r) => setTimeout(r, 30));
        const ri = buildRangeInfo(source);
        if (cancelled) return;
        setRangeInfo(ri);
        setRange({ i0: 0, i1: ri.dayList.length - 1 });

        setBootStatus('Mengambil label peta & nama wilayah…');
        const { ds, geoFailed } = await buildClientDataset(source, null, { demo, full: true });
        if (cancelled) return;
        setGeoWarn(geoFailed);

        setBootStatus('Menyiapkan peta…');
        const mount = document.createElement('div');
        mount.className = 'stage-mount';
        if (host) {
          host.innerHTML = '';
          host.appendChild(mount);
        }
        const eng = await createJejak({ container: mount, data: ds, duration: durationRef.current });
        if (cancelled) {
          eng.destroy();
          return;
        }
        engineRef.current = eng;
        infoRef.current = eng.getInfo();
        setInfo(infoRef.current);
        setDataset(ds);
        setApplied({ start: ri.availStart, end: ri.availEnd });
        activeRef.current = -99;
        syncTimeUI(0);
        await eng.renderAt(0);
        if (cancelled) return;
        handleTime(0);
        setPhase('ready');
      } catch (e) {
        if (!cancelled) {
          setError(String((e && e.message) || e));
          setPhase('error');
        }
      }
    };
    run();

    return () => {
      cancelled = true;
      tokenRef.current++;
      clearTimeout(seekTimerRef.current);
      if (exportAbortRef.current) {
        exportAbortRef.current.abort();
        exportAbortRef.current = null;
      }
      if (engineRef.current) {
        try {
          engineRef.current.destroy();
        } catch (e) {
          /* ignore */
        }
        engineRef.current = null;
      }
      if (host) host.innerHTML = '';
    };
  }, [demo, retryTick, handleTime, syncTimeUI]);

  // ---------------------------------------------------------------- range change: rebuild dataset (debounced)
  useEffect(() => {
    if (phase !== 'ready' || !rangeInfo || !applied || !sourceRef.current) return;
    const sel = { start: rangeInfo.dayList[range.i0], end: rangeInfo.dayList[range.i1] };
    if (sel.start === applied.start && sel.end === applied.end) {
      setRangeError('');
      setBusy(false);
      return;
    }
    const token = ++tokenRef.current;
    setBusy(true);
    setRangeError('');
    const timer = setTimeout(async () => {
      try {
        const src = sourceRef.current;
        const isFull = range.i0 === 0 && range.i1 === rangeInfo.dayList.length - 1;
        const { ds, geoFailed } = await buildClientDataset(src, isFull ? null : sel, { demo: demoRef.current, full: isFull });
        if (token !== tokenRef.current || !engineRef.current) return;
        const eng = engineRef.current;
        if (eng.isPlaying()) {
          eng.stop();
          setIsPlaying(false);
        }
        await eng.setData(ds);
        if (token !== tokenRef.current) return;
        if (customTitleRef.current) {
          eng.setTitle(customTitleRef.current);
          ds.meta = { ...ds.meta, title: customTitleRef.current };
        }
        infoRef.current = eng.getInfo();
        setInfo(infoRef.current);
        setDataset(ds);
        setGeoWarn(geoFailed);
        setApplied(sel);
        activeRef.current = -99;
        syncTimeUI(0);
        await eng.renderAt(0);
        if (token !== tokenRef.current) return;
        handleTime(0);
      } catch (e) {
        if (token !== tokenRef.current) return;
        setRangeError(
          e && e.code === 'NO_TRIPS'
            ? 'Tidak ada perjalanan (minimal 300 m) di rentang tanggal ini. Geser rentangnya sedikit atau pilih "Semua".'
            : String((e && e.message) || e)
        );
      } finally {
        if (token === tokenRef.current) setBusy(false);
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [range, phase, rangeInfo, applied, demo, handleTime, syncTimeUI]);

  // ---------------------------------------------------------------- playback controls
  const togglePlay = useCallback(() => {
    const eng = engineRef.current;
    if (!eng || phase !== 'ready') return;
    if (eng.isPlaying()) {
      eng.stop();
      setIsPlaying(false);
      eng.renderAt(tRef.current);
    } else {
      clearTimeout(seekTimerRef.current);
      const d = durationRef.current;
      const from = tRef.current >= d - 0.05 ? 0 : tRef.current;
      if (from === 0) handleTime(0);
      eng.play(from, {
        onTime: handleTime,
        onEnd: () => {
          handleTime(d);
          setIsPlaying(false);
        },
      });
      setIsPlaying(true);
    }
  }, [phase, handleTime]);

  const seekTo = useCallback(
    (v) => {
      const eng = engineRef.current;
      if (!eng || exportAbortRef.current) return;
      v = Math.max(0, Math.min(durationRef.current, v));
      if (eng.isPlaying()) {
        eng.stop();
        setIsPlaying(false);
      }
      handleTime(v);
      eng.drawFrame(v);
      clearTimeout(seekTimerRef.current);
      seekTimerRef.current = setTimeout(() => {
        if (engineRef.current) engineRef.current.renderAt(v);
      }, 150);
    },
    [handleTime]
  );

  const changeDuration = useCallback(
    (next) => {
      const eng = engineRef.current;
      const parsed = Math.round(Number(next));
      if (!Number.isFinite(parsed) || parsed <= 0) {
        setDurationDraft(String(durationRef.current));
        return;
      }
      const clamped = Math.max(MIN_DURATION, Math.min(MAX_DURATION, parsed));
      setDurationDraft(String(clamped));
      if (!eng || phase !== 'ready' || clamped === durationRef.current) return;
      const prevDur = durationRef.current;
      const ratio = prevDur > 0 ? tRef.current / prevDur : 0;
      const wasPlaying = eng.isPlaying();
      if (wasPlaying) {
        eng.stop();
        setIsPlaying(false);
      }
      clearTimeout(seekTimerRef.current);
      eng.setDuration(clamped);
      durationRef.current = clamped;
      setDuration(clamped);
      const inf = eng.getInfo();
      infoRef.current = inf;
      setInfo(inf);
      const nextT = Math.max(0, Math.min(clamped, ratio * clamped));
      activeRef.current = -99;
      syncTimeUI(nextT, clamped);
      const ci = chapterIndexAt(nextT);
      activeRef.current = ci;
      setActiveChapter(ci);
      eng.renderAt(nextT);
    },
    [phase, syncTimeUI, chapterIndexAt]
  );

  const startEditTitle = useCallback(() => {
    const current = (dataset && dataset.meta && dataset.meta.title) || 'Jejak Perjalanan';
    setTitleDraft(current);
    setEditingTitle(true);
  }, [dataset]);

  const commitTitle = useCallback(
    (raw) => {
      const next = String(raw || '').trim();
      setEditingTitle(false);
      const eng = engineRef.current;
      if (!next) {
        // Keep current title if submitted blank
        return;
      }
      setCustomTitle(next);
      customTitleRef.current = next;
      if (eng) {
        eng.setTitle(next);
        const inf = eng.getInfo();
        infoRef.current = inf;
        setInfo(inf);
        if (!eng.isPlaying()) eng.drawFrame(tRef.current);
      }
      setDataset((prev) => (prev ? { ...prev, meta: { ...prev.meta, title: next } } : prev));
    },
    []
  );

  const startExport = useCallback(async () => {
    const eng = engineRef.current;
    if (!eng || phase !== 'ready' || exporting) return;
    if (eng.isPlaying()) {
      eng.stop();
      setIsPlaying(false);
    }
    clearTimeout(seekTimerRef.current);
    const savedT = tRef.current;
    const ctrl = new AbortController();
    exportAbortRef.current = ctrl;
    setExportError('');
    setExportProgress({ frame: 0, totalFrames: Math.round(durationRef.current * 30), percent: 0 });
    setExporting(true);
    try {
      await exportFilmToMp4({
        engine: eng,
        duration: durationRef.current,
        fps: 30,
        title: (infoRef.current && infoRef.current.meta && infoRef.current.meta.title) || 'Jejak Perjalanan',
        signal: ctrl.signal,
        onProgress: (p) => setExportProgress(p),
      });
    } catch (e) {
      if (!(e && e.name === 'AbortError')) {
        setExportError(String((e && e.message) || e));
      }
    } finally {
      exportAbortRef.current = null;
      setExporting(false);
      if (engineRef.current) {
        syncTimeUI(savedT);
        engineRef.current.renderAt(savedT);
      }
    }
  }, [phase, exporting, syncTimeUI]);

  const cancelExport = useCallback(() => {
    if (exportAbortRef.current) {
      exportAbortRef.current.abort();
    }
  }, []);

  // keyboard shortcuts: space = play/pause, arrows = -/+ 1s, Home = restart
  useEffect(() => {
    if (phase !== 'ready' || exporting) return;
    const onKey = (e) => {
      const el = e.target;
      if (el && el.closest && el.closest('input, textarea, select, button, a, [contenteditable]')) return;
      if (e.code === 'Space') {
        e.preventDefault();
        togglePlay();
      } else if (e.code === 'ArrowRight') {
        e.preventDefault();
        seekTo(Math.min(durationRef.current, tRef.current + 1));
      } else if (e.code === 'ArrowLeft') {
        e.preventDefault();
        seekTo(Math.max(0, tRef.current - 1));
      } else if (e.code === 'Home') {
        e.preventDefault();
        seekTo(0);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [phase, exporting, togglePlay, seekTo]);

  const forgetFile = async () => {
    await idbDel('source');
    try {
      localStorage.removeItem('jj_last_mode');
    } catch (e) {
      /* ignore */
    }
    window.location.href = '/';
  };

  const topBar = (
    <div className="border-b border-border">
      <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between gap-3 px-5 sm:px-8">
        <Brand />
        <div className="flex items-center gap-1 sm:gap-2">
          <Button asChild variant="ghost" size="sm" className="h-9 px-2 text-muted-foreground hover:text-foreground sm:px-2.5">
            <Link href="/tutorial">Tutorial</Link>
          </Button>
          {demo ? (
            <Button asChild size="sm" className="h-9 px-2.5 sm:px-3.5">
              <Link href="/#unggah">
                <Upload aria-hidden="true" />
                <span className="sm:hidden">Unggah</span>
                <span className="hidden sm:inline">Unggah file saya</span>
              </Link>
            </Button>
          ) : (
            <Button asChild variant="outline" size="sm" className="h-9 border-border bg-transparent px-3.5">
              <Link href="/viewer?demo=1">Lihat contoh 2026</Link>
            </Button>
          )}
        </div>
      </div>
    </div>
  );

  // ---------------------------------------------------------------- empty state
  if (phase === 'empty') {
    return (
      <main className="min-h-dvh">
        {topBar}
        <div className="mx-auto w-full max-w-6xl px-5 sm:px-8">
          <div className="grid items-center gap-12 py-14 sm:py-20 lg:grid-cols-12 lg:gap-10">
            <div className="lg:col-span-7">
              <div className="font-mono text-[0.7rem] tracking-wide text-muted-foreground uppercase">Belum ada file</div>
              <h1 className="mt-4 font-display text-[2.6rem] leading-[0.98] font-medium tracking-[-0.02em] text-balance sm:text-6xl">
                Belum ada Timeline di perangkat ini.
              </h1>
              <p className="mt-5 max-w-xl text-[1.05rem] leading-relaxed text-muted-foreground">
                Unggah file hasil ekspor Google Maps (JSON atau ZIP). File dibaca dan disimpan di browser kamu, lalu film 28
                detiknya langsung disusun dari perjalananmu.
              </p>
              <div className="mt-8 flex flex-wrap gap-3">
                <Button asChild className="h-11 px-5 text-[0.95rem]">
                  <Link href="/#unggah">
                    <Upload aria-hidden="true" />
                    Unggah file Timeline
                  </Link>
                </Button>
                <Button asChild variant="outline" className="h-11 border-input bg-transparent px-5 text-[0.95rem]">
                  <Link href="/viewer?demo=1">Lihat contoh 2026</Link>
                </Button>
              </div>
              <p className="mt-6 text-sm text-muted-foreground">
                Belum tahu cara ekspor?{' '}
                <Link href="/tutorial" className="text-foreground underline underline-offset-4 hover:text-signal">
                  Ikuti tutorialnya
                </Link>
                .
              </p>
            </div>
            <div className="hidden lg:col-span-5 lg:block">
              <figure className="mx-auto w-full max-w-[300px]">
                <div className="rounded-xl bg-stage p-3">
                  <img
                    src="/media/demo_poster.jpg"
                    alt="Contoh bingkai film Jejak Perjalanan 2026 di Malang Raya"
                    className="aspect-[9/16] w-full rounded-md object-cover"
                    width="1080"
                    height="1920"
                  />
                </div>
                <figcaption className="mt-3 px-1 font-mono text-[0.68rem] leading-relaxed text-muted-foreground">
                  Gbr. 01 · Contoh film, Malang Raya 2026.
                </figcaption>
              </figure>
            </div>
          </div>
        </div>
      </main>
    );
  }

  const summary = dataset && dataset.summary;
  const meta = dataset && dataset.meta;
  const sinfo = rangeInfo && rangeInfo.sourceInfo;
  const periodText = summary ? `${fmtLongDate(summary.firstDay)} – ${fmtLongDate(summary.lastDay)}` : '';
  const stats = summary
    ? [
        { value: Math.round(summary.totalKm).toLocaleString('id-ID'), label: 'km total' },
        { value: summary.tripCount, label: 'perjalanan' },
        { value: summary.activeDays, label: 'hari aktif' },
        { value: summary.chapterCount, label: 'chapter' },
      ]
    : [];

  return (
    <main className="pb-6">
      {topBar}

      <div className="mx-auto w-full max-w-6xl px-5 pt-6 sm:px-8 sm:pt-8">
        <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,360px)_minmax(0,1fr)] lg:gap-10 xl:gap-12">
          {/* ---------------------------------------------------------- stage */}
          <section className="lg:sticky lg:top-6" aria-label="Pemutar film">
            <div className="rounded-xl bg-stage p-3 shadow-[0_1px_0_rgba(23,21,15,0.08)] sm:p-3.5">
              <div className="relative mx-auto w-full max-w-[360px]">
                <div ref={hostRef} className="stage-host" />

                {phase === 'loading' && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 rounded-md bg-[#0b0c0e] px-6 text-center text-stage-foreground">
                    <Loader2 className="size-6 animate-spin text-stage-foreground/70" aria-hidden="true" />
                    <p className="font-display text-xl leading-snug font-medium" role="status">
                      {bootStatus}
                    </p>
                    <p className="font-mono text-[0.68rem] text-stage-foreground/55">Film {duration} detik · 1080×1920</p>
                  </div>
                )}

                {phase === 'error' && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 rounded-md bg-[#0b0c0e] px-6 text-center text-stage-foreground">
                    <CircleAlert className="size-6 text-stage-foreground/70" aria-hidden="true" />
                    <p className="font-display text-xl leading-snug font-medium">Gagal menyiapkan film</p>
                    <p className="max-w-[17rem] text-sm leading-relaxed text-stage-foreground/65">{error}</p>
                    <div className="mt-2 flex flex-wrap justify-center gap-2">
                      <Button
                        type="button"
                        size="sm"
                        className="h-8 bg-stage-foreground px-3 text-stage hover:bg-stage-foreground/85"
                        onClick={() => setRetryTick((x) => x + 1)}
                      >
                        Coba lagi
                      </Button>
                      <Button
                        asChild
                        size="sm"
                        variant="outline"
                        className="h-8 border-stage-foreground/25 bg-transparent px-3 text-stage-foreground hover:bg-stage-foreground/10 hover:text-stage-foreground"
                      >
                        <Link href="/tutorial">Buka tutorial</Link>
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div className="mt-2.5 flex items-center justify-between px-1 font-mono text-[0.66rem] text-muted-foreground">
              <span>1080×1920 · 30 fps</span>
              <span>{duration} detik · 9:16</span>
            </div>

            {phase === 'ready' && (
              <div className="mt-3 rounded-xl border border-border bg-card px-4 pt-3.5 pb-3">
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    size="icon-lg"
                    className="size-10 shrink-0 rounded-full"
                    onClick={togglePlay}
                    disabled={exporting}
                    aria-label={isPlaying ? 'Jeda' : 'Putar'}
                  >
                    {isPlaying ? <Pause className="size-4" fill="currentColor" aria-hidden="true" /> : <Play className="size-4 translate-x-px" fill="currentColor" aria-hidden="true" />}
                  </Button>

                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        className="size-9 shrink-0 rounded-full border-border bg-transparent"
                        onClick={() => seekTo(0)}
                        disabled={exporting}
                        aria-label="Kembali ke awal"
                      >
                        <RotateCcw className="size-4" aria-hidden="true" />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>Kembali ke awal</TooltipContent>
                  </Tooltip>

                  <input
                    ref={scrubRef}
                    className="scrub min-w-0 flex-1"
                    type="range"
                    min="0"
                    max={duration}
                    step="0.01"
                    defaultValue="0"
                    disabled={exporting}
                    onChange={(e) => seekTo(+e.target.value)}
                    aria-label="Geser waktu film"
                  />
                  <span ref={timeLabelRef} className="w-[98px] shrink-0 text-right font-mono text-[0.66rem] tabular-nums whitespace-nowrap text-muted-foreground">
                    0.0 / {duration.toFixed(1)} dtk
                  </span>
                </div>

                <div className="relative mt-2.5 h-7" role="group" aria-label="Lompat ke chapter">
                  {info &&
                    info.chapters.map((c, i) => (
                      <button
                        key={c.id}
                        type="button"
                        title={`${c.id} · ${c.subtitle}`}
                        aria-label={`Chapter ${c.id}: ${c.subtitle}`}
                        aria-current={activeChapter === i ? 'true' : undefined}
                        className={cn(
                          'absolute top-0 h-6 min-w-6 -translate-x-1/2 rounded-md px-1 font-mono text-[0.65rem] transition-colors',
                          activeChapter === i
                            ? 'bg-signal text-signal-foreground'
                            : 'bg-muted text-muted-foreground hover:bg-secondary hover:text-foreground'
                        )}
                        style={{ left: `${(c.start / duration) * 100}%` }}
                        onClick={() => seekTo(Math.min(c.end - 0.05, c.start + 0.5))}
                      >
                        {c.id}
                      </button>
                    ))}
                  <span
                    className="absolute top-1.5 h-3 w-px -translate-x-1/2 bg-foreground/40"
                    style={{ left: `${((info ? info.S[info.chapters.length] : Math.max(0, duration - 3.75)) / duration) * 100}%` }}
                    title="Penutup"
                    aria-hidden="true"
                  />
                </div>

                <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-border pt-2.5">
                  <label htmlFor="duration-input" className="font-mono text-[0.66rem] text-muted-foreground uppercase">
                    Durasi
                  </label>
                  <div className="flex items-center gap-1.5">
                    <input
                      id="duration-input"
                      type="number"
                      inputMode="numeric"
                      min={MIN_DURATION}
                      max={MAX_DURATION}
                      step={1}
                      value={durationDraft}
                      disabled={exporting}
                      onChange={(e) => setDurationDraft(e.target.value)}
                      onBlur={() => changeDuration(durationDraft)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.currentTarget.blur();
                        } else if (e.key === 'Escape') {
                          setDurationDraft(String(durationRef.current));
                          e.currentTarget.blur();
                        }
                      }}
                      className="h-7 w-16 rounded-md border border-input bg-background px-2 text-right font-mono text-[0.72rem] tabular-nums text-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:outline-none"
                      aria-label="Durasi film dalam detik"
                    />
                    <span className="font-mono text-[0.66rem] text-muted-foreground">dtk</span>
                  </div>
                </div>

                <div className="mt-2.5 border-t border-border pt-2.5">
                  {exporting ? (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
                          <Loader2 className="size-3.5 animate-spin text-muted-foreground" aria-hidden="true" />
                          Mengekspor MP4…
                        </span>
                        <span className="font-mono text-[0.66rem] tabular-nums text-muted-foreground">
                          {exportProgress.percent}% ({exportProgress.frame}/{exportProgress.totalFrames})
                        </span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                        <div
                          className="h-full rounded-full bg-signal transition-[width] duration-100"
                          style={{ width: `${exportProgress.percent}%` }}
                        />
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-8 w-full border-border bg-transparent text-xs"
                        onClick={cancelExport}
                      >
                        <X className="size-3.5" aria-hidden="true" />
                        Batal
                      </Button>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <Button
                        type="button"
                        size="sm"
                        className="h-9 w-full"
                        onClick={startExport}
                        disabled={busy}
                      >
                        <Download className="size-4" aria-hidden="true" />
                        Ekspor MP4 ({duration} dtk)
                      </Button>
                      {exportError && (
                        <p className="text-[0.72rem] leading-snug text-destructive" role="alert">
                          {exportError}
                        </p>
                      )}
                    </div>
                  )}
                </div>

                <p className="mt-1.5 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[0.7rem] text-muted-foreground">
                  <kbd>Spasi</kbd> putar/jeda
                  <span aria-hidden="true">·</span>
                  <kbd>←</kbd>
                  <kbd>→</kbd> geser 1 detik
                  <span aria-hidden="true">·</span>
                  <kbd>Home</kbd> mulai ulang
                </p>
              </div>
            )}
          </section>

          {/* ---------------------------------------------------------- panel */}
          <section className="min-w-0" aria-label="Data perjalanan dan rentang waktu">
            {phase === 'ready' && info && dataset && rangeInfo ? (
              <>
                <header className="border-b border-border pb-5">
                  <div className="font-mono text-[0.68rem] tracking-wide text-muted-foreground uppercase">
                    {demo ? `Contoh film · ${duration} detik` : `Film kamu · ${duration} detik`}
                  </div>
                  {editingTitle ? (
                    <input
                      type="text"
                      autoFocus
                      maxLength={48}
                      value={titleDraft}
                      onChange={(e) => setTitleDraft(e.target.value)}
                      onBlur={() => commitTitle(titleDraft)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') e.currentTarget.blur();
                        else if (e.key === 'Escape') setEditingTitle(false);
                      }}
                      aria-label="Edit judul film"
                      className="mt-2 w-full rounded-md border border-input bg-card px-2.5 py-1 font-display text-[2rem] leading-[1.04] font-medium tracking-[-0.02em] text-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:outline-none sm:text-[2.6rem]"
                    />
                  ) : (
                    <div className="mt-2 flex items-start gap-2">
                      <h1
                        onClick={startEditTitle}
                        title="Klik untuk mengedit judul"
                        className="cursor-text font-display text-[2rem] leading-[1.04] font-medium tracking-[-0.02em] text-balance sm:text-[2.6rem]"
                      >
                        {meta.title || 'Jejak Perjalanan'}
                      </h1>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="mt-1 size-8 shrink-0 text-muted-foreground hover:text-foreground"
                            onClick={startEditTitle}
                            aria-label="Edit judul film"
                          >
                            <Pencil className="size-4" aria-hidden="true" />
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent>Edit judul</TooltipContent>
                      </Tooltip>
                    </div>
                  )}
                  <p className="mt-2.5 text-[0.95rem] leading-relaxed text-muted-foreground">
                    {periodText} · {meta.finaleSubtitle || `${summary.calendarDays} hari menjelajah`}
                  </p>
                  <p className="mt-3 flex items-center gap-1.5 font-mono text-[0.7rem] text-muted-foreground">
                    <FileJson className="size-3.5 shrink-0" aria-hidden="true" />
                    <span className="truncate">{fileName}</span>
                  </p>
                </header>

                <dl className="grid grid-cols-4 divide-x divide-border border-b border-border py-5">
                  {stats.map((s) => (
                    <div key={s.label} className="flex flex-col-reverse gap-1 px-3 first:pl-0 last:pr-0 sm:px-5">
                      <dt className="text-[0.68rem] leading-tight text-muted-foreground sm:text-xs">{s.label}</dt>
                      <dd className="font-display text-[1.6rem] leading-none font-medium tracking-tight tabular-nums sm:text-[2.1rem]">
                        {s.value}
                      </dd>
                    </div>
                  ))}
                </dl>

                <div className="mt-5 space-y-3">
                  <RangePicker rangeInfo={rangeInfo} range={range} onChange={setRange} disabled={false} busy={busy} />

                  {rangeError && (
                    <Alert variant="destructive" className="bg-card">
                      <TriangleAlert aria-hidden="true" />
                      <AlertTitle>Rentang ini kosong</AlertTitle>
                      <AlertDescription>{rangeError}</AlertDescription>
                    </Alert>
                  )}

                  {dataset.meta.windowNote && !rangeError && (
                    <Alert className="bg-card">
                      <Info aria-hidden="true" />
                      <AlertDescription>{dataset.meta.windowNote}</AlertDescription>
                    </Alert>
                  )}

                  {geoWarn && (
                    <Alert className="bg-card">
                      <Info aria-hidden="true" />
                      <AlertTitle>Label peta sedang tidak tersedia</AlertTitle>
                      <AlertDescription>
                        Layanan OpenStreetMap tidak merespons. Film tetap bisa diputar; chapter hanya menampilkan tanggal.
                      </AlertDescription>
                    </Alert>
                  )}
                </div>

                <section className="mt-8" aria-label="Daftar chapter">
                  <div className="flex items-end justify-between gap-4">
                    <div>
                      <h2 className="font-display text-[1.45rem] leading-tight font-medium tracking-tight">Chapter perjalanan</h2>
                      <p className="mt-1 text-sm text-muted-foreground">Dibagi otomatis dari rentang tanggal yang aktif.</p>
                    </div>
                    <span className="shrink-0 font-mono text-xs text-muted-foreground">{info.chapters.length} chapter</span>
                  </div>
                  <ol className="mt-4 border-t border-border">
                    {info.chapters.map((c, i) => (
                      <li key={c.id} className="border-b border-border">
                        <button
                          type="button"
                          className={cn(
                            'group flex w-full items-center gap-3.5 rounded-md px-1.5 py-3 text-left transition-colors sm:gap-4',
                            activeChapter === i ? 'bg-card' : 'hover:bg-card/70'
                          )}
                          onClick={() => seekTo(Math.min(c.end - 0.05, c.start + 0.5))}
                        >
                          <span
                            className={cn(
                              'flex size-7 shrink-0 items-center justify-center rounded-md font-mono text-xs transition-colors',
                              activeChapter === i ? 'bg-signal text-signal-foreground' : 'bg-muted text-muted-foreground group-hover:text-foreground'
                            )}
                          >
                            {c.id}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[0.95rem] font-medium">{c.subtitle}</span>
                            <span className="mt-0.5 block text-xs text-muted-foreground">
                              {c.trips} perjalanan · {Math.round(c.km).toLocaleString('id-ID')} km
                            </span>
                          </span>
                          <span className="shrink-0 font-mono text-[0.7rem] text-muted-foreground">{c.start.toFixed(1)}s</span>
                        </button>
                      </li>
                    ))}
                  </ol>
                </section>

                <footer className="mt-6 space-y-3">
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    Data sumber: {meta.sourceName || 'Google Timeline'} ({sinfo ? sinfo.pointCount.toLocaleString('id-ID') : '—'} titik lokasi
                    {meta.windowed ? ', dipangkas ke jendela terbaru' : ''}). File aslimu tetap di perangkat ini.
                  </p>
                  <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
                    <Link href="/tutorial" className="text-foreground underline decoration-border underline-offset-4 hover:decoration-foreground">
                      Cara ekspor &amp; tips
                    </Link>
                    {!demo && (
                      <AlertDialog>
                        <AlertDialogTrigger asChild>
                          <button type="button" className="inline-flex items-center gap-1.5 text-destructive underline decoration-destructive/30 underline-offset-4 hover:decoration-destructive">
                            <Trash2 className="size-3.5" aria-hidden="true" />
                            Hapus file dari perangkat
                          </button>
                        </AlertDialogTrigger>
                        <AlertDialogContent className="bg-card">
                          <AlertDialogHeader>
                            <AlertDialogTitle className="font-display text-2xl font-medium">Hapus file Timeline dari perangkat ini?</AlertDialogTitle>
                            <AlertDialogDescription>
                              Data ringkas perjalanan dan nama file yang tersimpan di browser akan dihapus. File asli di folder unduhanmu
                              tidak ikut terhapus.
                            </AlertDialogDescription>
                          </AlertDialogHeader>
                          <AlertDialogFooter>
                            <AlertDialogCancel className="border-border bg-transparent">Batal</AlertDialogCancel>
                            <AlertDialogAction className="bg-destructive text-white hover:bg-destructive/90" onClick={forgetFile}>
                              Hapus file
                            </AlertDialogAction>
                          </AlertDialogFooter>
                        </AlertDialogContent>
                      </AlertDialog>
                    )}
                  </div>
                </footer>
              </>
            ) : (
              phase !== 'error' && (
                <div className="space-y-4" aria-hidden="true">
                  <Skeleton className="h-3 w-32" />
                  <Skeleton className="h-11 w-4/5" />
                  <Skeleton className="h-4 w-3/5" />
                  <div className="grid grid-cols-4 gap-5 border-y border-border py-5">
                    {[0, 1, 2, 3].map((k) => (
                      <div key={k} className="space-y-2">
                        <Skeleton className="h-8 w-14" />
                        <Skeleton className="h-3 w-16" />
                      </div>
                    ))}
                  </div>
                  <Skeleton className="h-64 w-full rounded-xl" />
                  <div className="space-y-3 pt-3">
                    <Skeleton className="h-7 w-48" />
                    <Skeleton className="h-12 w-full" />
                    <Skeleton className="h-12 w-full" />
                    <Skeleton className="h-12 w-full" />
                  </div>
                </div>
              )
            )}
          </section>
        </div>
      </div>
    </main>
  );
}
