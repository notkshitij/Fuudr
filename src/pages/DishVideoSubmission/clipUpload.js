import { createUpload } from '@mux/upchunk';

export async function prepareClip(file) {
  if (file.size < 4 * 1048576) return file;
  if (!window.VideoEncoder || !window.VideoDecoder) return file;
  let input;
  try {
    const media = await import('mediabunny');
    input = new media.Input({ source: new media.BlobSource(file), formats: media.ALL_FORMATS });
    const track = await input.getPrimaryVideoTrack();
    if (!track) return file;
    const duration = await input.computeDuration();
    const bitrate = 3000000;
    if (!Number.isFinite(duration) || duration <= 0 || duration * (bitrate + 128000) > file.size * 8 * 0.85) {
      return file;
    }
    const width = await track.getDisplayWidth();
    const height = await track.getDisplayHeight();
    const scale = Math.min(1, 1280 / Math.max(width, height), 720 / Math.min(width, height));
    const target = new media.BufferTarget();
    const output = new media.Output({ format: new media.Mp4OutputFormat(), target });
    const conversion = await media.Conversion.init({
      input, output, tracks: 'primary', showWarnings: false,
      video: {
        codec: 'avc', bitrate, fit: 'contain',
        width: Math.round(width * scale / 2) * 2,
        height: Math.round(height * scale / 2) * 2,
      },
      audio: { codec: 'aac' },
    });
    if (!conversion.isValid || conversion.discardedTracks.length) return file;
    const timer = setTimeout(() => conversion.cancel().catch(() => {}), 90000);
    try {
      await conversion.execute();
    } finally {
      clearTimeout(timer);
    }
    if (!target.buffer?.byteLength || target.buffer.byteLength >= file.size) return file;
    return new File([target.buffer], 'dish.mp4', { type: 'video/mp4' });
  } catch {
    return file;
  } finally {
    input?.dispose();
  }
}

export function transferClip(file, endpoint, report) {
  return new Promise((resolve, reject) => {
    const upload = createUpload({ endpoint, file, chunkSize: 4096, attempts: 5 });
    let percent = 0;
    let timer;
    const started = performance.now();
    const watch = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        upload.abort();
        reject(new Error('Upload stalled. Check your connection.'));
      }, 120000);
    };
    watch();
    report('Uploading', 0);
    upload.on('offline', () => report('Offline. Waiting to reconnect…', percent));
    upload.on('online', () => report('Resuming', percent));
    upload.on('attemptFailure', ({ detail }) => {
      report('Retrying chunk ' + (detail.chunkNumber + 1) + '…', percent);
    });
    upload.on('progress', ({ detail }) => {
      watch();
      percent = Math.min(99, Math.floor(detail));
      const elapsed = (performance.now() - started) / 1000;
      const seconds = Math.ceil(elapsed * (100 - detail) / detail);
      report(detail >= 100 ? 'Confirming…' : elapsed > 2 && detail > 0
        ? 'Uploading · ~' + seconds + 's left ·' : 'Uploading', percent);
    });
    upload.on('error', ({ detail }) => {
      clearTimeout(timer);
      reject(new Error('Chunk ' + (detail.chunkNumber + 1) + ' could not upload. Check your connection.'));
    });
    upload.on('success', () => {
      clearTimeout(timer);
      resolve();
    });
  });
}
