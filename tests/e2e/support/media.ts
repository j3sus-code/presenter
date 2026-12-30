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

/** A PDF of this many pages, each with its own words, e.g. "Sermon page 7". */
export function pdf(dir: string, name: string, pages: number): string {
  const objects = [`<< /Type /Catalog /Pages 2 0 R >>`, `<< /Type /Pages /Count ${pages} /Kids [${Array.from({ length: pages }, (_, i) => `${4 + 2 * i} 0 R`).join(' ')}] >>`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  for (let n = 1; n <= pages; n++) {
    const drawing = `0.${n % 10} 0.4 0.6 rg 0 0 960 540 re f 1 g BT /F1 60 Tf 80 260 Td (Sermon page ${n}) Tj ET`;
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 960 540] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + 2 * (n - 1)} 0 R >>`, `<< /Length ${drawing.length} >>\nstream\n${drawing}\nendstream`);
  }
  let out = '%PDF-1.4\n';
  const offsets = objects.map((o, i) => { const at = out.length; out += `${i + 1} 0 obj\n${o}\nendobj\n`; return at; });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return text(dir, name, out);
}
