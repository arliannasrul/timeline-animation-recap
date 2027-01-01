import '@fontsource-variable/newsreader';
import '@fontsource-variable/newsreader/wght-italic.css';
import '@fontsource-variable/instrument-sans';
import './globals.css';
import { TooltipProvider } from '../components/ui/tooltip.jsx';

export const metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000'),
  title: {
    default: 'Jejak Perjalanan — Timeline jadi film peta',
    template: '%s · Jejak Perjalanan',
  },
  description:
    'Unggah file Timeline dari Google Maps dan lihat perjalananmu menjadi film peta: rute di atas citra satelit, chapter otomatis, durasi kustom, dan pilihan rentang tanggal. Diproses di browser kamu.',
  keywords: ['Google Timeline', 'jejak perjalanan', 'peta perjalanan', 'animasi perjalanan', 'Google Maps Timeline'],
  openGraph: {
    title: 'Jejak Perjalanan — film peta dari Timeline-mu',
    description: 'Unggah Timeline Google Maps, pilih rentang tanggal, atur durasi, dan tonton perjalananmu jadi film peta.',
    type: 'website',
    locale: 'id_ID',
    images: [{ url: '/media/og.jpg', width: 1200, height: 630, alt: 'Jejak Perjalanan' }],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Jejak Perjalanan — film peta dari Timeline-mu',
    description: 'Unggah Timeline Google Maps, pilih rentang tanggal, atur durasi, dan tonton perjalananmu jadi film peta.',
    images: ['/media/og.jpg'],
  },
  icons: {
    icon: [
      {
        url:
          'data:image/svg+xml,' +
          encodeURIComponent(
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="#17150f"/><path d="M8 22c4-1 3-7 7-8s4-5 9-6" fill="none" stroke="#f4f0e7" stroke-width="2.4" stroke-linecap="round"/><circle cx="8" cy="22" r="2.6" fill="#c8451c"/><circle cx="24" cy="8" r="2.8" fill="#f4f0e7"/></svg>'
          ),
        type: 'image/svg+xml',
      },
    ],
  },
};

export const viewport = {
  themeColor: '#f4f0e7',
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({ children }) {
  return (
    <html lang="id" data-scroll-behavior="smooth">
      <body className="min-h-dvh bg-background font-sans text-foreground">
        <TooltipProvider delayDuration={250}>{children}</TooltipProvider>
      </body>
    </html>
  );
}
