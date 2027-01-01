// Client-side deterministic MP4 exporter using WebCodecs VideoEncoder + Mp4Muxer.
import { ensureMp4Muxer } from './timeline.js';

const W = 1080;
const H = 1920;
const CODEC_CANDIDATES = ['avc1.640028', 'avc1.4d0028', 'avc1.420028'];

function slugify(text) {
  return String(text || 'jejak-perjalanan')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'jejak-perjalanan';
}

async function pickEncoderConfig(fps) {
  for (const codec of CODEC_CANDIDATES) {
    for (const hardwareAcceleration of ['prefer-hardware', 'no-preference']) {
      const config = {
        codec,
        width: W,
        height: H,
        bitrate: 8_000_000,
        framerate: fps,
        hardwareAcceleration,
      };
      try {
        const support = await window.VideoEncoder.isConfigSupported(config);
        if (support && support.supported) return support.config || config;
      } catch (e) {
        // try next codec candidate
      }
    }
  }
  return null;
}

function triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export async function exportFilmToMp4({
  engine,
  duration,
  fps = 30,
  title,
  onProgress,
  signal,
}) {
  if (typeof window === 'undefined' || typeof window.VideoEncoder !== 'function' || typeof window.VideoFrame !== 'function') {
    throw new Error('Browser ini belum mendukung ekspor MP4 (WebCodecs). Gunakan Chrome atau Edge terbaru.');
  }
  if (!engine) throw new Error('Pemutar belum siap.');

  const Mp4Muxer = await ensureMp4Muxer();
  const encoderConfig = await pickEncoderConfig(fps);
  if (!encoderConfig) {
    throw new Error('Perangkat atau browser ini tidak mendukung encoding H.264 1080×1920.');
  }

  const totalFrames = Math.max(1, Math.round(duration * fps));
  const frameDurationUs = Math.round(1_000_000 / fps);
  const keyFrameInterval = fps * 2;

  const target = new Mp4Muxer.ArrayBufferTarget();
  const muxer = new Mp4Muxer.Muxer({
    target,
    video: { codec: 'avc', width: W, height: H },
    fastStart: 'in-memory',
  });

  let encodeError = null;
  const encoder = new window.VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: (err) => {
      encodeError = err || new Error('Gagal melakukan encoding video.');
    },
  });
  encoder.configure(encoderConfig);

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) {
    encoder.close();
    throw new Error('Gagal menyiapkan canvas ekspor.');
  }

  const throwIfAborted = () => {
    if (signal && signal.aborted) {
      const err = new Error('Ekspor dibatalkan.');
      err.name = 'AbortError';
      throw err;
    }
  };

  try {
    for (let i = 0; i < totalFrames; i++) {
      throwIfAborted();
      if (encodeError) throw encodeError;

      const t = Math.min(duration, i / fps);
      await engine.renderAt(t);
      throwIfAborted();
      engine.compositeFrame(ctx, t);

      const frame = new window.VideoFrame(canvas, {
        timestamp: i * frameDurationUs,
        duration: frameDurationUs,
      });
      encoder.encode(frame, { keyFrame: i % keyFrameInterval === 0 });
      frame.close();

      while (encoder.encodeQueueSize > 8) {
        throwIfAborted();
        if (encodeError) throw encodeError;
        await new Promise((r) => setTimeout(r, 12));
      }

      if (onProgress) {
        onProgress({
          frame: i + 1,
          totalFrames,
          percent: Math.round(((i + 1) / totalFrames) * 100),
          t,
        });
      }
    }

    throwIfAborted();
    if (encodeError) throw encodeError;
    await encoder.flush();
    if (encodeError) throw encodeError;
    muxer.finalize();

    const blob = new Blob([target.buffer], { type: 'video/mp4' });
    const filename = `${slugify(title)}-${Math.round(duration)}d.mp4`;
    triggerDownload(blob, filename);
    return { filename, bytes: blob.size, totalFrames };
  } finally {
    try {
      if (encoder.state !== 'closed') encoder.close();
    } catch (e) {
      /* ignore */
    }
  }
}
