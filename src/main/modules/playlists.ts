import { announcementSlide, bibleSlides, localTitle, songSlides, stableSongSlides } from '../../shared/generate';
import type { LiveGroup, Playlist } from '../../shared/live';
import {
  DEFAULT_STAGE, newSlide, newTextElement, uid,
  type Announcement, type BibleOptions, type LyricOptions, type Passage, type Presentation, type Service, type ServiceItem, type Slide, type Song,
} from '../../shared/model';
import { UserError } from '../core/errors';
import { stableId } from '../core/text';
import type { Announcements } from './announcements';
import type { Bible } from './bible';
import type { Media } from './media';
import { blankPresentation, type Presentations } from './presentations';
import type { Services } from './services';
import type { SettingsStore } from './settings';
import type { Songs } from './songs';
import { fitSlide } from './stage';
import type { Themes } from './themes';
import { t, tn } from '../../shared/i18n';

interface Section { title: string; kind: LiveGroup['kind']; slides: Slide[]; width: number; height: number; warnings: string[] }
export interface PlaylistDeps { songs: Songs; bible: Bible; presentations: Presentations; themes: Themes; media: Media; announcements: Announcements; services: Services; settings: SettingsStore; now?: () => Date }

const PRAYERFUL: readonly ServiceItem['segment'][] = ['opening-prayer', 'closing-prayer', 'benediction'];

/** Generated slides get ids derived from their source, so "Update live" can find the current one again. */
function withStableIds(slides: Slide[], key: (slide: Slide, index: number) => string): Slide[] {
  return slides.map((s, i) => {
    const id = stableId(key(s, i));
    return { ...s, id, elements: s.elements.map((e, n) => ({ ...e, id: `${id}-${n}` })) };
  });
}

/** Turns every kind of document into the snapshot that goes live. */
export class Playlists {
  constructor(private readonly d: PlaylistDeps) {}

  song(id: string, arrangementId: string | null): Playlist {
    return this.single('song', id, this.songSection(this.d.songs.get(id), arrangementId));
  }
  bible(p: Passage, o: { themeId: string | null; options: BibleOptions | null }): Playlist {
    return this.single('bible', `${p.translationId}:${p.book}:${p.chapter}:${stableId(p.verses.join(','), ...(p.to ? [p.to.chapter, p.to.verse] : []))}`, this.bibleSection(p, o));
  }
  presentation(id: string): Playlist { return this.single('presentation', id, this.presentationSection(this.d.presentations.get(id))); }
  mediaAsset(id: string): Playlist {
    if (!this.d.media.find(id)) throw new UserError(t('That media file no longer exists.'));
    return this.single('media', id, this.mediaSection(id));
  }
  announcement(id: string | null): Playlist {
    const items = id ? [this.d.announcements.find(id)].filter((a) => !!a) : this.d.announcements.active(this.now());
    if (id && !items.length) throw new UserError(t('That announcement no longer exists.'));
    return this.single('announcement', id ?? 'active', this.announcementSection(items, id ? items[0]!.title : t('Announcements')));
  }

  service(id: string): Playlist {
    const service = this.d.services.get(id);
    const stage = DEFAULT_STAGE;
    const playlist: Playlist = { source: { type: 'service', id }, title: service.name, ...stage, groups: [], slides: [], warnings: [] };
    for (const stored of service.items) {
      const item = { ...stored, title: localTitle(stored.title) };
      const s = this.itemSection(item, service);
      const slides = s.slides.map((slide) => {
        const slideId = stableId(item.id, slide.id);
        return fitSlide({ ...slide, id: slideId, elements: slide.elements.map((e, n) => ({ ...e, id: `${slideId}-${n}` })) }, s, stage);
      });
      playlist.groups.push({ id: item.id, title: item.title, kind: s.kind, segment: item.segment, notes: item.notes, start: playlist.slides.length, count: slides.length, music: item.music });
      playlist.slides.push(...slides);
      s.warnings.push(...this.musicWarnings(item));
      playlist.warnings.push(...s.warnings.map((w) => `${item.title}: ${w}`));
    }
    if (!playlist.groups.length) {
      const blank = this.blank('service', id, 'segment', t('This service has no items yet.'));
      playlist.groups.push({ id, title: service.name, kind: 'segment', segment: null, notes: '', start: 0, count: 1, music: null });
      playlist.slides.push(...blank.slides);
      playlist.warnings.push(...blank.warnings);
    }
    playlist.warnings = playlist.warnings.slice(0, 500).map((w) => w.slice(0, 500));
    return playlist;
  }

  /* ---------- Saved presentations made from songs and passages ---------- */

  createFromSong(id: string, o: { arrangementId: string | null; sectionIds: string[] | null; themeId: string | null; options: LyricOptions | null }): Presentation {
    const song = this.d.songs.get(id);
    const theme = this.d.themes.forUse(o.themeId ?? song.themeId, 'song');
    const slides = songSlides(song, theme, o.options ?? this.d.settings.get().lyrics, o);
    if (!slides.length) throw new UserError(t('This song has no lyrics to put on slides yet.'));
    return this.d.presentations.save(blankPresentation({ name: song.title, kind: 'song', songId: song.id, themeId: theme.id, width: theme.width, height: theme.height, slides }));
  }

  createFromPassage(p: Passage, o: { themeId: string | null; options: BibleOptions | null }): Presentation {
    const options = o.options ?? this.d.settings.get().bible;
    const passage = this.d.bible.resolve(p, { second: options.secondTranslationId });
    const theme = this.d.themes.forUse(o.themeId, 'bible');
    const slides = bibleSlides(passage, theme, options);
    return this.d.presentations.save(blankPresentation({ name: `${passage.reference} (${passage.translationCode})`, kind: 'bible', themeId: theme.id, width: theme.width, height: theme.height, slides }));
  }

  /* ---------- Sections ---------- */

  private itemSection(item: ServiceItem, service: Service): Section {
    const missing = (kind: LiveGroup['kind'], warning: string) => this.blank('missing', item.id, kind, warning);
    switch (item.type) {
      case 'segment': return this.segmentSection(item);
      case 'song': {
        const song = this.d.songs.find(item.songId);
        if (!song) return missing('song', t('the song has been deleted. A blank slide will be shown.'));
        const s = this.songSection(song, item.arrangementId);
        if (item.arrangementId && !song.arrangements.some((a) => a.id === item.arrangementId)) s.warnings.push(t('the chosen arrangement was deleted, so the song is shown in its written order.'));
        return s;
      }
      case 'bible':
        try { return this.bibleSection(item.passage, { themeId: null, options: { ...this.d.settings.get().bible, secondTranslationId: item.secondTranslationId } }, false); } catch (e) {
          if (e instanceof UserError) return this.blank('missing', item.id, 'bible', `${e.message} ${t('A blank slide will be shown.')}`);
          throw e;
        }
      case 'presentation': {
        const p = this.d.presentations.find(item.presentationId);
        return p ? this.presentationSection(p) : missing('presentation', t('the presentation has been deleted. A blank slide will be shown.'));
      }
      case 'media': return this.d.media.find(item.mediaId) ? this.mediaSection(item.mediaId) : missing('media', t('the media file has been deleted. A blank slide will be shown.'));
      case 'announcement': {
        if (item.announcementId === null) return this.announcementSection(this.d.announcements.active(this.now(), service.date), item.title);
        const a = this.d.announcements.find(item.announcementId);
        return a ? this.announcementSection([a], a.title) : missing('announcement', t('the announcement has been deleted. A blank slide will be shown.'));
      }
    }
  }

  private segmentSection(item: Extract<ServiceItem, { type: 'segment' }>): Section {
    const theme = PRAYERFUL.includes(item.segment) ? this.d.themes.get('builtin-prayer') : this.d.themes.forUse(null, 'song');
    const slide = newSlide(theme, item.title);
    if (item.showTitle) slide.elements.push(newTextElement(item.title, theme.title, 'title'));
    return this.section(item.title, 'segment', theme, withStableIds([slide], () => 'segment'), '');
  }

  private songSection(song: Song, arrangementId: string | null): Section {
    const theme = this.d.themes.forUse(song.themeId, 'song');
    const slides = stableSongSlides(song, theme, this.d.settings.get().lyrics, { arrangementId });
    return this.section(song.title, 'song', theme, slides, t('this song has no lyrics yet.'), song.id);
  }

  private bibleSection(p: Passage, o: { themeId: string | null; options: BibleOptions | null }, record = true): Section {
    const options = o.options ?? this.d.settings.get().bible;
    const second = options.secondTranslationId;
    const passage = this.d.bible.resolve(p, { record, second });
    const theme = this.d.themes.forUse(o.themeId, 'bible');
    const slides = bibleSlides(passage, theme, options);
    const s = this.section(`${passage.reference} (${passage.translationCode})`, 'bible', theme, withStableIds(slides, (_, i) => `${p.book}:${p.chapter}:${passage.verses[0]}:${i}`), t('this passage is empty.'));
    if (second && second !== p.translationId && !passage.second) s.warnings.push(t('the second Bible translation is not installed or does not have this passage, so only the first is shown.'));
    return s;
  }

  private presentationSection(p: Presentation): Section {
    return this.section(p.name, 'presentation', p, p.slides, t('this presentation has no slides yet.'), p.id);
  }

  private announcementSection(items: Announcement[], title: string): Section {
    const slides = items.map((a) => {
      const theme = this.d.themes.forUse(a.themeId, 'announcement');
      const usable = a.imageMediaId && !this.d.media.find(a.imageMediaId) ? { ...a, imageMediaId: null } : a;
      return fitSlide(withStableIds([announcementSlide(usable, theme)], () => `announcement:${a.id}`)[0]!, theme, DEFAULT_STAGE);
    });
    return this.section(title, 'announcement', DEFAULT_STAGE, slides, t('no announcements are active on this date.'));
  }

  private mediaSection(id: string): Section {
    const asset = this.d.media.find(id)!;
    const theme = this.d.themes.forUse(null, 'general');
    const slide: Slide = { ...newSlide(theme, asset.name), background: { type: 'solid', color: '#000000' } };
    const base = { id: uid(), rotation: 0, opacity: 1, role: 'content' as const, mediaId: id, x: 0, y: 0, width: theme.width, height: theme.height };
    if (asset.type === 'image') slide.elements.push({ ...base, type: 'image', fit: 'contain', radius: 0 });
    else if (asset.type === 'video') slide.elements.push({ ...base, type: 'video', fit: 'contain', loop: asset.category === 'loop' || asset.category === 'background', muted: false });
    else {
      slide.background = structuredClone(theme.background);
      slide.elements.push(newTextElement(asset.name, theme.title, 'title'), { ...base, type: 'video', fit: 'contain', loop: false, muted: false, width: 1, height: 1, opacity: 0 });
    }
    const s = this.section(asset.name, 'media', theme, withStableIds([slide], () => `media:${id}`), '');
    if (!asset.available) s.warnings.push(t('the file is missing from the media folder. Restore it from a backup or import it again.'));
    return s;
  }

  private blank(kind: string, id: string, groupKind: LiveGroup['kind'], warning: string): Section {
    const slides = withStableIds([{ ...newSlide(null), background: { type: 'solid', color: '#000000' } }], () => `${kind}:${id}`);
    return { title: '', kind: groupKind, slides, ...DEFAULT_STAGE, warnings: [warning] };
  }

  private section(title: string, kind: LiveGroup['kind'], size: { width: number; height: number }, slides: Slide[], emptyWarning: string, id = title): Section {
    if (!slides.length) return { ...this.blank('empty', id, kind, emptyWarning), title };
    return { title, kind, slides, width: size.width, height: size.height, warnings: this.missingMedia(slides) };
  }

  private missingMedia(slides: Slide[]): string[] {
    const ids = new Set(slides.flatMap((s) => [...('mediaId' in s.background ? [s.background.mediaId] : []), ...s.elements.flatMap((e) => ('mediaId' in e ? [e.mediaId] : []))]));
    const lost = [...ids].filter((id) => !this.d.media.find(id)).length;
    return lost ? [tn(lost, 'a picture or video has been deleted from the library.', '{n} pictures or videos have been deleted from the library.')] : [];
  }

  private musicWarnings({ music }: ServiceItem): string[] {
    const lost = music?.action === 'play' ? music.mediaIds.filter((id) => !this.d.media.find(id)?.available).length : 0;
    return lost ? [tn(lost, 'a piece of its background music has been deleted.', '{n} pieces of its background music have been deleted.')] : [];
  }

  private single(type: Playlist['source']['type'], id: string, s: Section): Playlist {
    return {
      source: { type, id }, title: s.title, width: s.width, height: s.height, slides: s.slides,
      groups: [{ id: stableId(type, id), title: s.title, kind: s.kind, segment: null, notes: '', start: 0, count: s.slides.length, music: null }],
      warnings: s.warnings.map((w) => w[0]!.toUpperCase() + w.slice(1)),
    };
  }

  private now(): Date { return this.d.now?.() ?? new Date(); }
}
