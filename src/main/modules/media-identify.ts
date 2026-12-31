/** Recognises media by its bytes. File extensions are never trusted. */
import { XMLParser } from 'fast-xml-parser';
import { UserError } from '../core/errors';
import { t } from '../../shared/i18n';

export type Family = 'png' | 'jpeg' | 'webp' | 'gif' | 'svg' | 'bmp' | 'tiff' | 'mp4' | 'mov' | 'webm' | 'matroska' | 'avi' | 'asf' | 'mpeg' | 'mp3' | 'aac' | 'wav' | 'ogg' | 'flac' | 'aiff';
export const IMAGE_FAMILIES: readonly Family[] = ['png', 'jpeg', 'webp', 'gif', 'svg', 'bmp', 'tiff'];

export const FORMATS = {
  png: { ext: 'png', mime: 'image/png' }, jpeg: { ext: 'jpg', mime: 'image/jpeg' }, webp: { ext: 'webp', mime: 'image/webp' }, gif: { ext: 'gif', mime: 'image/gif' }, svg: { ext: 'svg', mime: 'image/svg+xml' },
  mp4: { ext: 'mp4', mime: 'video/mp4' }, webm: { ext: 'webm', mime: 'video/webm' },
  mp3: { ext: 'mp3', mime: 'audio/mpeg' }, wav: { ext: 'wav', mime: 'audio/wav' }, m4a: { ext: 'm4a', mime: 'audio/mp4' }, aac: { ext: 'aac', mime: 'audio/aac' },
  ogg: { ext: 'ogg', mime: 'audio/ogg' }, flac: { ext: 'flac', mime: 'audio/flac' }, weba: { ext: 'weba', mime: 'audio/webm' },
} as const;
export type Format = (typeof FORMATS)[keyof typeof FORMATS];

export function identify(head: Buffer): Family {
  const ascii = (from: number, to: number) => head.toString('latin1', from, to);
  const u32 = head.length >= 4 ? head.readUInt32BE(0) : 0;
  if (u32 === 0x89504e47) return 'png';
  if ((u32 >>> 8) === 0xffd8ff) return 'jpeg';
  if (ascii(0, 4) === 'GIF8') return 'gif';
  if (ascii(0, 4) === 'RIFF') {
    const form = ascii(8, 12);
    if (form === 'WEBP') return 'webp';
    if (form === 'WAVE') return 'wav';
    if (form === 'AVI ') return 'avi';
  }
  if (ascii(0, 2) === 'BM' && head.length >= 26 && head.readUInt32LE(6) === 0) return 'bmp';
  if (u32 === 0x49492a00 || u32 === 0x4d4d002a) return 'tiff';
  if (ascii(4, 8) === 'ftyp') {
    const brand = ascii(8, 12);
    if (/^(hei|hev|mif1|msf1)/.test(brand)) throw new UserError(t('HEIC photos are not supported. Save the photo as JPEG and import that.'));
    if (brand === 'avif' || brand === 'avis') throw new UserError(t('AVIF pictures are not supported. Save the picture as PNG or JPEG.'));
    return brand === 'qt  ' ? 'mov' : 'mp4';
  }
  if (/^(moov|mdat|wide|free|skip)$/.test(ascii(4, 8))) return 'mov';
  if (u32 === 0x1a45dfa3) return ascii(0, 80).includes('webm') ? 'webm' : 'matroska';
  if (u32 === 0x3026b275) return 'asf';
  if (u32 === 0x000001ba || u32 === 0x000001b3 || (head[0] === 0x47 && head[188] === 0x47 && head[376] === 0x47)) return 'mpeg';
  if (ascii(0, 4) === 'OggS') return 'ogg';
  if (ascii(0, 4) === 'fLaC') return 'flac';
  if (ascii(0, 4) === 'FORM' && /^AIF[FC]$/.test(ascii(8, 12))) return 'aiff';
  if (ascii(0, 3) === 'ID3') return 'mp3';
  if (head[0] === 0xff && (head[1]! & 0xf6) === 0xf0) return 'aac';
  if (head[0] === 0xff && (head[1]! & 0xe0) === 0xe0 && (head[1]! & 0x06) !== 0) return 'mp3';
  if (/<svg[\s>]/i.test(head.toString('utf8')) && /^[\uFEFF\s]*</.test(head.toString('utf8'))) return 'svg';
  throw new UserError(t('This is not a picture, video or sound file that Graceland can use.'));
}

const SVG_FORBIDDEN = new Set(['script', 'foreignobject', 'iframe', 'object', 'embed', 'handler', 'listener']);
const SAFE_HREF = /^(#[\w:.-]+|data:image\/(png|jpe?g|gif|webp);base64,[A-Za-z0-9+/=\s]*)$/i;
/** Anything that could load, escape or run something. Backslashes and entities would hide such text from this check. */
const cssIsSafe = (css: string): boolean => !/@import|expression\s*\(|javascript:|[\\&]/i.test(css) && [...css.matchAll(/url\s*\(\s*['"]?([^)'"]*)/gi)].every((m) => SAFE_HREF.test(m[1]!.trim()));

/** Accepts only a static, self-contained SVG. Returns its size. */
export function checkSvg(source: string): { width: number | null; height: number | null } {
  const refuse = (what: string) => new UserError(t('This SVG contains {what}, which could be unsafe. Save it as a plain SVG or PNG.', { what }));
  if (/<!ENTITY|<!DOCTYPE[^>]*\[/i.test(source)) throw refuse(t('entity definitions'));
  if (/<\?xml-stylesheet/i.test(source)) throw refuse(t('an external style sheet'));
  type Node = { [key: string]: Node[] | Record<string, string> | string };
  let nodes: Node[];
  try { nodes = new XMLParser({ preserveOrder: true, ignoreAttributes: false, attributeNamePrefix: '', processEntities: false, trimValues: false, parseTagValue: false }).parse(source, true) as Node[]; } catch { throw new UserError(t('This SVG file is damaged.')); }
  let root: Record<string, string> | null = null;
  const walk = (list: Node[], inStyle: boolean): void => {
    for (const node of list) {
      const attrs = (node[':@'] ?? {}) as Record<string, string>;
      for (const [tag, children] of Object.entries(node)) {
        if (tag === ':@') continue;
        if (tag === '#text' || tag === '#cdata') { if (inStyle && !cssIsSafe(String(children))) throw refuse(t('external styles')); continue; }
        const local = tag.replace(/^.*:/, '').toLowerCase();
        if (tag.startsWith('?')) continue;
        if (SVG_FORBIDDEN.has(local)) throw refuse(local === 'script' ? t('a script') : t('a “{name}” element', { name: local }));
        if (local === 'svg') root ??= attrs;
        for (const [key, value] of Object.entries(attrs)) {
          const attr = key.replace(/^.*:/, '').toLowerCase();
          if (attr.startsWith('on')) throw refuse(t('an event handler'));
          if ((attr === 'href' || attr === 'src') && !SAFE_HREF.test(String(value).trim())) throw refuse(t('a link to another file'));
          if (attr === 'attributename' && /href|^on/i.test(String(value))) throw refuse(t('an animated link'));
          if (!key.startsWith('xmlns') && /url\s*\(|[\\]|javascript:/i.test(String(value)) && !cssIsSafe(String(value))) throw refuse(t('a link to another file'));
          if (attr === 'style' && !cssIsSafe(String(value))) throw refuse(t('external styles'));
        }
        if (Array.isArray(children)) walk(children, local === 'style');
      }
    }
  };
  walk(nodes, false);
  if (!root) throw new UserError(t('This SVG file is damaged.'));
  const r: Record<string, string> = root;
  const px = (v: string | undefined) => (v && /^\s*[\d.]+(px)?\s*$/.test(v) ? Math.round(parseFloat(v)) || null : null);
  const view = r.viewBox?.trim().split(/[\s,]+/).map(Number);
  return { width: px(r.width) ?? (view?.[2] ? Math.round(view[2]) : null), height: px(r.height) ?? (view?.[3] ? Math.round(view[3]) : null) };
}

/** EXIF orientation (1-8) of a JPEG; phones store portrait photos sideways with this flag. */
export function jpegOrientation(buf: Buffer): number {
  let at = 2;
  while (at + 4 < buf.length && buf[at] === 0xff) {
    const marker = buf[at + 1]!;
    const length = buf.readUInt16BE(at + 2);
    if (marker === 0xda) break;
    if (marker === 0xe1 && buf.toString('latin1', at + 4, at + 8) === 'Exif') {
      const tiff = at + 10;
      if (tiff + 8 > buf.length) break;
      const little = buf.toString('latin1', tiff, tiff + 2) === 'II';
      const u16 = (o: number) => (o + 2 <= buf.length ? (little ? buf.readUInt16LE(o) : buf.readUInt16BE(o)) : 0);
      const ifd = tiff + (little ? buf.readUInt32LE(tiff + 4) : buf.readUInt32BE(tiff + 4));
      for (let i = 0, n = u16(ifd); i < n; i++) {
        const entry = ifd + 2 + i * 12;
        if (u16(entry) === 0x0112) { const v = u16(entry + 8); return v >= 1 && v <= 8 ? v : 1; }
      }
      break;
    }
    at += 2 + length;
  }
  return 1;
}

export function webpSize(b: Buffer): { width: number; height: number } | null {
  if (b.length < 30) return null;
  const kind = b.toString('latin1', 12, 16);
  if (kind === 'VP8X') return { width: b.readUIntLE(24, 3) + 1, height: b.readUIntLE(27, 3) + 1 };
  if (kind === 'VP8 ') return { width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff };
  if (kind === 'VP8L') { const bits = b.readUInt32LE(21); return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 }; }
  return null;
}
