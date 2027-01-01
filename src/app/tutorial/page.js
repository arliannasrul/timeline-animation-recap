import Link from 'next/link';
import { ChevronRight, Info, TriangleAlert, Upload } from 'lucide-react';
import SiteHeader from '../../components/SiteHeader.jsx';
import SiteFooter from '../../components/SiteFooter.jsx';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { cn } from '@/lib/utils';

export const metadata = {
  title: 'Tutorial ekspor Timeline & unggah',
  description:
    'Panduan langkah demi langkah mengekspor data Timeline / Linimasa dari Google Maps di Android, iPhone, atau lewat Google Takeout, lalu mengunggahnya ke Jejak Perjalanan.',
};

const TOC = [
  ['#android', 'Android'],
  ['#iphone', 'iPhone'],
  ['#takeout', 'Google Takeout'],
  ['#format', 'File yang didukung'],
  ['#unggah', 'Unggah ke Jejak Perjalanan'],
  ['#rentang', 'Mengatur rentang waktu'],
  ['#masalah', 'Jika data tidak terbaca'],
];

const FORMAT_ROWS = [
  ['Android (baru)', 'Timeline.json', 'Segmen perjalanan dan aktivitas di dalam semanticSegments (diekspor dari HP)'],
  ['iPhone (baru)', 'location-history.json', 'Sama seperti Android: daftar semanticSegments (diekspor dari Google Maps)'],
  ['Takeout lama', 'Semantic Location History (per tahun)', 'File digabung otomatis jika diunggah sebagai ZIP'],
  ['Takeout lama', 'Records.json', 'Daftar locations mentah; perjalanan disusun ulang dari jarak dan waktu'],
  ['Tidak didukung', 'Encrypted Backups.txt, Settings.json, Timeline Edits.json', 'Tanda akun memakai cadangan terenkripsi di perangkat; tidak berisi riwayat lengkap'],
];

const PROBLEMS = [
  {
    q: 'ZIP Google Takeout hanya berisi Encrypted Backups.txt / Settings.json / Timeline Edits.json',
    a: (
      <>
        Artinya akun Google-mu sudah memakai <strong>Linimasa terenkripsi di perangkat</strong>. Google Takeout tidak menyertakan riwayat
        perjalanan lengkap — <code>Timeline Edits.json</code> hanya berisi sebagian kecil edit/sinyal mentah. Solusinya: ekspor langsung
        dari HP (<strong>Android</strong>: Setelan HP → Lokasi → Layanan lokasi → Linimasa → Ekspor data Linimasa;{' '}
        <strong>iPhone</strong>: Google Maps → Foto profil → Setelan → Konten pribadi → Ekspor data Timeline).
      </>
    ),
  },
  {
    q: 'Muncul "File bukan JSON yang valid"',
    a: (
      <>
        Pastikan kamu memilih file <code>.json</code> (atau <code>.zip</code>), bukan file HTML atau PDF. Di iPhone, pilih &ldquo;Simpan ke
        File&rdquo;, jangan &ldquo;Cetak&rdquo; atau simpan sebagai PDF. Jika file berbentuk ZIP, kamu boleh mengunggah ZIP-nya langsung.
      </>
    ),
  },
  {
    q: 'Muncul "Tidak menemukan data Linimasa di dalam file"',
    a: (
      <>
        File Takeout berisi banyak jenis data. Pastikan kamu mengekspor <strong>Riwayat lokasi</strong> dan memilih format JSON. Jika
        mengunggah ZIP, situs memindai file <code>Semantic Location History</code> / <code>Records.json</code> di dalamnya. Kamu juga bisa
        mengekstrak ZIP dan mengunggah file JSON satu per satu (digabung sebagai satu ZIP).
      </>
    ),
  },
  {
    q: 'Tidak ada perjalanan di rentang tanggal ini',
    a: (
      <>
        Perjalanan dihitung dari perpindahan minimal ±300 meter. Hari-hari saat kamu hanya diam di rumah tidak menjadi perjalanan. Geser
        rentang ke periode saat kamu aktif bepergian, atau pilih &ldquo;Semua&rdquo;.
      </>
    ),
  },
  {
    q: 'Film tidak menampilkan nama wilayah, atau chapter hanya berisi tanggal',
    a: (
      <>
        Label tempat diambil dari OpenStreetMap dan layanan reverse geocoding. Jika layanan sedang sibuk atau kamu offline, film tetap bisa
        diputar tanpa label. Coba muat ulang atau pilih rentang lagi setelah koneksi membaik: hasil yang berhasil akan di-cache.
      </>
    ),
  },
  {
    q: 'File sangat besar (ratusan MB sampai GB)',
    a: (
      <>
        Untuk data bertahun-tahun, ekspor ulang dari Google Maps dengan rentang lebih pendek (mis. satu tahun terakhir). Situs ini otomatis
        memakai hingga 400 hari terakhir dan meringkas hingga 20.000 titik lokasi agar tetap lancar di browser.
      </>
    ),
  },
];

function StepHead({ no, icon, kicker, title }) {
  return (
    <div className="flex items-start gap-4 sm:gap-5">
      <div className="flex size-11 shrink-0 items-center justify-center rounded-lg border border-border bg-card font-display text-2xl leading-none text-foreground italic">
        {icon || no}
      </div>
      <div>
        <div className="font-mono text-[0.68rem] tracking-wide text-muted-foreground uppercase">{kicker}</div>
        <h2 className="mt-1.5 font-display text-[1.65rem] leading-[1.1] font-medium tracking-tight text-balance sm:text-[2rem]">{title}</h2>
      </div>
    </div>
  );
}

function Note({ tone = 'info', title, children }) {
  const Icon = tone === 'warn' ? TriangleAlert : Info;
  return (
    <Alert className={cn('mt-6 bg-card', tone === 'warn' ? 'border-signal/40' : 'border-border')}>
      <Icon className={tone === 'warn' ? 'text-signal' : 'text-accent'} aria-hidden="true" />
      {title && <AlertTitle>{title}</AlertTitle>}
      <AlertDescription className="text-[0.92rem] leading-relaxed text-muted-foreground">{children}</AlertDescription>
    </Alert>
  );
}

function Path({ parts }) {
  return (
    <div className="mt-6 flex flex-wrap items-center gap-x-1.5 gap-y-1 rounded-lg border border-border bg-card px-4 py-3 font-mono text-[0.72rem] leading-relaxed text-foreground/80">
      {parts.map((p, i) => (
        <span key={p} className="inline-flex items-center gap-1.5">
          {i > 0 && <ChevronRight className="size-3.5 text-muted-foreground" aria-hidden="true" />}
          <span>{p}</span>
        </span>
      ))}
    </div>
  );
}

const bodyText = 'space-y-4 text-[0.97rem] leading-[1.75] text-foreground/85 [&_strong]:font-semibold [&_strong]:text-foreground';
const olText = 'list-decimal space-y-2.5 pl-5 marker:font-mono marker:text-xs marker:text-muted-foreground';
const linkCls = 'text-foreground underline decoration-border underline-offset-4 hover:decoration-foreground';

export default function TutorialPage() {
  return (
    <>
      <SiteHeader active="tutorial" />
      <main>
        {/* ------------------------------------------------------------ hero */}
        <section className="border-b border-border">
          <div className="mx-auto w-full max-w-6xl px-5 pt-10 pb-12 sm:px-8 sm:pt-16 sm:pb-16">
            <p className="font-mono text-[0.68rem] tracking-wide text-muted-foreground uppercase">
              <span className="mr-2.5 inline-block h-px w-6 translate-y-[-0.2em] bg-foreground/40 align-middle" aria-hidden="true" />
              Tutorial
            </p>
            <h1 className="mt-5 max-w-3xl font-display text-[2.6rem] leading-[0.98] font-medium tracking-[-0.03em] text-balance sm:text-6xl">
              Dari Google Maps ke film peta.
            </h1>
            <p className="mt-5 max-w-2xl text-[1.05rem] leading-relaxed text-muted-foreground">
              Panduan mengekspor data Linimasa (Timeline) milikmu, memilih file yang benar, lalu mengunggahnya ke Jejak Perjalanan. Semua
              langkah di sisi kami terjadi di browser kamu.
            </p>
            <dl className="mt-10 grid gap-6 border-t border-border pt-6 sm:grid-cols-3">
              {[
                ['Waktu ekspor', '± 2 menit'],
                ['Aplikasi tambahan', 'Tidak perlu'],
                ['Penyimpanan file', 'Tetap di perangkatmu'],
              ].map(([k, v]) => (
                <div key={k} className="flex flex-col-reverse">
                  <dt className="mt-1 font-mono text-[0.64rem] tracking-wide text-muted-foreground uppercase">{k}</dt>
                  <dd className="font-display text-2xl leading-tight font-medium tracking-tight">{v}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        <div className="mx-auto grid w-full max-w-6xl gap-10 px-5 py-12 sm:px-8 sm:py-16 lg:grid-cols-12 lg:gap-12">
          {/* ------------------------------------------------------------ toc */}
          <aside className="lg:sticky lg:top-24 lg:col-span-3 lg:self-start">
            <h2 className="font-mono text-[0.68rem] tracking-wide text-muted-foreground uppercase">Di halaman ini</h2>
            <nav className="mt-3 border-l border-border" aria-label="Daftar isi tutorial">
              {TOC.map(([href, label], i) => (
                <a
                  key={href}
                  href={href}
                  className="-ml-px flex gap-2.5 border-l-2 border-transparent py-1.5 pl-4 text-sm text-muted-foreground transition-colors hover:border-foreground hover:text-foreground"
                >
                  <span className="w-4 pt-px font-mono text-[0.66rem] text-muted-foreground/70">{i + 1}</span>
                  <span>{label}</span>
                </a>
              ))}
            </nav>
            <div className="mt-6 flex flex-col gap-2">
              <Button asChild size="sm" className="h-9">
                <Link href="/#unggah">
                  <Upload aria-hidden="true" />
                  Unggah file
                </Link>
              </Button>
              <Button asChild size="sm" variant="outline" className="h-9 border-border bg-transparent">
                <Link href="/viewer?demo=1">Lihat contoh 2026</Link>
              </Button>
            </div>
          </aside>

          {/* ------------------------------------------------------------ content */}
          <div className="min-w-0 lg:col-span-9">
            <div className="max-w-3xl space-y-12 lg:space-y-14">
              {/* intro */}
              <section aria-label="Kabar penting">
                <StepHead icon={<Info className="size-5 text-accent" strokeWidth={1.9} aria-hidden="true" />} kicker="Kabar penting" title="Sejak 2024, Timeline tersimpan di HP-mu" />
                <div className={cn('mt-5', bodyText)}>
                  <p>
                    Google memindahkan penyimpanan Timeline (dulu &ldquo;Linimasa&rdquo;) ke perangkat. Artinya data terbaru{' '}
                    <strong>diekspor langsung dari Google Maps di HP</strong>, bukan lewat Takeout. Google Takeout kini hanya berisi riwayat
                    lokasi lama sebelum perpindahan tersebut.
                  </p>
                </div>
                <Note title="Bahasa antarmuka">
                  Nama menu di bawah memakai bahasa Indonesia. Jika ponselmu berbahasa Inggris, gunakan padanan di dalam tanda kurung,
                  misalnya <em>Linimasa</em> = <em>Timeline</em>, <em>Konten pribadi</em> = <em>Personal content</em>.
                </Note>
              </section>

              {/* android */}
              <section id="android" aria-labelledby="h-android">
                <StepHead no="1" kicker="Android" title="Ekspor Timeline dari ponsel Android" />
                <div className={cn('mt-5', bodyText)}>
                  <p id="h-android">
                    Pastikan Google Maps sudah diperbarui dan kamu masuk dengan akun Google yang menyimpan Timeline. Langkahnya:
                  </p>
                  <ol className={olText}>
                    <li>
                      Buka <strong>Setelan</strong> (Settings) di ponsel Android — atau lewat aplikasi Google Maps → Foto profil →{' '}
                      <strong>Linimasa Anda</strong> → ikon <code>⋮</code> → <strong>Setelan Lokasi &amp; Privasi</strong>.
                    </li>
                    <li>
                      Dari Setelan HP, buka <strong>Lokasi</strong> (Location) → <strong>Layanan lokasi</strong> (Location services) →{' '}
                      <strong>Linimasa</strong> (Timeline).
                    </li>
                    <li>
                      Ketuk <strong>Ekspor data Linimasa</strong> (Export Timeline data), lalu pilih akun Google yang datanya ingin diekspor.
                    </li>
                    <li>
                      Pilih rentang tanggal ekspor jika diminta (mis. 1 tahun terakhir), lalu konfirmasi <strong>Ekspor</strong> dan tunggu
                      proses selesai.
                    </li>
                    <li>
                      Ketuk <strong>Simpan</strong> (Save) atau <strong>Bagikan</strong> (Share). File biasanya bernama{' '}
                      <code>Timeline.json</code> dan tersimpan di folder <em>Downloads</em>.
                    </li>
                  </ol>
                </div>
                <Path parts={['Setelan HP', 'Lokasi', 'Layanan lokasi', 'Linimasa', 'Ekspor data Linimasa']} />
                <Note>
                  Kamu bisa memindahkan file ke komputer lewat kabel USB, Google Drive, atau langsung membuka situs ini di browser ponsel.
                </Note>
              </section>

              {/* iphone */}
              <section id="iphone" aria-labelledby="h-iphone">
                <StepHead no="2" kicker="iPhone & iPad" title="Ekspor Timeline dari aplikasi Google Maps" />
                <div className={cn('mt-5', bodyText)}>
                  <p id="h-iphone">Aplikasi Google Maps di iOS menyimpan Timeline di ponsel, jadi ekspornya juga dari aplikasi:</p>
                  <ol className={olText}>
                    <li>
                      Buka <strong>Google Maps</strong> di iPhone.
                    </li>
                    <li>
                      Ketuk <strong>foto profil</strong> di pojok kanan atas.
                    </li>
                    <li>
                      Pilih <strong>Setelan</strong> (Settings) → <strong>Konten pribadi</strong> (Personal content).
                    </li>
                    <li>
                      Cari bagian <strong>Setelan lokasi</strong> (Location settings) lalu pilih <strong>Ekspor data Timeline</strong>. Di
                      beberapa versi: <strong>Linimasa</strong> → <strong>Ekspor data Timeline</strong>.
                    </li>
                    <li>
                      Pilih rentang waktu yang diinginkan, lalu ketuk <strong>Ekspor</strong>. Google Maps menyiapkan file dan menampilkan
                      lembar berbagi iOS.
                    </li>
                    <li>
                      Pilih <strong>Simpan ke File</strong> (Save to Files) lalu simpan, mis. di <em>On My iPhone</em>. File biasanya bernama{' '}
                      <code>location-history.json</code>.
                    </li>
                  </ol>
                </div>
                <Path parts={['Google Maps', 'Foto profil', 'Setelan', 'Konten pribadi', 'Setelan lokasi', 'Ekspor data Timeline']} />
                <Note tone="warn" title="iPhone tidak punya menu Setelan sistem">
                  Jika kamu mengikuti panduan lama yang menyuruh membuka Setelan iPhone → Linimasa, menu itu sudah tidak ada. Ekspor selalu
                  lewat Google Maps → Konten pribadi.
                </Note>
              </section>

              {/* takeout */}
              <section id="takeout" aria-labelledby="h-takeout">
                <StepHead no="3" kicker="Data lama" title="Ambil riwayat lama lewat Google Takeout" />
                <div className={cn('mt-5', bodyText)}>
                  <p id="h-takeout">
                    Punya riwayat lokasi sebelum Desember 2024? Data itu ada di arsip Google Takeout. Situs ini bisa membaca file Takeout
                    lama (<code>Records.json</code> atau <code>Semantic Location History</code>).
                  </p>
                  <ol className={olText}>
                    <li>
                      Buka{' '}
                      <a href="https://takeout.google.com/" target="_blank" rel="noreferrer" className={linkCls}>
                        takeout.google.com
                      </a>{' '}
                      di browser komputer dan masuk dengan akun Google-mu.
                    </li>
                    <li>
                      Klik <strong>Batalkan pilihan semua</strong> (Deselect all), lalu gulir dan centang <strong>Riwayat lokasi</strong>{' '}
                      (Location History). Jika tidak muncul, riwayatmu mungkin sudah sepenuhnya ada di perangkat. Cukup pakai langkah
                      Android atau iPhone di atas.
                    </li>
                    <li>
                      Klik <strong>Berikutnya</strong>. Pilih format <strong>JSON</strong> (jangan HTML), tujuan pengiriman (tautan unduhan
                      atau Google Drive), lalu <strong>Buat ekspor</strong>.
                    </li>
                    <li>
                      Setelah notifikasi email siap, unduh arsip <code>.zip</code>-nya ke komputer. Tidak perlu diekstrak: kamu bisa langsung
                      mengunggah ZIP tersebut, atau mengekstrak dan memilih file JSON di dalam folder{' '}
                      <code>Takeout/Location History/</code> (file lama) atau <code>Takeout/Location History/Semantic Location History/</code>{' '}
                      (file per tahun).
                    </li>
                  </ol>
                </div>
                <Note tone="warn" title="Jika ZIP hanya berisi Encrypted Backups.txt">
                  Kalau arsip Takeout hanya berisi <code>Encrypted Backups.txt</code>, <code>Settings.json</code>, dan{' '}
                  <code>Timeline Edits.json</code>, berarti akunmu sudah memakai cadangan Linimasa terenkripsi di perangkat. Google Takeout
                  tidak memiliki riwayat lengkapmu — silakan ekspor langsung dari HP memakai langkah <strong>Android</strong> atau{' '}
                  <strong>iPhone</strong> di atas.
                </Note>
              </section>

              {/* format */}
              <section id="format">
                <StepHead no="4" kicker="Format" title="File apa yang harus dipilih?" />
                <div className={cn('mt-5', bodyText)}>
                  <p>Gunakan tabel ini untuk memastikan file yang kamu unggah adalah file yang tepat.</p>
                </div>
                <div className="mt-5 overflow-x-auto rounded-lg border border-border bg-card">
                  <Table className="min-w-[560px]">
                    <TableHeader>
                      <TableRow className="border-border hover:bg-transparent">
                        <TableHead className="h-10 px-4 font-mono text-[0.66rem] font-normal tracking-wide text-muted-foreground uppercase">
                          Sumber
                        </TableHead>
                        <TableHead className="h-10 px-4 font-mono text-[0.66rem] font-normal tracking-wide text-muted-foreground uppercase">
                          Nama file
                        </TableHead>
                        <TableHead className="h-10 px-4 font-mono text-[0.66rem] font-normal tracking-wide text-muted-foreground uppercase">
                          Isi yang dikenali
                        </TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {FORMAT_ROWS.map(([src, file, desc]) => (
                        <TableRow key={src} className="border-border hover:bg-transparent">
                          <TableCell className="px-4 py-3.5 align-top text-[0.9rem] font-medium whitespace-normal">{src}</TableCell>
                          <TableCell className="px-4 py-3.5 align-top text-[0.9rem] whitespace-normal">
                            <code>{file}</code>
                          </TableCell>
                          <TableCell className="px-4 py-3.5 align-top text-[0.9rem] leading-relaxed whitespace-normal text-muted-foreground">
                            {desc}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </section>

              {/* upload */}
              <section id="unggah">
                <StepHead no="5" kicker="Unggah" title="Unggah ke Jejak Perjalanan" />
                <div className={cn('mt-5', bodyText)}>
                  <ol className={olText}>
                    <li>
                      Buka{' '}
                      <Link href="/#unggah" className={linkCls}>
                        beranda
                      </Link>{' '}
                      dan seret file Timeline (JSON atau ZIP) ke kotak unggah, atau klik <strong>Pilih file</strong>.
                    </li>
                    <li>
                      File dibaca dan diringkas <strong>di browser</strong>. Kamu akan melihat status &ldquo;Menyusun perjalanan…&rdquo; lalu
                      otomatis diarahkan ke <strong>viewer</strong>.
                    </li>
                    <li>
                      Di viewer, film 9:16 langsung siap diputar. Kamu bisa mengatur <strong>durasi</strong> bebas (10–180 detik), mengedit{' '}
                      <strong>judul</strong> langsung dengan klik judul/ikon pensil, lalu mengunduhnya lewat tombol{' '}
                      <strong>Ekspor MP4</strong>.
                    </li>
                    <li>
                      Tekan tombol <strong>putar</strong> (atau <kbd>Spasi</kbd>) untuk menonton dari awal. Geser timeline untuk berpindah
                      detik, atau klik huruf chapter untuk melompat.
                    </li>
                  </ol>
                </div>
                <Note title="Data tersimpan lokal">
                  Hasil ringkasan disimpan di IndexedDB peramban, jadi kamu bisa menutup tab dan kembali ke{' '}
                  <Link href="/viewer" className={linkCls}>
                    /viewer
                  </Link>{' '}
                  tanpa mengunggah ulang. Gunakan tombol &ldquo;Hapus file dari perangkat&rdquo; di viewer jika ingin menghapusnya.
                </Note>
              </section>

              {/* range */}
              <section id="rentang">
                <StepHead no="6" kicker="Rentang waktu" title="Pilih rentang tanggal yang ingin diceritakan" />
                <div className={cn('mt-5', bodyText)}>
                  <p>
                    Di panel viewer terdapat kartu <strong>Rentang waktu</strong>. Grafik batang menunjukkan kilometer tempuh per hari, dan
                    film selalu dibangun ulang dari rentang yang aktif:
                  </p>
                  <ul className="space-y-2.5 pl-0">
                    {[
                      ['Semua', 'memakai seluruh data yang tersedia (hingga ±400 hari terakhir).'],
                      ['Tombol bulan', 'satu klik untuk memilih bulan tertentu, misalnya "Nov 2026".'],
                      ['Dua pegangan geser', 'tarik ke kiri atau kanan untuk mengatur tanggal mulai dan selesai.'],
                      ['Input tanggal', 'isi langsung Dari dan Sampai untuk tanggal yang presisi.'],
                    ].map(([b, t]) => (
                      <li key={b} className="flex gap-3">
                        <span className="mt-[0.7rem] h-px w-3 shrink-0 bg-foreground/50" aria-hidden="true" />
                        <span>
                          <strong>{b}</strong> — {t}
                        </span>
                      </li>
                    ))}
                  </ul>
                  <p>
                    Setelah rentang berubah, chapter, jarak tempuh, teks bulan di intro, dan kalimat penutup ikut menyesuaikan. Contoh: memilih
                    12–30 November 2026 menghasilkan 76 perjalanan, 4 chapter, dan label <strong>NOV 2026</strong>.
                  </p>
                </div>
              </section>

              {/* troubleshooting */}
              <section id="masalah">
                <StepHead
                  icon={<TriangleAlert className="size-5 text-signal" strokeWidth={1.9} aria-hidden="true" />}
                  kicker="Pemecahan masalah"
                  title="Jika data tidak terbaca atau film kosong"
                />
                <Accordion type="single" collapsible defaultValue="p-0" className="mt-5 border-t border-border">
                  {PROBLEMS.map((p, i) => (
                    <AccordionItem key={i} value={`p-${i}`} className="border-border">
                      <AccordionTrigger className="py-4 text-left text-[0.97rem] font-medium hover:text-signal hover:no-underline">
                        {p.q}
                      </AccordionTrigger>
                      <AccordionContent className="text-[0.92rem] leading-relaxed text-muted-foreground [&_strong]:text-foreground">
                        {p.a}
                      </AccordionContent>
                    </AccordionItem>
                  ))}
                </Accordion>
                <Note>
                  Masih bingung? Lihat dulu{' '}
                  <Link href="/viewer?demo=1" className={linkCls}>
                    contoh film 2026
                  </Link>{' '}
                  untuk memahami hasil akhirnya, lalu kembali ke{' '}
                  <Link href="/#unggah" className={linkCls}>
                    kotak unggah
                  </Link>
                  .
                </Note>
              </section>

              {/* end cta */}
              <div className="flex flex-wrap gap-3 border-t border-border pt-8">
                <Button asChild className="h-11 px-5 text-[0.95rem]">
                  <Link href="/#unggah">
                    <Upload aria-hidden="true" />
                    Saya sudah punya filenya
                  </Link>
                </Button>
                <Button asChild variant="outline" className="h-11 border-input bg-transparent px-5 text-[0.95rem]">
                  <Link href="/viewer?demo=1">Lihat contoh 2026</Link>
                </Button>
              </div>
            </div>
          </div>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
