import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { constants, setPriority } from 'node:os';
import { UserError } from '../core/errors';

export interface Probe { durationSec: number | null; video: { codec: string; pixelFormat: string; width: number; height: number } | null; audio: { codec: string } | null }

/** Runs the bundled FFmpeg, at import time only. Live playback never depends on it. */
export class Ffmpeg {
  private readonly running = new Set<ChildProcess>();
  readonly path: string | null;

  constructor(path: string | null) {
    // Executables cannot run from inside the asar archive.
    const real = path?.replace(/app\.asar(?=[\\/])/, 'app.asar.unpacked') ?? null;
    this.path = real && existsSync(real) ? real : null;
  }

  get available(): boolean { return this.path !== null; }

  async probe(file: string): Promise<Probe> {
    // With no output given, FFmpeg prints the streams and exits with an error.
    const { log } = await this.run(['-i', `file:${file}`], 60_000, true);
    const duration = /Duration: (\d+):(\d+):(\d+(?:\.\d+)?)/.exec(log);
    const video = log.split('\n').filter((l) => /Stream #\S+.*: Video: /.test(l) && !l.includes('(attached pic)'))
      .map((l) => /Video: (\w+).*?, (\w+)(?:\(|,).*?\b(\d{1,5})x(\d{1,5})\b/.exec(l.replace(/\/ 0x[0-9a-f]+/gi, ''))).find((m) => m) ?? null;
    const audio = /Stream #\S+.*: Audio: (\w+)/.exec(log);
    const sideways = /rotation of -?(90|270)(\.0+)? degrees/.test(log);
    const [w, h] = video ? [Number(video[3]), Number(video[4])] : [0, 0];
    return {
      durationSec: duration ? Number(duration[1]) * 3600 + Number(duration[2]) * 60 + Number(duration[3]) : null,
      video: video ? { codec: video[1]!, pixelFormat: video[2]!, width: sideways ? h : w, height: sideways ? w : h } : null,
      audio: audio ? { codec: audio[1]! } : null,
    };
  }

  /** Arguments are always an array, never a shell string. */
  async run(args: string[], timeoutMs: number, allowFailure = false): Promise<{ code: number; log: string }> {
    if (!this.path) throw new UserError('This file type needs the bundled converter, which is missing. Reinstall Chancel to repair it.');
    const child = spawn(this.path, ['-hide_banner', '-nostdin', '-y', '-protocol_whitelist', 'file,pipe', ...args], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
    this.running.add(child);
    // Conversions may run during a service, so they yield to the live output.
    if (child.pid) try { setPriority(child.pid, constants.priority.PRIORITY_BELOW_NORMAL); } catch { /* it already ended */ }
    let log = '';
    let timedOut = false;
    child.stderr.setEncoding('utf8').on('data', (d: string) => { log = (log + d).slice(-64_000); });
    const timer = setTimeout(() => { timedOut = true; child.kill('SIGKILL'); }, timeoutMs);
    try {
      const code = await new Promise<number>((resolve, reject) => { child.once('error', reject); child.once('close', (c) => resolve(c ?? 1)); });
      if (timedOut) throw new UserError('Converting this file took too long and was stopped.');
      if (code !== 0 && !allowFailure) throw new UserError('This file is damaged or uses a format that cannot be converted.');
      return { code, log };
    } finally {
      clearTimeout(timer);
      this.running.delete(child);
    }
  }

  killAll(): void { for (const child of this.running) child.kill('SIGKILL'); }
}
