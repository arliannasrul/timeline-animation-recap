'use client';

import { useCallback, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { CircleAlert, Loader2, Lock, Upload } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { parseTimelineFile, buildSource } from '../lib/timeline.js';
import { idbSet } from '../lib/db.js';

function fmtSize(bytes) {
  if (!bytes && bytes !== 0) return '';
  if (bytes < 1024 * 1024) return Math.max(1, Math.round(bytes / 1024)) + ' KB';
  return (bytes / (1024 * 1024)).toFixed(bytes > 20 * 1024 * 1024 ? 0 : 1) + ' MB';
}

export default function UploadZone() {
  const router = useRouter();
  const inputRef = useRef(null);
  const [drag, setDrag] = useState(false);
  const [busy, setBusy] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const busyRef = useRef(false);

  const handleFile = useCallback(
    async (file) => {
      if (!file || busyRef.current) return;
      busyRef.current = true;
      setError('');
      setNote(`${file.name} · ${fmtSize(file.size)}`);
      try {
        setBusy('Membaca file…');
        await new Promise((r) => setTimeout(r, 30));
        const raw = await parseTimelineFile(file);
        setBusy('Menyusun perjalanan…');
        await new Promise((r) => setTimeout(r, 30));
        const source = buildSource(raw);
        setBusy('Menyimpan ke perangkat…');
        await idbSet('source', { v: 1, name: file.name, size: file.size, importedAt: Date.now(), source });
        setBusy('Membuka pratinjau…');
        try {
          localStorage.setItem('jj_last_mode', 'user');
        } catch (e) {
          /* ignore */
        }
        router.push('/viewer');
      } catch (e) {
        setBusy('');
        setError(String((e && e.message) || e));
        busyRef.current = false;
      }
    },
    [router]
  );

  const open = () => {
    if (!busy && inputRef.current) inputRef.current.click();
  };

  return (
    <div className="space-y-3">
      <div
        className={cn(
          'relative flex cursor-pointer flex-col items-center justify-center gap-4 rounded-xl border border-dashed px-5 py-9 text-center transition-colors sm:px-8 sm:py-12',
          drag ? 'border-signal bg-signal/[0.05]' : 'border-input bg-card hover:border-foreground/35',
          busy && 'cursor-progress'
        )}
        aria-busy={busy ? 'true' : 'false'}
        onClick={open}
        onDragEnter={(e) => {
          e.preventDefault();
          if (!busy) setDrag(true);
        }}
        onDragOver={(e) => {
          e.preventDefault();
          if (!busy) setDrag(true);
        }}
        onDragLeave={(e) => {
          if (e.currentTarget.contains(e.relatedTarget)) return;
          setDrag(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
          if (f) handleFile(f);
        }}
      >
        <input
          ref={inputRef}
          type="file"
          accept=".json,.zip,application/json,application/zip,application/x-zip-compressed"
          className="sr-only"
          tabIndex={-1}
          onChange={(e) => {
            const f = e.target.files && e.target.files[0];
            e.target.value = '';
            if (f) handleFile(f);
          }}
        />

        {busy ? (
          <div className="flex flex-col items-center gap-2 py-2" aria-live="polite">
            <Loader2 className="size-6 animate-spin text-signal" aria-hidden="true" />
            <p className="font-display text-xl font-medium sm:text-2xl">{busy}</p>
            <p className="font-mono text-xs break-all text-muted-foreground">{note}</p>
          </div>
        ) : (
          <>
            <Upload className="size-6 text-foreground" strokeWidth={1.6} aria-hidden="true" />
            <div>
              <p className="font-display text-2xl leading-tight font-medium sm:text-3xl">Seret file Timeline ke sini</p>
              <p className="mt-1.5 text-sm text-muted-foreground">atau pilih file dari perangkatmu. JSON atau ZIP, hingga 900 MB.</p>
            </div>
            <Button
              type="button"
              className="h-10 px-4"
              onClick={(e) => {
                e.stopPropagation();
                open();
              }}
            >
              Pilih file
            </Button>
            <p className="max-w-lg text-xs leading-relaxed text-muted-foreground">
              <code>Timeline.json</code> (Android) · <code>location-history.json</code> (iPhone) · arsip <code>.zip</code> ·{' '}
              <code>Records.json</code> / <code>Semantic Location History</code> (Takeout)
            </p>
          </>
        )}
      </div>

      {error && (
        <Alert variant="destructive" className="bg-card">
          <CircleAlert aria-hidden="true" />
          <AlertTitle>File belum bisa dibaca</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      <p className="flex items-start gap-2 text-xs leading-relaxed text-muted-foreground">
        <Lock className="mt-0.5 size-3.5 shrink-0 text-accent" strokeWidth={1.9} aria-hidden="true" />
        File dibaca di browser kamu dan disimpan di penyimpanan lokal perangkat ini. Tidak ada file yang diunggah ke server.
      </p>
    </div>
  );
}
