'use client';

import Link from 'next/link';
import { Menu, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { cn } from '@/lib/utils';

const NAV = [
  { href: '/', label: 'Beranda', key: 'home' },
  { href: '/tutorial', label: 'Tutorial', key: 'tutorial' },
  { href: '/viewer?demo=1', label: 'Contoh 2026', key: 'demo' },
];

export function BrandMark({ size = 28, className }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" className={cn('shrink-0', className)}>
      <rect width="32" height="32" rx="7" fill="#17150f" />
      <path d="M7.5 22.5c4.5-1 3-7.5 7.5-8.6 4-1 4.2-4.8 9.2-6" fill="none" stroke="#f4f0e7" strokeWidth="2.3" strokeLinecap="round" />
      <circle cx="7.5" cy="22.5" r="2.6" fill="#c8451c" />
      <circle cx="24.2" cy="7.9" r="2.7" fill="#f4f0e7" />
    </svg>
  );
}

export function Brand({ className, markClass }) {
  return (
    <Link href="/" className={cn('inline-flex items-center gap-2.5 text-foreground', className)} aria-label="Jejak Perjalanan, ke beranda">
      <BrandMark size={28} className={markClass} />
      <span className="font-display text-[1.3rem] leading-none font-medium tracking-tight whitespace-nowrap">
        Jejak <em className="font-normal italic">Perjalanan</em>
      </span>
    </Link>
  );
}

export default function SiteHeader({ active }) {
  return (
    <header className="sticky top-0 z-40 border-b border-border bg-background">
      <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between gap-4 px-5 sm:px-8">
        <Brand />

        <nav className="hidden items-center gap-7 text-sm md:flex" aria-label="Navigasi utama">
          {NAV.map((n) => {
            const on = active === n.key;
            return (
              <Link
                key={n.key}
                href={n.href}
                aria-current={on ? 'page' : undefined}
                className={cn(
                  'pb-0.5 transition-colors',
                  on
                    ? 'border-b border-foreground font-medium text-foreground'
                    : 'border-b border-transparent text-muted-foreground hover:text-foreground'
                )}
              >
                {n.label}
              </Link>
            );
          })}
        </nav>

        <div className="flex items-center gap-2">
          <Button asChild size="sm" className="hidden h-9 px-3.5 sm:inline-flex">
            <Link href="/#unggah">
              <Upload aria-hidden="true" />
              Unggah Timeline
            </Link>
          </Button>

          <Sheet>
            <SheetTrigger asChild>
              <Button variant="outline" size="icon" className="size-9 md:hidden" aria-label="Buka menu navigasi">
                <Menu aria-hidden="true" />
              </Button>
            </SheetTrigger>
            <SheetContent side="right" className="w-[17rem] bg-background p-0">
              <div className="flex h-full flex-col px-6 py-6">
                <SheetTitle className="font-display text-xl font-medium">Menu</SheetTitle>
                <SheetDescription className="sr-only">Navigasi Jejak Perjalanan</SheetDescription>
                <nav className="mt-8 flex flex-col" aria-label="Navigasi utama (seluler)">
                  {NAV.map((n) => (
                    <SheetClose asChild key={n.key}>
                      <Link
                        href={n.href}
                        aria-current={active === n.key ? 'page' : undefined}
                        className={cn(
                          'flex items-center justify-between border-b border-border py-3.5 text-base',
                          active === n.key ? 'text-foreground' : 'text-muted-foreground'
                        )}
                      >
                        {n.label}
                        {active === n.key && <span className="size-1.5 rounded-full bg-signal" aria-hidden="true" />}
                      </Link>
                    </SheetClose>
                  ))}
                </nav>
                <div className="mt-8">
                  <SheetClose asChild>
                    <Button asChild className="h-11 w-full">
                      <Link href="/#unggah">
                        <Upload aria-hidden="true" />
                        Unggah Timeline
                      </Link>
                    </Button>
                  </SheetClose>
                </div>
              </div>
            </SheetContent>
          </Sheet>
        </div>
      </div>
    </header>
  );
}
