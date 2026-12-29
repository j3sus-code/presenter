/** Every text the code can show has Mongolian, and the code only uses texts this test can find. */
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import ts from 'typescript';
import { mnEngine } from '../../src/shared/i18n/mn-engine';
import { mnShared } from '../../src/shared/i18n/mn-shared';
import { mnUi } from '../../src/shared/i18n/mn-ui';
import { settingsSchema, songSchema, themeSchema } from '../../src/shared/model';
import { toUserMessage } from '../../src/main/core/errors';
import { setLanguage } from '../../src/shared/i18n';

const root = join(__dirname, '../../src');
const all: Record<string, string> = { ...mnShared, ...mnEngine, ...mnUi };
/**
 * Files that may translate a text that is not a literal, with the number of places and the reason.
 * Their texts are invisible to the scan below, so each needs another guarantee of completeness.
 */
const VARIABLE_KEYS: Record<string, number> = {
  // The messages written into the schemas of model.ts, checked by "messages in the schemas" below.
  'main/core/errors.ts': 1,
};

interface Use { file: string; key: string }
const uses: Use[] = [];
const variables: string[] = [];
const bareErrors: string[] = [];

const literal = (n: ts.Expression | undefined): string | null => (n && ts.isStringLiteralLike(n) ? n.text : null);
function scan(path: string): void {
  const file = relative(root, path).replaceAll('\\', '/');
  const source = ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.ESNext, true, path.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const translates = file !== 'shared/i18n/index.ts' && source.statements.some((s) => ts.isImportDeclaration(s) && /(^|\/)i18n(\/index)?$/.test(literal(s.moduleSpecifier) ?? ''));
  const visit = (n: ts.Node): void => {
    if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && translates) {
      const name = n.expression.text;
      const keys = name === 't' ? [n.arguments[0]] : name === 'tn' ? [n.arguments[1], n.arguments[2]] : [];
      for (const k of keys) {
        const text = literal(k);
        if (text === null) variables.push(file);
        else uses.push({ file, key: text });
      }
    }
    if (file.startsWith('main/') && ts.isNewExpression(n) && n.expression.getText(source) === 'UserError' && n.arguments?.[0] && (ts.isStringLiteralLike(n.arguments[0]) || ts.isTemplateExpression(n.arguments[0]))) bareErrors.push(`${file}: ${n.arguments[0].getText(source)}`);
    ts.forEachChild(n, visit);
  };
  visit(source);
}
for (const f of readdirSync(root, { recursive: true, encoding: 'utf8' })) if (/\.tsx?$/.test(f) && !f.endsWith('.d.ts')) scan(join(root, f));

const missing = (list: Use[]) => [...new Set(list.filter((u) => !(u.key in all)).map((u) => `${u.file}: ${u.key}`))].sort();
const parameters = (s: string) => [...new Set([...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!))].sort();

test('every text of the engine has Mongolian', () => { expect(missing(uses.filter((u) => !u.file.startsWith('renderer/')))).toEqual([]); });
test('every text of the interface has Mongolian', () => { expect(missing(uses.filter((u) => u.file.startsWith('renderer/')))).toEqual([]); });
test('a translation has exactly the parameters of its text', () => {
  expect(Object.entries(all).filter(([key, value]) => !value.trim() || parameters(key).join() !== parameters(value).join()).map(([key]) => key)).toEqual([]);
});
test('texts are given as literals, except where listed', () => {
  const found: Record<string, number> = {};
  for (const f of variables) found[f] = (found[f] ?? 0) + 1;
  expect(found).toEqual(VARIABLE_KEYS);
});
test('errors shown to the operator are translated', () => { expect(bareErrors).toEqual([]); });
test('messages in the schemas have Mongolian', () => {
  setLanguage('mn');
  const messages = [songSchema.shape.title.safeParse(' '), themeSchema.shape.background.safeParse({ type: 'solid', color: 'red' }), settingsSchema.shape.doubleTriggerGuardMs.safeParse(5000), settingsSchema.shape.churchName.safeParse('x'.repeat(201)), settingsSchema.shape.churchName.safeParse(5)].map((r) => toUserMessage(r.error));
  setLanguage('en');
  for (const m of messages) expect(m).not.toMatch(/[a-z]{4}/);
});
