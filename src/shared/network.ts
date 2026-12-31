/**
 * What the app's small web server and its pages (phone remote, speaker view, lower third) say to each other.
 * Rules: docs/LOCAL_NETWORK.md. Nothing here ever contains file names, media ids or library contents.
 *
 *   POST /api/pair     PairRequest -> PairReply            (no token; rate limited)
 *   GET  /api/hello    -> Hello                            (no token; nothing private)
 *   GET  /api/events   Authorization: Bearer <token>       text/event-stream, read with fetch():
 *                      event "view" (NetworkView, on every change) and "ping" (every 2 s)
 *   POST /api/command  Authorization: Bearer <token>       RemoteCommand -> 204; role 'remote' only
 *   401 = token unknown or removed: pair again. 409 = the show has changed since; nothing was done.
 */
import { z } from './zod';
import type { LiveScreen, StageTimer, TimerCore } from './live';
import type { Language } from './model';

export const networkRoles = ['remote', 'speaker', 'lowerThird'] as const;
export type NetworkRole = (typeof networkRoles)[number];
export const NETWORK_PAGES: Record<NetworkRole, string> = { remote: '/remote', speaker: '/speaker', lowerThird: '/lower-third' };
export const DEFAULT_PORT = 8317;

export interface Hello { app: 'Graceland'; language: Language; churchName: string }
export const pairRequestSchema = z.object({ code: z.string().regex(/^\d{6}$/), role: z.enum(networkRoles), name: z.string().trim().max(60) });
export type PairRequest = z.infer<typeof pairRequestSchema>;
export interface PairReply { token: string; role: NetworkRole }

/** The words of one slide. `kind` lets a page style Scripture and lyrics apart. */
export interface SlideWords { label: string; text: string; translation: string; reference: string }
interface ViewBase { /** Changes when another show, or an updated one, goes on air. Commands name it. */ show: string | null; title: string; live: boolean; screen: LiveScreen; index: number; count: number;
  /** Why nobody sees the slide although it is on air and uncovered: a countdown fills the screen, or the audience window is not open. "On air" must not be claimed then. */
  unseen: 'countdown' | 'window' | null;
}
export interface RemoteView extends ViewBase {
  role: 'remote';
  /** Sent only when `show` changed since this page's last view; keep the old ones otherwise. */
  slides: (SlideWords & { group: string; hasClip: boolean })[] | null;
  message: string | null; countdown: TimerCore | null; stageTimer: StageTimer | null;
}
export interface SpeakerView extends ViewBase { role: 'speaker'; current: SlideWords | null; next: SlideWords | null; notes: string; item: string; nextItem: string; stageTimer: StageTimer | null }
export interface LowerThirdView { role: 'lowerThird'; /** null while off air, covered, or on a slide without words. */ words: SlideWords | null; look: LowerThirdLook }
export type NetworkView = RemoteView | SpeakerView | LowerThirdView;

export const lowerThirdSchema = z.object({
  fontFamily: z.string().min(1).max(100), /** Pixels at 1080 lines. */ fontSize: z.number().min(24).max(120), align: z.enum(['left', 'center']),
  background: z.enum(['bar', 'shadow']), showTranslation: z.boolean(), showReference: z.boolean(),
});
export type LowerThirdLook = z.infer<typeof lowerThirdSchema>;

const show = z.string().min(1).max(64);
export const remoteCommandSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('next'), show }), z.object({ type: z.literal('previous'), show }),
  z.object({ type: z.literal('select'), show, index: z.number().int().min(0).max(100000) }),
  z.object({ type: z.literal('screen'), show, screen: z.enum(['slides', 'black', 'logo', 'clear']) }),
  z.object({ type: z.literal('sermonTimer'), do: z.enum(['pause', 'resume', 'stop', 'plus', 'minus']) }),
  z.object({ type: z.literal('sermonTimerStart'), minutes: z.number().int().min(1).max(240) }),
]);
export type RemoteCommand = z.infer<typeof remoteCommandSchema>;

export interface NetworkDevice { id: string; name: string; role: NetworkRole; online: boolean; pairedAt: string; lastSeen: string }
export interface NetworkStatus {
  running: boolean; port: number;
  /** http://192.168.1.20:8317 …, best first; empty when this computer is on no network. */
  addresses: string[];
  code: string | null; devices: NetworkDevice[];
  /** Plain words, e.g. "Another program already uses port 8317." */
  problem: string | null;
}
/** A page's address with everything needed to open it once: the pairing code for a phone, a token for OBS. In the fragment, so it is never sent to a server or logged. */
export interface PageLink { url: string; /** PNG data URL */ qr: string }
