/** Tiny real media files, made with the same FFmpeg the app ships. */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const ffmpeg = createRequire(__filename)('ffmpeg-static') as unknown as string;
const make = (dir: string, name: string, args: string[]): string => {
  const file = join(dir, name);
  execFileSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', ...args, file], { windowsHide: true });
  return file;
};

export const png = (dir: string, name = 'cross.png', color = 'red', size = '320x180'): string => make(dir, name, ['-f', 'lavfi', '-i', `color=${color}:s=${size}`, '-frames:v', '1']);
export const mp4 = (dir: string, name = 'clip.mp4', seconds = 6): string =>
  make(dir, name, ['-f', 'lavfi', '-i', `testsrc=s=160x90:r=10:d=${seconds}`, '-f', 'lavfi', '-i', `sine=440:d=${seconds}`, '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', '-movflags', '+faststart']);
export const mp3 = (dir: string, name = 'tone.mp3', seconds = 6): string => make(dir, name, ['-f', 'lavfi', '-i', `sine=330:d=${seconds}`]);
export function text(dir: string, name: string, content: string | Buffer): string {
  const file = join(dir, name);
  writeFileSync(file, content);
  return file;
}
export const sha256 = (file: string): string => createHash('sha256').update(readFileSync(file)).digest('hex');
