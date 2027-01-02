// Show and tell: a picture or a short clip of Pip with something the two of you made, to save and share.
(() => {
  const WIDTH = 1296, HEIGHT = 1080, LENGTH = 7000, small = document.createElement('canvas'), ink = small.getContext('2d');
  small.width = 432; small.height = 270;
  const LOOKS = ['not a hair out of place', 'one ruffled cat', 'one scruffy cat', 'one nearly bald cat'];
  /** The line under the title, until the user writes their own. */
  function lineFor({ failures, worst }, cost) { return [failures === 1 ? '1 failure' : failures ? `${failures} failures` : 'No failures', cost, LOOKS[window.pipGallery.wornBy(worst)]].filter(Boolean).join(', ') + '.'; }
  /** What he does in a clip: worn out, then better, then showing it. */
  function actAt(ms, worn, made) {
    const show = made ? 'show' : 'passed', { done } = window.pipWebcam.MEND;
    if (!worn) return ms < 1500 ? { pose: 'wave' } : { pose: show };
    return ms < 1700 ? { pose: 'failed', worn } : ms < 1700 + done ? { pose: 'passed', mending: { ms: ms - 1700, worn } } : { pose: show };
  }
  function fitted(ctx, text, most) { if (ctx.measureText(text).width <= most) return text; let end = text.length; while (end && ctx.measureText(`${text.slice(0, end)}…`).width > most) end--; return `${text.slice(0, end).trimEnd()}…`; }
  /** `ms` is how far into the clip it is, or null for the picture. */
  function draw(ctx, t, { title, line, date, worn, offer, night, day, weather, font }, ms = null) {
    const still = ms === null, act = still ? { pose: offer ? 'show' : worn ? 'failed' : 'passed', worn } : actAt(ms, worn, offer);
    ink.imageSmoothingEnabled = false; window.pipWebcam.draw(ink, t, { since: still ? t : t - ms, tag: '', offer, night, day, weather, still, ...act });
    ctx.imageSmoothingEnabled = false; ctx.drawImage(small, 0, 0, WIDTH, WIDTH * 270 / 432);
    ctx.fillStyle = '#1d1e27'; ctx.fillRect(0, 810, WIDTH, HEIGHT - 810); ctx.fillStyle = '#e9ab77'; ctx.fillRect(0, 810, WIDTH, 6);
    ctx.textBaseline = 'alphabetic'; ctx.fillStyle = '#f4e5c8'; ctx.font = `600 64px ${font}`; ctx.fillText(fitted(ctx, title, WIDTH - 112), 56, 906);
    ctx.fillStyle = '#e9ab77'; ctx.font = `400 36px ${font}`; ctx.fillText(fitted(ctx, line, WIDTH - 112), 56, 966);
    ctx.fillStyle = '#a39790'; ctx.font = `400 28px ${font}`; ctx.fillText(date, 56, 1034); const by = 'Made with Agent Pip'; ctx.fillText(by, WIDTH - 56 - ctx.measureText(by).width, 1034);
  }
  /** What this browser can record, the kind that plays in most places first. */
  const clipType = () => window.MediaRecorder && HTMLCanvasElement.prototype.captureStream ? ['video/mp4;codecs=avc1.640028', 'video/mp4;codecs=avc1.42E01F', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'].find(type => MediaRecorder.isTypeSupported(type)) : undefined;
  const picture = canvas => new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('The picture did not come out.')), 'image/png'));
  /** Films the canvas while `paint` is given how far along it is. */
  function film(canvas, paint) {
    return new Promise((resolve, reject) => {
      const stream = canvas.captureStream(30), recorder = new MediaRecorder(stream, { mimeType: clipType(), videoBitsPerSecond: 8_000_000 }), parts = [], began = performance.now();
      recorder.ondataavailable = ({ data }) => { if (data.size) parts.push(data); };
      recorder.onerror = () => reject(new Error('The clip did not come out.'));
      recorder.onstop = () => { stream.getTracks().forEach(track => track.stop()); if (parts.length) resolve(new Blob(parts, { type: recorder.mimeType.split(';')[0] })); else reject(new Error('The clip did not come out.')); };
      paint(0); recorder.start();
      (function next() { const ms = performance.now() - began; paint(Math.min(ms, LENGTH)); if (ms < LENGTH) requestAnimationFrame(next); else recorder.stop(); })();
    });
  }
  window.pipShow = { WIDTH, HEIGHT, LENGTH, lineFor, actAt, draw, clipType, picture, film };
})();
