/** Plays one track at a time and does what it is told. The queue and every decision live in the main process. */
import type { PlayerReport } from '../../preload/player-protocol';

const audio = new Audio();
audio.preload = 'auto';
let load = 0;
let ramp: ReturnType<typeof setInterval> | undefined;

function setVolume(to: number, ms: number): void {
  clearInterval(ramp);
  const from = audio.volume;
  const start = performance.now();
  if (ms <= 0) { audio.volume = to; return; }
  ramp = setInterval(() => {
    const at = Math.min(1, (performance.now() - start) / ms);
    audio.volume = Math.min(1, Math.max(0, from + (to - from) * at));
    if (at === 1) clearInterval(ramp);
  }, 20);
}
// Rejected when another command interrupts it; a file that cannot be played raises "error" as well.
const play = () => { void audio.play().catch(() => undefined); };
const report = (r: PlayerReport) => window.GracelandPlayer.report(r);
const progress = () => { if (audio.src) report({ load, type: 'progress', positionSec: audio.currentTime, durationSec: Number.isFinite(audio.duration) ? audio.duration : 0 }); };

for (const name of ['timeupdate', 'seeked', 'loadedmetadata'] as const) audio.addEventListener(name, progress);
audio.addEventListener('ended', () => report({ load, type: 'ended' }));
audio.addEventListener('error', () => { if (audio.hasAttribute('src')) report({ load, type: 'error' }); });

window.GracelandPlayer.onCommand((c) => {
  switch (c.type) {
    case 'load':
      load = c.load;
      setVolume(c.volume, 0);
      audio.src = c.src;
      if (c.fromSec > 0) audio.currentTime = c.fromSec;
      if (c.playing) play();
      break;
    case 'play': setVolume(c.volume, 0); play(); break;
    case 'pause': audio.pause(); break;
    case 'seek': audio.currentTime = c.toSec; break;
    case 'volume': setVolume(c.to, c.ms); break;
    case 'unload': clearInterval(ramp); audio.pause(); audio.removeAttribute('src'); audio.load(); break;
  }
});
window.GracelandPlayer.ready();
