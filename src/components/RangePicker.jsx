'use client';

import { useId, useMemo } from 'react';
import { ArrowRight } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Separator } from '@/components/ui/separator';
import { cn } from '@/lib/utils';
import { fmtLongDate, fmtRange } from '../lib/processor.js';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
function shortDay(day) {
  const y = day.slice(0, 4), m = +day.slice(5, 7), d = +day.slice(8, 10);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}
function selectedLabel(a, b) {
  if (a === b) return shortDay(a);
  const ya = a.slice(0, 4), yb = b.slice(0, 4);
  if (ya === yb) return `${fmtRange(a, b)} ${ya}`;
  return `${shortDay(a)} – ${shortDay(b)}`;
}

export default function RangePicker({ rangeInfo, range, onChange, disabled, busy }) {
  const uid = useId();
  const { dayList, kmByDay, months, truncated, sourceInfo } = rangeInfo;
  const n = dayList.length;
  const maxKm = useMemo(() => kmByDay.reduce((m, v) => (v > m ? v : m), 0) || 1, [kmByDay]);
  const i0 = range.i0, i1 = range.i1;

  const setRange = (a, b) => {
    a = Math.max(0, Math.min(n - 1, a));
    b = Math.max(0, Math.min(n - 1, b));
    if (a > b) { const t = a; a = b; b = t; }
    if (a === i0 && b === i1) return;
    onChange({ i0: a, i1: b });
  };

  const chips = [];
  chips.push({ key: 'all', label: 'Semua', active: i0 === 0 && i1 === n - 1, apply: () => setRange(0, n - 1) });
  if (months.length <= 6) {
    for (const m of months) {
      chips.push({ key: m.key, label: m.label, active: i0 === m.i0 && i1 === m.i1, apply: () => setRange(m.i0, m.i1) });
    }
  }
  if (n > 60) {
    const a30 = Math.max(0, n - 30);
    chips.push({ key: '30', label: '30 hari terakhir', active: i0 === a30 && i1 === n - 1, apply: () => setRange(a30, n - 1) });
  }
  if (n > 120) {
    const a90 = Math.max(0, n - 90);
    chips.push({ key: '90', label: '90 hari terakhir', active: i0 === a90 && i1 === n - 1, apply: () => setRange(a90, n - 1) });
  }

  const selDays = i1 - i0 + 1;
  let selKm = 0;
  for (let i = i0; i <= i1; i++) selKm += kmByDay[i];
  const left = n <= 1 ? 0 : (i0 / (n - 1)) * 100;
  const right = n <= 1 ? 100 : (i1 / (n - 1)) * 100;
  const gap = n > 220 ? 1 : n > 90 ? 2 : 3;

  const onDateStart = (e) => {
    const v = e.target.value;
    if (!v) return;
    let i = dayList.indexOf(v);
    if (i < 0) i = v <= dayList[0] ? 0 : n - 1;
    setRange(i, Math.max(i, i1));
  };
  const onDateEnd = (e) => {
    const v = e.target.value;
    if (!v) return;
    let i = dayList.indexOf(v);
    if (i < 0) i = v >= dayList[n - 1] ? n - 1 : 0;
    setRange(Math.min(i, i0), i);
  };

  return (
    <Card className="gap-0 overflow-hidden border-border bg-card py-0 shadow-none">
      <div className="flex items-start justify-between gap-4 px-5 pt-5 pb-4 sm:px-6">
        <div className="min-w-0">
          <div className="font-mono text-[0.68rem] tracking-wide text-muted-foreground uppercase">Rentang waktu</div>
          <div className="mt-1.5 font-display text-2xl leading-[1.1] font-medium tracking-tight sm:text-[1.75rem]">
            {selectedLabel(dayList[i0], dayList[i1])}
          </div>
          <div className="mt-1.5 text-sm text-muted-foreground">
            {selDays} hari dipilih · {Math.round(selKm).toLocaleString('id-ID')} km perjalanan
          </div>
        </div>
        <Badge variant="outline" className="mt-0.5 shrink-0 gap-1.5 rounded-md border-border bg-background px-2 py-1 font-mono text-[0.68rem] font-normal text-muted-foreground">
          <span className={cn('size-1.5 rounded-full', busy ? 'animate-pulse bg-signal' : 'bg-accent')} aria-hidden="true" />
          {busy ? 'Memperbarui…' : 'Siap'}
        </Badge>
      </div>

      <Separator />

      <div className="space-y-4 px-5 py-4 sm:px-6 sm:py-5">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Pilihan cepat rentang waktu">
          {chips.map((c) => (
            <Button
              key={c.key}
              type="button"
              size="sm"
              variant={c.active ? 'default' : 'outline'}
              className={cn('h-7 px-2.5 text-xs', !c.active && 'border-border bg-transparent hover:bg-muted')}
              onClick={c.apply}
              disabled={disabled}
              aria-pressed={c.active}
            >
              {c.label}
            </Button>
          ))}
        </div>

        <div>
          <div className="flex h-16 items-end" style={{ gap: gap + 'px' }} aria-hidden="true">
            {dayList.map((d, i) => {
              const on = i >= i0 && i <= i1;
              const v = kmByDay[i];
              return (
                <span
                  key={d}
                  className={cn('min-w-0 flex-1 rounded-[1px] transition-colors', on ? 'bg-signal' : v > 0 ? 'bg-foreground/20' : 'bg-foreground/10')}
                  style={{ height: (v > 0 ? 10 + (v / maxKm) * 90 : 5) + '%' }}
                  title={`${fmtLongDate(d)} · ${v > 0 ? v.toFixed(1) + ' km' : 'tanpa perjalanan'}`}
                />
              );
            })}
          </div>
          <div className="mt-2 flex items-baseline justify-between font-mono text-[0.68rem] text-muted-foreground">
            <span>{shortDay(dayList[0])}</span>
            <span className="hidden sm:inline">km per hari</span>
            <span>{shortDay(dayList[n - 1])}</span>
          </div>
        </div>

        <div>
          <div className="range-dual">
            <div className="pointer-events-none absolute top-1/2 right-0 left-0 h-1 -translate-y-1/2 rounded-full bg-muted">
              <div className="absolute top-0 h-full rounded-full bg-foreground" style={{ left: left + '%', width: Math.max(0, right - left) + '%' }} />
            </div>
            <input
              type="range" min="0" max={n - 1} step="1" value={i0}
              onChange={(e) => setRange(+e.target.value, i1)}
              aria-label="Tanggal mulai" disabled={disabled}
              style={{ zIndex: i0 > (n - 1) / 2 ? 4 : 3 }}
            />
            <input
              type="range" min="0" max={n - 1} step="1" value={i1}
              onChange={(e) => setRange(i0, +e.target.value)}
              aria-label="Tanggal selesai" disabled={disabled}
              style={{ zIndex: 5 }}
            />
          </div>
        </div>

        <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-2">
          <div className="space-y-1.5">
            <Label htmlFor={`${uid}-start`} className="font-mono text-[0.68rem] font-normal tracking-wide text-muted-foreground uppercase">
              Dari
            </Label>
            <Input
              id={`${uid}-start`}
              type="date"
              value={dayList[i0]}
              min={dayList[0]}
              max={dayList[n - 1]}
              onChange={onDateStart}
              disabled={disabled}
              className="h-9 border-input bg-background px-2.5 font-mono text-xs"
            />
          </div>
          <ArrowRight className="mb-2.5 size-4 text-muted-foreground" aria-hidden="true" />
          <div className="space-y-1.5">
            <Label htmlFor={`${uid}-end`} className="font-mono text-[0.68rem] font-normal tracking-wide text-muted-foreground uppercase">
              Sampai
            </Label>
            <Input
              id={`${uid}-end`}
              type="date"
              value={dayList[i1]}
              min={dayList[0]}
              max={dayList[n - 1]}
              onChange={onDateEnd}
              disabled={disabled}
              className="h-9 border-input bg-background px-2.5 font-mono text-xs"
            />
          </div>
        </div>
      </div>

      {truncated && (
        <>
          <Separator />
          <p className="px-5 py-3 text-xs leading-relaxed text-muted-foreground sm:px-6">
            Data lebih dari ±13 bulan dipangkas otomatis agar film tetap cepat dan jelas. Tersedia {fmtLongDate(sourceInfo.firstDay)} –{' '}
            {fmtLongDate(sourceInfo.lastDay)}; rentang yang bisa dipilih mulai {fmtLongDate(dayList[0])}.
          </p>
        </>
      )}
    </Card>
  );
}
