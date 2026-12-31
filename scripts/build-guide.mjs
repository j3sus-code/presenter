/** Builds the in-app guides (resources/guide) from the Markdown in docs and docs/mn. Supports only what those files use. */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const inline = (s) => esc(s).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
const cells = (l) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => inline(c.trim()));

function html(md) {
  return md.replace(/\r/g, '').trim().split(/\n{2,}/).map((block) => {
    const lines = block.split('\n');
    const h = /^(#+) (.*)$/.exec(lines[0]);
    if (h) return `<h${h[1].length}>${inline(h[2])}</h${h[1].length}>`;
    if (lines[0].startsWith('|')) return `<table><thead><tr>${cells(lines[0]).map((c) => `<th scope="col">${c}</th>`).join('')}</tr></thead><tbody>${lines.slice(2).map((l) => `<tr>${cells(l).map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
    if (/^- /.test(lines[0])) return `<ul>${lines.map((l) => `<li>${inline(l.slice(2))}</li>`).join('')}</ul>`;
    if (/^\d+\. /.test(lines[0])) return `<ol>${lines.map((l) => `<li>${inline(l.replace(/^\d+\. /, ''))}</li>`).join('')}</ol>`;
    return `<p>${inline(lines.join(' '))}</p>`;
  }).join('\n');
}

const STYLE = `
body{margin:0 auto;max-width:46rem;padding:2rem 1.5rem 4rem;background:#111315;color:#eceae4;font:15px/1.6 "Segoe UI",system-ui,sans-serif}
h1{font-size:26px;line-height:1.25;margin:0 0 1rem}h2{font-size:18px;margin:2rem 0 .5rem}section+section{margin-top:3.5rem;padding-top:2.5rem;border-top:1px solid #343a40}
table{border-collapse:collapse;width:100%}th,td{text-align:left;vertical-align:top;padding:.45rem .75rem .45rem 0;border-bottom:1px solid #343a40}th{color:#a2a8ae;font-weight:500}
code{background:#23272b;padding:.1em .35em;border-radius:4px}li{margin:.25rem 0}
`;
for (const [lang, dir, file, title] of [['en', 'docs', 'user-guide.html', 'Graceland guide'], ['mn', 'docs/mn', 'user-guide.mn.html', 'Graceland-ийн заавар']]) {
  const body = ['OPERATOR_GUIDE', 'USER_GUIDE', 'KEYBOARD_SHORTCUTS'].map((f) => `<section>${html(readFileSync(join(root, dir, `${f}.md`), 'utf8'))}</section>`).join('\n');
  writeFileSync(join(root, 'resources/guide', file), `<!doctype html>
<html lang="${lang}"><head><meta charset="utf-8"><title>${title}</title>
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<style>${STYLE}</style></head><body>
${body}
</body></html>
`);
}
