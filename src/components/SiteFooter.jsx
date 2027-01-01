import Link from 'next/link';
import { Brand } from './SiteHeader.jsx';

export default function SiteFooter() {
  return (
    <footer className="mt-24 border-t border-border bg-background sm:mt-32">
      <div className="mx-auto w-full max-w-6xl px-5 py-12 sm:px-8 sm:py-16">
        <div className="grid gap-10 sm:grid-cols-12 sm:gap-8">
          <div className="sm:col-span-6">
            <Brand />
            <p className="mt-4 max-w-sm text-sm leading-relaxed text-muted-foreground">
              Ubah riwayat perjalanan dari Google Timeline menjadi film peta 28 detik. File Timeline dibaca dan disimpan di
              browser kamu, tidak pernah diunggah ke server.
            </p>
          </div>
          <div className="sm:col-span-3">
            <h2 className="font-mono text-[0.7rem] tracking-wide text-muted-foreground uppercase">Jelajahi</h2>
            <ul className="mt-4 space-y-2.5 text-sm">
              <li>
                <Link href="/#unggah" className="text-foreground/85 underline-offset-4 hover:underline">
                  Unggah Timeline
                </Link>
              </li>
              <li>
                <Link href="/viewer?demo=1" className="text-foreground/85 underline-offset-4 hover:underline">
                  Contoh film 2026
                </Link>
              </li>
              <li>
                <Link href="/tutorial" className="text-foreground/85 underline-offset-4 hover:underline">
                  Tutorial ekspor
                </Link>
              </li>
            </ul>
          </div>
          <div className="sm:col-span-3">
            <h2 className="font-mono text-[0.7rem] tracking-wide text-muted-foreground uppercase">Data &amp; peta</h2>
            <ul className="mt-4 space-y-2.5 text-sm">
              <li>
                <a
                  href="https://www.esri.com/en-us/arcgis/products/arcgis-living-atlas/mapping/world-imagery"
                  target="_blank"
                  rel="noreferrer"
                  className="text-foreground/85 underline-offset-4 hover:underline"
                >
                  Citra: Esri World Imagery
                </a>
              </li>
              <li>
                <a
                  href="https://www.openstreetmap.org/copyright"
                  target="_blank"
                  rel="noreferrer"
                  className="text-foreground/85 underline-offset-4 hover:underline"
                >
                  Label: OpenStreetMap
                </a>
              </li>
              <li>
                <a
                  href="https://takeout.google.com/"
                  target="_blank"
                  rel="noreferrer"
                  className="text-foreground/85 underline-offset-4 hover:underline"
                >
                  Google Takeout
                </a>
              </li>
            </ul>
          </div>
        </div>
        <div className="mt-12 flex flex-col gap-1.5 border-t border-border pt-6 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
          <span>© {new Date().getFullYear()} Jejak Perjalanan. Proyek penggemar, tidak berafiliasi dengan Google.</span>
          <span className="font-mono">Esri World Imagery · © OpenStreetMap contributors</span>
        </div>
      </div>
    </footer>
  );
}
