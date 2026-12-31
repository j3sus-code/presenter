/** Collects the licence texts of everything that ships inside the app into resources/THIRD_PARTY_LICENSES.txt. Run after changing dependencies. */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');
const own = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
/** devDependencies that end up in the built pages. Electron and Chromium bring their own files. */
const BUNDLED = /^(react|react-dom|radix-ui|class-variance-authority|clsx|tailwind-merge|tailwindcss|lucide-react|sonner|zustand|pdfjs-dist|@dnd-kit\/.+|@fontsource.*)$/;
const queue = [...Object.keys(own.dependencies), ...Object.keys(own.devDependencies).filter((n) => BUNDLED.test(n))].map((name) => ({ name, from: root }));
const found = new Map();
const missing = [];

while (queue.length) {
  const { name, from } = queue.shift();
  let dir = from;
  while (!existsSync(join(dir, 'node_modules', name, 'package.json')) && dir !== join(dir, '..')) dir = join(dir, '..');
  const path = join(dir, 'node_modules', name);
  if (!existsSync(join(path, 'package.json')) || name.startsWith('@types/')) continue;
  const pkg = JSON.parse(readFileSync(join(path, 'package.json'), 'utf8'));
  const key = `${name}@${pkg.version}`;
  if (found.has(key)) continue;
  const files = readdirSync(path).filter((f) => /^(licen[cs]e|copying|notice)/i.test(f) && !/\.(js|json)$/i.test(f));
  const text = files.map((f) => readFileSync(join(path, f), 'utf8').trim()).join('\n\n');
  if (!text) missing.push(`${key} (${typeof pkg.license === 'string' ? pkg.license : 'unknown'})`);
  found.set(key, { license: typeof pkg.license === 'string' ? pkg.license : 'see text', text: text || `Licence: ${pkg.license}. The package contains no licence text.${pkg.author ? ` Author: ${pkg.author.name ?? pkg.author}` : ''}` });
  for (const dep of Object.keys({ ...pkg.dependencies })) queue.push({ name: dep, from: path });
}

// Many packages share one text; print each once, with everything it applies to.
const byText = new Map();
for (const [key, { license, text }] of [...found].sort(([a], [b]) => a.localeCompare(b))) byText.set(text, [...(byText.get(text) ?? []), `${key} (${license})`]);
const line = '='.repeat(80);
writeFileSync(join(root, 'resources/THIRD_PARTY_LICENSES.txt'), `Graceland includes the software and fonts below, each under its own licence.
Electron and Chromium: see LICENSE.electron.txt and LICENSES.chromium.html where the app is installed.
World English Bible: public domain. King James Version: public domain, except in the United Kingdom (Crown copyright).

${[...byText].map(([text, names]) => `${line}\n${names.join('\n')}\n${line}\n\n${text}\n`).join('\n')}`);
console.log(`${found.size} packages, ${byText.size} texts`);
if (missing.length) console.log('without a text:', missing.join(', '));
const kinds = {};
for (const { license } of found.values()) kinds[license] = (kinds[license] ?? 0) + 1;
console.log(kinds);
