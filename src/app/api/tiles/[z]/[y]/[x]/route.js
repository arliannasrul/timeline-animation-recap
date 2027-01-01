import { NextResponse } from 'next/server';
import fs from 'node:fs';
import path from 'node:path';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Esri World Imagery tile proxy with an on-disk cache (works offline after the first view).
const CACHE_DIR = path.join(process.cwd(), '.cache', 'tiles');
const inflight = new Map();

function validInt(s) {
  return typeof s === 'string' && /^\d{1,6}$/.test(s);
}

export async function GET(_req, ctx) {
  const params = await ctx.params;
  // MapLibre requests `/api/tiles/{z}/{y}/{x}.jpg`; the `.jpg` lands in the [x] segment.
  const z = params.z;
  const y = params.y;
  const x = typeof params.x === 'string' ? params.x.replace(/\.(jpe?g|png|webp)$/i, '') : params.x;
  if (!validInt(z) || !validInt(y) || !validInt(x)) {
    return new NextResponse('bad tile request', { status: 400 });
  }
  const zi = +z;
  if (zi > 19 || +x >= 2 ** zi || +y >= 2 ** zi) {
    return new NextResponse('tile out of range', { status: 400 });
  }
  const file = path.join(CACHE_DIR, z, y, `${x}.jpg`);
  let buf = null;
  try {
    buf = fs.readFileSync(file);
  } catch (e) {
    buf = null;
  }
  if (!buf) {
    let p = inflight.get(file);
    if (!p) {
      p = (async () => {
        const url = `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`;
        try {
          const res = await fetch(url, {
            headers: { 'User-Agent': 'Mozilla/5.0 jejak-perjalanan-web/1.0' },
            cache: 'no-store',
            signal: AbortSignal.timeout(20000),
          });
          if (!res.ok) return null;
          const b = Buffer.from(await res.arrayBuffer());
          try {
            fs.mkdirSync(path.dirname(file), { recursive: true });
            fs.writeFileSync(file, b);
          } catch (e) {
            /* cache write failures are non-fatal */
          }
          return b;
        } catch (e) {
          return null;
        } finally {
          inflight.delete(file);
        }
      })();
      inflight.set(file, p);
    }
    buf = await p;
  }
  if (!buf) return new NextResponse('tile unavailable', { status: 502 });
  return new NextResponse(buf, {
    status: 200,
    headers: {
      'Content-Type': 'image/jpeg',
      'Cache-Control': 'public, max-age=31536000, immutable',
      'Access-Control-Allow-Origin': '*',
    },
  });
}
