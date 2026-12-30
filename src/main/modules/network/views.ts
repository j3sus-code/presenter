import type { LiveState } from '../../../shared/live';
import type { Slide } from '../../../shared/model';
import type { LowerThirdLook, LowerThirdView, NetworkRole, NetworkView, RemoteView, SlideWords, SpeakerView } from '../../../shared/network';

const OTHER = new Set(['translation', 'reference', 'label', 'logo']);

/** The words of a slide by what they are. Titles come first; file names and notes are never among them. */
export function wordsOf(slide: Slide): SlideWords {
  const texts = slide.elements.flatMap((e) => (e.type === 'text' && e.text.trim() ? [{ role: e.role, text: e.text.trim() }] : []));
  const of = (keep: (role: string) => boolean) => texts.filter((x) => keep(x.role)).map((x) => x.text).join('\n');
  const text = [of((r) => r === 'title'), of((r) => r !== 'title' && !OTHER.has(r))].filter(Boolean).join('\n');
  return { label: slide.label, text, translation: of((r) => r === 'translation'), reference: of((r) => r === 'reference') };
}

export interface ViewInput { state: LiveState; /** Changes with every show that goes on air and every update of one. */ show: string | null; look: LowerThirdLook }

/** What a page of this role may know, and nothing else. `known` is the show whose slides the page already has. */
export function viewFor(role: NetworkRole, { state: s, show, look }: ViewInput, known: string | null = null): NetworkView {
  const slides = s.playlist?.slides ?? [];
  const at = slides[s.index];
  if (role === 'lowerThird') {
    const covered = !s.live || s.screen !== 'slides' || s.countdown?.mode === 'full';
    const words = at && !covered ? wordsOf(at) : null;
    return { role, look, words: words?.text ? { label: '', text: words.text, translation: look.showTranslation ? words.translation : '', reference: look.showReference ? words.reference : '' } : null } satisfies LowerThirdView;
  }
  const base = { show, title: s.playlist?.title ?? '', live: s.live, screen: s.screen, index: s.index, count: slides.length,
    unseen: !s.output.open || s.output.health !== 'ok' ? 'window' as const : s.countdown?.mode === 'full' && s.screen !== 'black' && s.screen !== 'logo' ? 'countdown' as const : null,
  };
  const groups = s.playlist?.groups ?? [];
  if (role === 'speaker') {
    const n = groups.findIndex((g) => s.index >= g.start && s.index < g.start + g.count);
    const next = slides[s.index + 1];
    return {
      ...base, role, current: at ? wordsOf(at) : null, next: next ? wordsOf(next) : null, notes: at?.notes ?? '',
      item: groups[n]?.title ?? '', nextItem: groups[n + 1]?.title ?? '', stageTimer: s.stageTimer,
    } satisfies SpeakerView;
  }
  return {
    ...base, role, stageTimer: s.stageTimer, message: s.message?.text ?? null,
    countdown: s.countdown && { id: s.countdown.id, label: s.countdown.label, endsAt: s.countdown.endsAt, remainingMs: s.countdown.remainingMs, durationMs: s.countdown.durationMs },
    slides: show !== null && show === known ? null : groups.flatMap((g) => slides.slice(g.start, g.start + g.count).map((x) => ({ ...wordsOf(x), group: g.title, hasClip: x.elements.some((e) => e.type === 'video') }))),
  } satisfies RemoteView;
}
