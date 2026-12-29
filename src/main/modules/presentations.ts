import { applyThemeToSlide, titleSlide } from '../../shared/generate';
import { backgroundSchema, elementSchema, presentationSchema, transitionSchema, uid, type Presentation, type PresentationSummary, type Slide } from '../../shared/model';
import type { Database } from '../core/database';
import { UserError } from '../core/errors';
import { fold, groupBy, nowIso, searchTerms } from '../core/text';
import { scaleTheme } from './stage';
import type { Themes } from './themes';
import { t } from '../../shared/i18n';

interface Row { id: string; name: string; kind: Presentation['kind']; theme_id: string | null; song_id: string | null; width: number; height: number; created_at: string; updated_at: string }
interface SlideRow { presentation_id: string; id: string; label: string; background: string; transition: string; auto_advance_sec: number | null; notes: string }
const COLUMNS = 'id, name, kind, theme_id, song_id, width, height, created_at, updated_at';

export class Presentations {
  constructor(private readonly db: Database, private readonly themes: Themes) {}

  list(filter: { query?: string; kind?: Presentation['kind'] } = {}): PresentationSummary[] {
    const terms = searchTerms(filter.query);
    const where = terms.map(() => 'instr(search, ?) > 0');
    const params: string[] = [...terms];
    if (filter.kind) { where.push('kind = ?'); params.push(filter.kind); }
    const rows = this.db.all<Row>(`SELECT ${COLUMNS} FROM presentations ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY updated_at DESC, id`, ...params);
    const counts = new Map(this.db.all<{ id: string; n: number }>('SELECT presentation_id AS id, count(*) AS n FROM slides GROUP BY presentation_id').map((r) => [r.id, r.n]));
    return rows.map((r) => ({ ...this.header(r), slideCount: counts.get(r.id) ?? 0, firstSlide: this.slides(r.id, true)[0] ?? null }));
  }

  find(id: string): Presentation | null {
    const row = this.db.get<Row>(`SELECT ${COLUMNS} FROM presentations WHERE id = ?`, id);
    return row ? { ...this.header(row), slides: this.slides(id) } : null;
  }

  get(id: string): Presentation {
    const p = this.find(id);
    if (!p) throw new UserError(t('That presentation no longer exists.'));
    return p;
  }

  create(input: { name: string; kind: Presentation['kind']; themeId: string | null }): Presentation {
    const theme = this.themes.forUse(input.themeId, 'general');
    return this.save(blankPresentation({ ...input, themeId: theme.id, width: theme.width, height: theme.height, slides: [titleSlide(theme, input.name)] }));
  }

  save(input: Presentation): Presentation {
    const p = presentationSchema.parse(input);
    if (new Set(p.slides.map((s) => s.id)).size !== p.slides.length) throw new UserError(t('Two slides share the same id. Duplicate the slide again and delete the first copy.'));
    this.db.tx(() => {
      const existing = this.db.get<{ created_at: string }>('SELECT created_at FROM presentations WHERE id = ?', p.id);
      this.db.run(
        `INSERT INTO presentations (${COLUMNS}, search) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (id) DO UPDATE SET name = excluded.name, kind = excluded.kind, theme_id = excluded.theme_id, song_id = excluded.song_id, width = excluded.width, height = excluded.height, updated_at = excluded.updated_at, search = excluded.search`,
        p.id, p.name, p.kind, p.themeId, p.songId, p.width, p.height, existing?.created_at ?? nowIso(), nowIso(),
        fold([p.name, ...p.slides.flatMap((s) => [s.label, ...s.elements.map((e) => (e.type === 'text' ? e.text : ''))])].join(' ')),
      );
      this.db.run('DELETE FROM slides WHERE presentation_id = ?', p.id);
      p.slides.forEach((s, i) => {
        this.db.run('INSERT INTO slides (presentation_id, id, position, label, background, transition, auto_advance_sec, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
          p.id, s.id, i, s.label, JSON.stringify(s.background), JSON.stringify(s.transition), s.autoAdvanceSec, s.notes);
        s.elements.forEach((e, j) => this.db.run('INSERT INTO slide_elements (presentation_id, slide_id, position, type, media_id, data) VALUES (?, ?, ?, ?, ?, ?)',
          p.id, s.id, j, e.type, 'mediaId' in e ? e.mediaId : null, JSON.stringify(e)));
      });
    });
    return this.get(p.id);
  }

  duplicate(id: string): Presentation {
    const p = this.get(id);
    return this.save({ ...withNewIds(p), name: t('{name} copy', { name: p.name.slice(0, 180) }) });
  }

  remove(id: string): void { this.db.run('DELETE FROM presentations WHERE id = ?', id); }

  applyTheme(id: string, themeId: string): Presentation {
    const p = this.get(id);
    const theme = scaleTheme(this.themes.get(themeId), p.width, p.height);
    return this.save({ ...p, themeId, slides: p.slides.map((s) => applyThemeToSlide(s, theme)) });
  }

  private header(r: Row): Omit<Presentation, 'slides'> {
    return { id: r.id, name: r.name, kind: r.kind, themeId: r.theme_id, songId: r.song_id, width: r.width, height: r.height, createdAt: r.created_at, updatedAt: r.updated_at };
  }

  private slides(presentationId: string, firstOnly = false): Slide[] {
    const rows = this.db.all<SlideRow>(`SELECT * FROM slides WHERE presentation_id = ? ORDER BY position ${firstOnly ? 'LIMIT 1' : ''}`, presentationId);
    const elements = groupBy(
      firstOnly && rows[0]
        ? this.db.all<{ slide_id: string; data: string }>('SELECT slide_id, data FROM slide_elements WHERE presentation_id = ? AND slide_id = ? ORDER BY position', presentationId, rows[0].id)
        : this.db.all<{ slide_id: string; data: string }>('SELECT slide_id, data FROM slide_elements WHERE presentation_id = ? ORDER BY slide_id, position', presentationId),
      (e) => e.slide_id);
    return rows.map((r) => ({
      id: r.id, label: r.label, background: backgroundSchema.parse(JSON.parse(r.background)), transition: transitionSchema.parse(JSON.parse(r.transition)),
      autoAdvanceSec: r.auto_advance_sec, notes: r.notes, elements: (elements.get(r.id) ?? []).map((e) => elementSchema.parse(JSON.parse(e.data))),
    }));
  }
}

export function blankPresentation(patch: Partial<Presentation> & Pick<Presentation, 'name' | 'kind'>): Presentation {
  return { id: uid(), themeId: null, songId: null, width: 1920, height: 1080, slides: [], createdAt: nowIso(), updatedAt: nowIso(), ...patch };
}

export function withNewIds(p: Presentation): Presentation {
  return { ...p, id: uid(), slides: p.slides.map((s) => ({ ...s, id: uid(), elements: s.elements.map((e) => ({ ...e, id: uid() })) })) };
}
