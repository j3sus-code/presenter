import { readFileSync } from 'node:fs';
import { extname, join, resolve, sep } from 'node:path';
import { z } from 'zod';
import { NETWORK_PAGES } from '../../../shared/network';
import type { StaticFile } from './requests';

const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2' };
const chunk = z.object({ file: z.string(), imports: z.array(z.string()).default([]), dynamicImports: z.array(z.string()).default([]), css: z.array(z.string()).default([]), assets: z.array(z.string()).default([]) });

/** The three pages and exactly the files their build names. Throws when the pages were not built. */
export function pageFiles(root: string): Map<string, StaticFile> {
  const manifest = z.record(z.string(), chunk).parse(JSON.parse(readFileSync(join(root, '.vite/manifest.json'), 'utf8')));
  const names = new Set<string>();
  const seen = new Set<string>();
  const follow = (key: string): void => {
    const c = manifest[key];
    if (!c || seen.has(key)) return;
    seen.add(key);
    for (const f of [c.file, ...c.css, ...c.assets]) names.add(f);
    for (const k of [...c.imports, ...c.dynamicImports]) follow(k);
  };
  const files = new Map<string, StaticFile>();
  const add = (path: string, name: string): void => {
    const type = TYPES[extname(name)];
    const file = resolve(root, name);
    if (!type || !file.startsWith(resolve(root) + sep)) return;
    // Read when asked for: phones are few, and the fonts would otherwise sit in memory for nothing.
    files.set(path, { type, read: () => readFileSync(file) });
  };
  for (const page of Object.values(NETWORK_PAGES)) {
    const html = `${page.slice(1)}.html`;
    follow(html);
    readFileSync(join(root, html));
    add(page, html);
  }
  for (const n of names) add(`/${n}`, n);
  return files;
}
