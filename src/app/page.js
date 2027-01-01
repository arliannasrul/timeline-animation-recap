import Link from 'next/link';
import {
  ArrowDown,
  ArrowUpRight,
  Check,
  FileJson,
  Lock,
  MapPin,
  Play,
  Route as RouteIcon,
  Smartphone,
} from 'lucide-react';
import SiteHeader from '../components/SiteHeader.jsx';
import SiteFooter from '../components/SiteFooter.jsx';
import UploadZone from '../components/UploadZone.jsx';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { cn } from '@/lib/utils';

const STEPS = [
  {
    n: '01',
    title: 'Ekspor Timeline',
    body: 'Di HP Android atau iPhone, buka Google Maps lalu ekspor data Linimasa. Untuk riwayat sebelum Desember 2024, ambil lewat Google Takeout.',
    linkHref: '/tutorial#android',
    linkLabel: 'Panduan ekspor',
  },
  {
    n: '02',
    title: 'Unggah & pilih rentang',
    body: 'Seret file Timeline.json atau ZIP ke halaman ini. Setelah data terbaca, pilih rentang tanggal yang ingin diceritakan: liburan, satu bulan, atau setahun penuh.',
    linkHref: '/viewer?demo=1',
    linkLabel: 'Lihat contoh',
  },
  {
    n: '03',
    title: 'Tonton & jelajahi',
    body: 'Film 28 detik 9:16 diputar di browser: rute tergambar di atas citra satelit, chapter dan nama wilayah muncul otomatis. Geser waktunya atau lompat antar chapter.',
    linkHref: '/tutorial#unggah',
    linkLabel: 'Cara kerja',
  },
];

const SPECS = [
  {
    icon: RouteIcon,
    title: 'Rute & chapter otomatis',
    body: 'Perjalanan dikelompokkan per wilayah dan periode menjadi chapter A, B, C, dan seterusnya. Kamera mengikuti titik yang sedang digambar supaya gerak rutenya terbaca.',
  },
  {
    icon: MapPin,
    title: 'Label tempat nyata',
    body: 'Nama kota, kecamatan, dan desa diambil dari OpenStreetMap; provinsi dan wilayah penutup lewat reverse geocoding. Atribusi Esri World Imagery dan OSM selalu tampil.',
  },
  {
    icon: Lock,
    title: 'Privasi by design',
    body: 'File Timeline dan titik lokasimu tetap di browser. Server hanya membantu mengambil tile peta dan label wilayah, tanpa menerima data perjalananmu.',
  },
  {
    icon: FileJson,
    title: 'Format ekspor apa pun',
    body: 'Timeline.json (Android), location-history.json (iPhone), arsip ZIP, serta Records.json dan Semantic Location History dari Google Takeout.',
  },
  {
    icon: Smartphone,
    title: 'Siap untuk vertikal',
    body: 'Komposisi 1080×1920 untuk Reels, TikTok, dan Shorts. Putar ulang, geser per detik, atau lompat langsung ke chapter favorit.',
  },
];

// Illustrative daily distance for December 2026 (bars only; the range copy below matches the demo data).
const DEMO_BARS = [
  22, 8, 30, 14, 6, 34, 18, 10, 26, 12, 40, 16, 9, 28, 20, 11, 32, 15, 24, 58, 72, 46, 64, 51, 38, 44, 62, 21, 13, 27, 9,
];
const DEMO_SEL = [19, 24];

const FAQ = [
  {
    q: 'Apakah file Timeline saya diunggah ke server?',
    a: (
      <>
        Tidak. File dibaca, diurai, dan diubah menjadi data perjalanan sepenuhnya di browser kamu, lalu disimpan di penyimpanan lokal
        (IndexedDB). Saat kamu memilih rentang tanggal, perangkatmu hanya mengirim kotak wilayah (koordinat batas) ke server untuk
        mengambil label tempat dari OpenStreetMap, bukan titik lokasimu.
      </>
    ),
  },
  {
    q: 'Dari mana saya mendapatkan file Timeline?',
    a: (
      <>
        Sejak 2024 Google menyimpan Timeline di perangkat. Di Android buka Setelan › Lokasi › Layanan lokasi › Linimasa › Ekspor data
        Linimasa. Di iPhone buka Google Maps › foto profil › Setelan › Konten pribadi › Ekspor data Linimasa. Untuk data lama sebelum
        Desember 2024, gunakan Google Takeout. Langkah lengkapnya ada di{' '}
        <Link href="/tutorial" className="text-foreground underline underline-offset-4">
          halaman tutorial
        </Link>
        .
      </>
    ),
  },
  {
    q: 'Format file apa saja yang didukung?',
    a: (
      <>
        <code>Timeline.json</code> (Android), <code>location-history.json</code> (iPhone), arsip <code>.zip</code> hasil ekspor, serta
        file Takeout seperti <code>Records.json</code> atau <code>Semantic Location History</code>. Beberapa file sekaligus bisa diunggah
        sebagai satu ZIP.
      </>
    ),
  },
  {
    q: 'Bagaimana fitur rentang waktu bekerja?',
    a: (
      <>
        Setelah data dimuat, viewer menampilkan grafik kilometer per hari. Pilih tombol bulan atau tarik dua pegangan tanggal. Film
        langsung dibangun ulang: perjalanan di luar rentang diabaikan, chapter dihitung ulang, dan teks bulan serta jumlah hari di layar
        ikut menyesuaikan.
      </>
    ),
  },
  {
    q: 'Kenapa nama chapter kadang memakai nama wilayah?',
    a: (
      <>
        Setiap chapter mewakili ±6–9% durasi film dan dikelompokkan berdasarkan wilayah yang dikunjungi, misalnya Malang dan Sengkaling.
        Jika layanan label sedang tidak tersedia, chapter tetap tampil dengan tanggal saja.
      </>
    ),
  },
  {
    q: 'Apakah data saya tersimpan setelah menutup browser?',
    a: (
      <>
        Ya. Data ringkas hasil ekspor tersimpan di penyimpanan lokal peramban sampai kamu menghapusnya lewat tombol &ldquo;Hapus file dari
        perangkat&rdquo; di viewer, atau membersihkan data situs.
      </>
    ),
  },
];

function Plate({ children, className }) {
  return (
    <p className={cn('font-mono text-[0.68rem] tracking-wide text-muted-foreground uppercase', className)}>
      <span className="mr-2.5 inline-block h-px w-6 translate-y-[-0.2em] bg-foreground/40 align-middle" aria-hidden="true" />
      {children}
    </p>
  );
}

export default function HomePage() {
  return (
    <>
      <SiteHeader active="home" />
      <main>
        {/* ------------------------------------------------------------ hero */}
        <section className="border-b border-border">
          <div className="mx-auto grid w-full max-w-6xl gap-12 px-5 pt-10 pb-14 sm:px-8 sm:pt-16 sm:pb-20 lg:grid-cols-12 lg:gap-8 lg:pt-20">
            <div className="lg:col-span-7 lg:pr-8">
              <Plate>Peta perjalanan dari Google Timeline</Plate>
              <h1 className="mt-6 font-display text-[2.9rem] leading-[0.95] font-medium tracking-[-0.035em] text-balance sm:text-7xl lg:text-[5.1rem]">
                Timeline-mu jadi <em className="font-normal italic">film peta</em> dalam 28 detik.
              </h1>
              <p className="mt-6 max-w-xl text-[1.05rem] leading-relaxed text-muted-foreground sm:text-lg">
                Unggah file Timeline dari Google Maps, pilih rentang tanggalnya, lalu tonton rute perjalananmu tergambar di atas citra
                satelit. Chapter, jarak tempuh, dan nama wilayah disusun otomatis.
              </p>
              <div className="mt-8 flex flex-wrap gap-3">
                <Button asChild className="h-11 px-5 text-[0.95rem]">
                  <Link href="#unggah">
                    Unggah Timeline
                    <ArrowDown aria-hidden="true" />
                  </Link>
                </Button>
                <Button asChild variant="outline" className="h-11 border-input bg-transparent px-5 text-[0.95rem]">
                  <Link href="/viewer?demo=1">
                    <Play className="size-4" fill="currentColor" aria-hidden="true" />
                    Tonton contoh 2026
                  </Link>
                </Button>
              </div>

              <dl className="mt-10 grid max-w-xl grid-cols-3 gap-px overflow-hidden rounded-lg border border-border bg-border">
                {[
                  ['Privasi', 'Diproses di browser'],
                  ['Format', 'JSON atau ZIP'],
                  ['Hasil', '9:16 · 28 detik'],
                ].map(([k, v]) => (
                  <div key={k} className="bg-background px-3.5 py-3 sm:px-4">
                    <dt className="font-mono text-[0.62rem] tracking-wide text-muted-foreground uppercase">{k}</dt>
                    <dd className="mt-1 text-[0.82rem] leading-snug font-medium sm:text-sm">{v}</dd>
                  </div>
                ))}
              </dl>
            </div>

            <div className="lg:col-span-5">
              <figure className="mx-auto w-full max-w-[340px] lg:mr-0 lg:ml-auto">
                <div className="rounded-xl bg-stage p-3 sm:p-3.5">
                  <video
                    className="aspect-[9/16] w-full rounded-md object-cover"
                    src="/media/demo.mp4"
                    poster="/media/demo_poster.jpg"
                    autoPlay
                    muted
                    loop
                    playsInline
                    preload="metadata"
                    aria-label="Contoh film Jejak Perjalanan 2026 di Malang Raya"
                  />
                </div>
                <figcaption className="mt-3 px-1 font-mono text-[0.66rem] leading-relaxed text-muted-foreground">
                  Gbr. 01 · Contoh film, Malang Raya, Nov–Des 2026.
                </figcaption>
              </figure>
            </div>
          </div>
        </section>

        {/* ------------------------------------------------------------ upload */}
        <section id="unggah" className="border-b border-border">
          <div className="mx-auto grid w-full max-w-6xl gap-8 px-5 py-14 sm:px-8 sm:py-20 lg:grid-cols-12 lg:gap-10">
            <div className="lg:col-span-4">
              <div className="lg:sticky lg:top-24">
                <Plate>01 / Unggah</Plate>
                <h2 className="mt-3 font-display text-3xl leading-[1.05] font-medium tracking-tight sm:text-4xl">
                  Mulai dari file Timeline-mu.
                </h2>
                <p className="mt-4 text-[0.95rem] leading-relaxed text-muted-foreground">
                  File dibaca di browser: perjalanan, titik lokasi, dan hari aktif diekstrak, lalu disimpan lokal supaya bisa dibuka lagi
                  nanti.
                </p>
                <ul className="mt-6 space-y-2.5 text-sm">
                  {['Tanpa akun, tanpa aplikasi tambahan', 'Android, iPhone, atau arsip Takeout', 'Bisa dihapus kapan saja dari viewer'].map(
                    (t) => (
                      <li key={t} className="flex items-start gap-2.5">
                        <Check className="mt-0.5 size-4 shrink-0 text-accent" strokeWidth={2} aria-hidden="true" />
                        <span>{t}</span>
                      </li>
                    )
                  )}
                </ul>
              </div>
            </div>
            <div className="lg:col-span-8">
              <UploadZone />
              <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
                Belum punya file?{' '}
                <Link href="/viewer?demo=1" className="text-foreground underline decoration-border underline-offset-4 hover:decoration-foreground">
                  Lihat contoh film 2026
                </Link>{' '}
                atau{' '}
                <Link href="/tutorial" className="text-foreground underline decoration-border underline-offset-4 hover:decoration-foreground">
                  ikuti tutorial ekspor
                </Link>
                .
              </p>
            </div>
          </div>
        </section>

        {/* ------------------------------------------------------------ steps */}
        <section className="border-b border-border">
          <div className="mx-auto w-full max-w-6xl px-5 py-14 sm:px-8 sm:py-20">
            <div className="max-w-2xl">
              <Plate>02 / Cara kerja</Plate>
              <h2 className="mt-3 font-display text-3xl leading-[1.05] font-medium tracking-tight sm:text-4xl">
                Dari riwayat lokasi ke film peta.
              </h2>
              <p className="mt-4 text-[0.95rem] leading-relaxed text-muted-foreground">
                Tanpa editing manual. Chapter, warna rute, kamera, dan teks wilayah disusun otomatis dari data perjalananmu.
              </p>
            </div>

            <ol className="mt-10 border-t border-border">
              {STEPS.map((s) => (
                <li key={s.n} className="grid gap-2.5 border-b border-border py-7 sm:grid-cols-12 sm:items-baseline sm:gap-6">
                  <span className="font-mono text-xs text-signal sm:col-span-1">{s.n}</span>
                  <h3 className="font-display text-2xl leading-tight font-medium tracking-tight sm:col-span-4 sm:text-[1.75rem]">
                    {s.title}
                  </h3>
                  <p className="text-[0.95rem] leading-relaxed text-muted-foreground sm:col-span-5">{s.body}</p>
                  <Link
                    href={s.linkHref}
                    className="group inline-flex items-center gap-1 text-sm font-medium underline decoration-border underline-offset-4 hover:decoration-foreground sm:col-span-2 sm:justify-self-end"
                  >
                    {s.linkLabel}
                    <ArrowUpRight className="size-3.5 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* ------------------------------------------------------------ features */}
        <section className="border-b border-border">
          <div className="mx-auto w-full max-w-6xl px-5 py-14 sm:px-8 sm:py-20">
            <div className="max-w-2xl">
              <Plate>03 / Isi film</Plate>
              <h2 className="mt-3 font-display text-3xl leading-[1.05] font-medium tracking-tight sm:text-4xl">Bukan sekadar peta statis.</h2>
              <p className="mt-4 text-[0.95rem] leading-relaxed text-muted-foreground">
                Setiap bagian film dihitung dari data: jarak, wilayah, urutan waktu, dan rentang yang kamu pilih.
              </p>
            </div>

            <div className="mt-10 grid gap-10 lg:grid-cols-12 lg:gap-12">
              <div className="lg:col-span-5">
                <div className="rounded-xl border border-border bg-card p-5 sm:p-6">
                  <div className="flex items-center justify-between gap-3">
                    <span className="font-mono text-[0.66rem] tracking-wide text-muted-foreground uppercase">Rentang waktu</span>
                    <span className="font-mono text-[0.66rem] text-muted-foreground">Des 2026</span>
                  </div>
                  <div className="mt-4 flex h-24 items-end gap-[3px]" aria-hidden="true">
                    {DEMO_BARS.map((v, i) => {
                      const on = i >= DEMO_SEL[0] && i <= DEMO_SEL[1];
                      return (
                        <span
                          key={i}
                          className={cn('min-w-0 flex-1 rounded-[1px]', on ? 'bg-signal' : 'bg-foreground/15')}
                          style={{ height: 10 + v * 0.9 + '%' }}
                        />
                      );
                    })}
                  </div>
                  <div className="mt-2 flex justify-between font-mono text-[0.64rem] text-muted-foreground">
                    <span>1 Des</span>
                    <span>31 Des</span>
                  </div>
                  <Separator className="my-5" />
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="font-display text-2xl font-medium tracking-tight">20–25 Des 2026</span>
                    <span className="font-mono text-[0.68rem] text-muted-foreground">6 hari</span>
                  </div>
                  <p className="mt-1.5 text-sm text-muted-foreground">27 perjalanan · 397 km · 1 chapter</p>
                </div>
                <h3 className="mt-6 font-display text-2xl font-medium tracking-tight">Pilih rentang waktu</h3>
                <p className="mt-2 text-[0.95rem] leading-relaxed text-muted-foreground">
                  Geser dua pegangan tanggal atau pilih bulan. Chapter, jarak tempuh, judul bulan, dan nama wilayah dibangun ulang untuk
                  rentang yang kamu pilih.
                </p>
              </div>

              <dl className="border-t border-border lg:col-span-7">
                {SPECS.map((s) => {
                  const Icon = s.icon;
                  return (
                    <div key={s.title} className="grid gap-1.5 border-b border-border py-5 sm:grid-cols-[minmax(0,13.5rem)_minmax(0,1fr)] sm:gap-6">
                      <dt className="flex items-center gap-2.5 font-medium">
                        <Icon className="size-4 shrink-0 text-accent" strokeWidth={1.75} aria-hidden="true" />
                        {s.title}
                      </dt>
                      <dd className="text-[0.95rem] leading-relaxed text-muted-foreground">{s.body}</dd>
                    </div>
                  );
                })}
              </dl>
            </div>
          </div>
        </section>

        {/* ------------------------------------------------------------ sample band */}
        <section className="border-b border-border">
          <div className="mx-auto w-full max-w-6xl px-5 py-14 sm:px-8 sm:py-20">
            <div className="overflow-hidden rounded-xl bg-stage text-stage-foreground">
              <div className="grid gap-10 p-6 sm:p-10 lg:grid-cols-12 lg:items-center lg:gap-12 lg:p-12">
                <div className="lg:col-span-7">
                  <p className="font-mono text-[0.68rem] tracking-wide text-stage-foreground/55 uppercase">04 / Contoh nyata</p>
                  <h2 className="mt-3 font-display text-3xl leading-[1.05] font-medium tracking-tight text-balance sm:text-[2.6rem]">
                    51 hari, 207 perjalanan, 2.376 km. Jadi 28 detik.
                  </h2>
                  <p className="mt-4 max-w-xl text-[0.95rem] leading-relaxed text-stage-foreground/70">
                    Film contoh ini dibangun dari data Timeline sepanjang November–Desember 2026 di Malang Raya. Semua yang kamu lihat bisa
                    kamu buat dari datamu sendiri.
                  </p>
                  <dl className="mt-8 grid max-w-lg grid-cols-2 gap-x-8 gap-y-5 border-t border-stage-foreground/15 pt-6 sm:grid-cols-4">
                    {[
                      ['207', 'perjalanan'],
                      ['2.376', 'km total'],
                      ['43', 'hari aktif'],
                      ['11', 'chapter'],
                    ].map(([v, l]) => (
                      <div key={l} className="flex flex-col-reverse">
                        <dt className="mt-1 text-xs text-stage-foreground/60">{l}</dt>
                        <dd className="font-display text-3xl leading-none font-medium tracking-tight">{v}</dd>
                      </div>
                    ))}
                  </dl>
                  <div className="mt-8 flex flex-wrap gap-3">
                    <Button asChild className="h-10 bg-stage-foreground px-4 text-stage hover:bg-stage-foreground/85">
                      <Link href="/viewer?demo=1">Buka contoh di viewer</Link>
                    </Button>
                    <Button
                      asChild
                      variant="outline"
                      className="h-10 border-stage-foreground/25 bg-transparent px-4 text-stage-foreground hover:bg-stage-foreground/10 hover:text-stage-foreground"
                    >
                      <Link href="/tutorial">Pelajari cara ekspor</Link>
                    </Button>
                  </div>
                </div>
                <div className="lg:col-span-5">
                  <div className="mx-auto w-full max-w-[220px] lg:mr-0 lg:ml-auto">
                    <video
                      className="aspect-[9/16] w-full rounded-md object-cover ring-1 ring-stage-foreground/10"
                      src="/media/demo.mp4"
                      poster="/media/demo_poster.jpg"
                      muted
                      loop
                      playsInline
                      autoPlay
                      preload="metadata"
                      aria-label="Cuplikan film contoh 2026"
                    />
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* ------------------------------------------------------------ faq */}
        <section className="border-b border-border">
          <div className="mx-auto grid w-full max-w-6xl gap-8 px-5 py-14 sm:px-8 sm:py-20 lg:grid-cols-12 lg:gap-10">
            <div className="lg:col-span-4">
              <Plate>05 / Tanya jawab</Plate>
              <h2 className="mt-3 font-display text-3xl leading-[1.05] font-medium tracking-tight sm:text-4xl">Pertanyaan yang sering muncul.</h2>
              <p className="mt-4 text-[0.95rem] leading-relaxed text-muted-foreground">
                Jawaban singkat soal privasi, format file, dan cara kerja rentang waktu.
              </p>
            </div>
            <div className="lg:col-span-8">
              <Accordion type="single" collapsible defaultValue="faq-0" className="border-t border-border">
                {FAQ.map((f, i) => (
                  <AccordionItem key={i} value={`faq-${i}`} className="border-border">
                    <AccordionTrigger className="py-4 text-left text-[0.98rem] font-medium hover:text-signal hover:no-underline">
                      {f.q}
                    </AccordionTrigger>
                    <AccordionContent className="max-w-2xl pb-5 text-[0.92rem] leading-relaxed text-muted-foreground">{f.a}</AccordionContent>
                  </AccordionItem>
                ))}
              </Accordion>
            </div>
          </div>
        </section>

        {/* ------------------------------------------------------------ cta */}
        <section>
          <div className="mx-auto w-full max-w-6xl px-5 py-16 sm:px-8 sm:py-24">
            <div className="flex flex-col items-start justify-between gap-8 border-y border-border py-10 sm:py-14 lg:flex-row lg:items-end">
              <div className="max-w-2xl">
                <Plate>06 / Mulai</Plate>
                <h2 className="mt-3 font-display text-3xl leading-[1.02] font-medium tracking-tight sm:text-5xl">Cukup satu file Timeline.</h2>
                <p className="mt-4 text-base leading-relaxed text-muted-foreground">
                  Sisanya disusun otomatis: chapter, rute, kamera, dan kalimat penutup.
                </p>
              </div>
              <div className="flex flex-wrap gap-3">
                <Button asChild className="h-11 px-5 text-[0.95rem]">
                  <Link href="#unggah">Unggah Timeline</Link>
                </Button>
                <Button asChild variant="outline" className="h-11 border-input bg-transparent px-5 text-[0.95rem]">
                  <Link href="/tutorial">Baca tutorial ekspor</Link>
                </Button>
              </div>
            </div>
          </div>
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
