import { mnEngine } from '../../shared/i18n/mn-engine';
import { mnShared } from '../../shared/i18n/mn-shared';
import { uid, type Song, type Service, type ServiceItem, type SongSection } from '../../shared/model';
import { nowIso } from '../core/text';
import type { Services } from './services';
import { blankSong, type Songs } from './songs';
import { t } from '../../shared/i18n';

type Part = [SongSection['kind'], string, string];
/* Texts published before 1890 whose authors died more than a century ago. */
const SONGS: { title: string; author: string; key: string; tempo: number; parts: Part[]; order?: number[] }[] = [
  {
    title: 'Amazing Grace', author: 'John Newton (1779)', key: 'G', tempo: 80,
    parts: [
      ['verse', 'Verse 1', 'Amazing grace! how sweet the sound,\nThat saved a wretch like me!\nI once was lost, but now am found,\nWas blind, but now I see.'],
      ['verse', 'Verse 2', '’Twas grace that taught my heart to fear,\nAnd grace my fears relieved;\nHow precious did that grace appear\nThe hour I first believed!'],
      ['verse', 'Verse 3', 'Through many dangers, toils and snares,\nI have already come;\n’Tis grace hath brought me safe thus far,\nAnd grace will lead me home.'],
      ['verse', 'Verse 4', 'The Lord has promised good to me,\nHis word my hope secures;\nHe will my shield and portion be\nAs long as life endures.'],
    ],
  },
  {
    title: 'Holy, Holy, Holy', author: 'Reginald Heber (1826)', key: 'D', tempo: 92,
    parts: [
      ['verse', 'Verse 1', 'Holy, holy, holy! Lord God Almighty!\nEarly in the morning our song shall rise to Thee;\nHoly, holy, holy, merciful and mighty!\nGod in three Persons, blessed Trinity!'],
      ['verse', 'Verse 2', 'Holy, holy, holy! All the saints adore Thee,\nCasting down their golden crowns around the glassy sea;\nCherubim and seraphim falling down before Thee,\nWhich wert, and art, and evermore shalt be.'],
      ['verse', 'Verse 3', 'Holy, holy, holy! Though the darkness hide Thee,\nThough the eye of sinful man Thy glory may not see,\nOnly Thou art holy; there is none beside Thee,\nPerfect in power, in love, and purity.'],
      ['verse', 'Verse 4', 'Holy, holy, holy! Lord God Almighty!\nAll Thy works shall praise Thy name, in earth, and sky, and sea;\nHoly, holy, holy; merciful and mighty!\nGod in three Persons, blessed Trinity!'],
    ],
  },
  {
    title: 'It Is Well with My Soul', author: 'Horatio G. Spafford (1873)', key: 'C', tempo: 76, order: [0, 1, 2, 1, 3, 1],
    parts: [
      ['verse', 'Verse 1', 'When peace, like a river, attendeth my way,\nWhen sorrows like sea billows roll;\nWhatever my lot, Thou hast taught me to say,\nIt is well, it is well with my soul.'],
      ['chorus', 'Chorus', 'It is well with my soul,\nIt is well, it is well with my soul.'],
      ['verse', 'Verse 2', 'Though Satan should buffet, though trials should come,\nLet this blest assurance control,\nThat Christ hath regarded my helpless estate,\nAnd hath shed His own blood for my soul.'],
      ['verse', 'Verse 3', 'And Lord, haste the day when my faith shall be sight,\nThe clouds be rolled back as a scroll;\nThe trump shall resound, and the Lord shall descend,\nEven so, it is well with my soul.'],
    ],
  },
];

const segments = (): [ServiceItem['segment'], string, number][] => [
  ['opening', t('Opening'), 2], ['welcome', t('Welcome'), 5], ['opening-prayer', t('Opening prayer'), 5], ['worship', t('Worship'), 25], ['scripture', t('Scripture reading'), 5],
  ['announcements', t('Announcements'), 5], ['sermon', t('Sermon'), 35], ['closing-prayer', t('Closing prayer'), 5], ['benediction', t('Benediction'), 3],
];

const wordsOf = (s: Pick<Song, 'title' | 'author' | 'copyright' | 'sections'>): string => JSON.stringify([s.title, s.author, s.copyright, ...s.sections.map((x) => [x.kind, x.label, x.text, x.translation])]);
/** A song that came with Graceland and was never edited. Every computer has its own, so they are not shared. */
export function isSample(song: Song): boolean {
  return SONGS.some((s) => s.title === song.title && s.key === song.key && s.tempo === song.tempo && song.category === 'Hymn' && !song.ccli && song.themeId === null && JSON.stringify(song.arrangements.map((a) => a.sectionIds.map((id) => song.sections.findIndex((x) => x.id === id)))) === JSON.stringify(s.order ? [s.order] : [])
    && wordsOf(song) === wordsOf({ title: s.title, author: s.author, copyright: 'Public domain', sections: s.parts.map(([kind, label, text]) => ({ id: '', kind, label, text, translation: '' })) }));
}
const DEFAULT_NAMES = new Set(['Sunday service', 'Opening', 'Welcome', 'Opening prayer', 'Worship', 'Scripture reading', 'Announcements', 'Sermon', 'Closing prayer', 'Benediction'].flatMap((n) => [n, mnEngine[n] ?? mnShared[n] ?? n]));
/** The service template that came with Graceland, never edited, in any language it can have been made in. */
export function isSampleTemplate(s: Service): boolean {
  return s.isTemplate && !s.notes && DEFAULT_NAMES.has(s.name) && s.items.map((i) => `${i.segment}:${i.durationSec}`).join() === segments().map(([segment, , minutes]) => `${segment}:${minutes * 60}`).join()
    && s.items.every((i) => !i.notes && !i.music && DEFAULT_NAMES.has(i.title) && (i.type === 'segment' ? i.showTitle : i.type === 'announcement' && i.announcementId === null));
}

/** Something to start from, in the language of the moment. Called once, for a library that has just been created. */
export function seedLibrary(songs: Songs, services: Services): void {
  for (const s of SONGS) {
    const sections = s.parts.map(([kind, label, text]) => ({ id: uid(), kind, label, text, translation: '' }));
    songs.save(blankSong({ title: s.title, author: s.author, copyright: 'Public domain', key: s.key, tempo: s.tempo, category: 'Hymn', sections, arrangements: s.order ? [{ id: uid(), name: t('Sung order'), sectionIds: s.order.map((i) => sections[i]!.id) }] : [] }));
  }
  const template: Service = {
    id: uid(), name: t('Sunday service'), date: null, isTemplate: true, notes: '', createdAt: nowIso(), updatedAt: nowIso(),
    items: segments().map(([segment, title, minutes]) => (segment === 'announcements'
      ? { type: 'announcement', id: uid(), title, segment, durationSec: minutes * 60, notes: '', music: null, announcementId: null }
      : { type: 'segment', id: uid(), title, segment, durationSec: minutes * 60, notes: '', music: null, showTitle: true })),
  };
  services.save(template);
}
