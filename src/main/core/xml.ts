import { XMLParser } from 'fast-xml-parser';
import { UserError } from './errors';
import { t } from '../../shared/i18n';

export interface XmlNode { name: string; attrs: Record<string, string>; children: (XmlNode | string)[] }

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' };
export const decodeEntities = (s: string): string => s.replace(/&(?:#(\d+)|#x([0-9a-f]+)|(\w+));/gi, (all, dec?: string, hex?: string, name?: string) => {
  if (name) return ENTITIES[name] ?? all;
  const code = dec ? Number(dec) : parseInt(hex!, 16);
  return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
});

/** Custom entities are refused outright, which rules out expansion attacks and external files. */
export function refuseEntities(source: string): void {
  if (/<!ENTITY/i.test(source)) throw new UserError(t('This file defines XML entities, which is not allowed for safety reasons.'));
}

type Raw = Record<string, unknown>;
/** Small tree with document order kept, names without namespace prefixes. */
export function parseXml(source: string): XmlNode {
  refuseEntities(source);
  let raw: Raw[];
  try { raw = new XMLParser({ preserveOrder: true, ignoreAttributes: false, attributeNamePrefix: '', removeNSPrefix: false, processEntities: false, trimValues: false, parseTagValue: false, parseAttributeValue: false }).parse(source, true) as Raw[]; } catch {
    throw new UserError(t('This file is damaged: its XML cannot be read.'));
  }
  const local = (n: string) => n.slice(n.indexOf(':') + 1);
  const convert = (list: Raw[]): (XmlNode | string)[] => list.flatMap((item): (XmlNode | string)[] => {
    if ('#text' in item) return [decodeEntities(String(item['#text']))];
    const name = Object.keys(item).find((k) => k !== ':@');
    if (!name || name.startsWith('?') || name.startsWith('!')) return [];
    // Prefixed attributes keep a prefixed key too (r:id and id differ in Office files).
    const attrs = Object.fromEntries(Object.entries((item[':@'] ?? {}) as Record<string, string>).map(([k, v]) => [k, decodeEntities(String(v))]));
    return [{ name: local(name), attrs, children: convert(item[name] as Raw[]) }];
  });
  const root = convert(raw).find((n): n is XmlNode => typeof n !== 'string');
  if (!root) throw new UserError(t('This file is damaged: its XML cannot be read.'));
  return root;
}

export const child = (n: XmlNode | null | undefined, ...path: string[]): XmlNode | null =>
  path.reduce<XmlNode | null>((at, name) => at?.children.find((c): c is XmlNode => typeof c !== 'string' && c.name === name) ?? null, n ?? null);
export const childrenOf = (n: XmlNode | null | undefined, name?: string): XmlNode[] => (n?.children ?? []).filter((c): c is XmlNode => typeof c !== 'string' && (!name || c.name === name));
export const textOf = (n: XmlNode | string | null | undefined): string => (typeof n === 'string' ? n : (n?.children ?? []).map(textOf).join(''));

export type XmlToken = { type: 'open' | 'close' | 'empty'; name: string; attrs: Record<string, string> } | { type: 'text'; text: string };
/** Forward-only tokenizer for very large files (whole Bibles), so callers can pause between tokens. */
export function* xmlTokens(source: string): Generator<XmlToken> {
  refuseEntities(source);
  const token = /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<\?[\s\S]*?\?>|<![^>]*>|<(\/?)([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)|</g;
  for (const m of source.matchAll(token)) {
    if (m[1] !== undefined) yield { type: 'text', text: m[1] };
    else if (m[6] !== undefined) yield { type: 'text', text: decodeEntities(m[6]) };
    else if (m[3]) {
      const attrs: Record<string, string> = {};
      for (const a of (m[4] ?? '').matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) attrs[a[1]!] = decodeEntities(a[2] ?? a[3] ?? '');
      yield { type: m[2] ? 'close' : m[5] ? 'empty' : 'open', name: m[3].slice(m[3].indexOf(':') + 1), attrs };
    }
  }
}
