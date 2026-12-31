import type { DisplayInfo, OutputStatus } from '../../shared/live';
import { CLOSED_OUTPUT } from './live';
import { t } from '../../shared/i18n';

export interface Rect { x: number; y: number; width: number; height: number }
export interface RawDisplay { id: number; label: string; bounds: Rect; workArea: Rect; scaleFactor: number }
export interface ScreenLike { all(): RawDisplay[]; primaryId(): number; /** The display showing the operator's window. */ operatorId(): number }

/** The audience window, as far as this module needs to know it. */
export interface OutputHost {
  readonly isOpen: boolean;
  open(bounds: Rect, fullscreen: boolean): void;
  place(bounds: Rect, fullscreen: boolean): void;
  hide(): void;
  close(): void;
  reload(): void;
}

const CRASH_LIMIT = 3;
const CRASH_WINDOW_MS = 30_000;
const WINDOWED = { width: 960, height: 540 };

const px = (d: RawDisplay) => ({ width: Math.round(d.bounds.width * d.scaleFactor), height: Math.round(d.bounds.height * d.scaleFactor) });

/** Stable names for displays: ids change between boots. Identical screens are numbered from the left. */
export function displayKeys(displays: RawDisplay[]): Map<number, string> {
  const keys = new Map<number, string>();
  const used = new Map<string, number>();
  for (const d of [...displays].sort((a, b) => a.bounds.x - b.bounds.x || a.bounds.y - b.bounds.y)) {
    const { width, height } = px(d);
    const base = `${d.label}|${width}x${height}`;
    const n = (used.get(base) ?? 0) + 1;
    used.set(base, n);
    keys.set(d.id, n === 1 ? base : `${base}#${n}`);
  }
  return keys;
}

/** Decides where the audience window goes and reacts to screens coming, going and changing. */
export class DisplayManager {
  private status: OutputStatus = CLOSED_OUTPUT;
  private currentId: number | null = null;
  private currentKey: string | null = null;
  /** Set while the audience display is unplugged: the displays that were left, which must not be taken over. */
  private lost: { keys: (string | null)[]; label: string; others: Set<number> } | null = null;
  private wantFullscreen: boolean | null = null;
  private crashes: number[] = [];

  constructor(private readonly d: {
    screen: ScreenLike; host: OutputHost; now(): number;
    rememberedKey(): string | null; remember(key: string): void;
    onStatus(s: OutputStatus): void; onDisplays(d: DisplayInfo[]): void;
  }) {}

  list(): DisplayInfo[] {
    const displays = this.d.screen.all();
    const keys = displayKeys(displays);
    const primary = this.d.screen.primaryId();
    const selected = this.choose(displays)?.id;
    return displays.map((d, i) => ({ id: d.id, key: keys.get(d.id)!, label: d.label || t('Display {n}', { n: i + 1 }), ...px(d), scaleFactor: d.scaleFactor, primary: d.id === primary, selected: d.id === selected }));
  }

  select(key: string): DisplayInfo[] {
    const displays = this.d.screen.all();
    const target = displays.find((d) => displayKeys(displays).get(d.id) === key);
    if (target) {
      this.d.remember(key);
      this.lost = null;
      this.wantFullscreen = null;
      if (this.d.host.isOpen) this.show(target);
    }
    this.d.onDisplays(this.list());
    return this.list();
  }

  open(): void {
    const target = this.choose(this.d.screen.all());
    if (!target) return;
    if (this.d.host.isOpen && !this.lost && this.currentId === target.id && this.status.health === 'ok') return;
    this.lost = null;
    this.crashes = [];
    // After repeated crashes only a new window gives a clean renderer.
    if (this.status.health === 'failed') { this.d.host.close(); this.report(CLOSED_OUTPUT); }
    this.show(target);
  }

  close(): void {
    this.lost = null;
    this.currentId = null;
    this.wantFullscreen = null;
    this.d.host.close();
    this.report(CLOSED_OUTPUT);
  }

  setFullscreen(on: boolean): void {
    const target = this.d.screen.all().find((d) => d.id === this.currentId);
    if (!target || !this.d.host.isOpen) return;
    this.wantFullscreen = on;
    this.show(target);
  }

  /** The window was closed by the person at the computer, not by us. */
  windowClosed(showing: boolean): void {
    this.currentId = null;
    this.lost = null;
    this.wantFullscreen = null;
    this.report({ ...CLOSED_OUTPUT, message: showing ? t('The audience window was closed. Open the audience window to show it again.') : null });
  }

  displaysChanged(): void {
    const displays = this.d.screen.all();
    const keys = displayKeys(displays);
    if (this.lost) {
      const { keys: wanted, label, others } = this.lost;
      const fresh = displays.filter((d) => !others.has(d.id));
      const back = fresh.find((d) => wanted.includes(keys.get(d.id)!)) ?? fresh.find((d) => d.label !== '' && d.label === label);
      if (back) { this.lost = null; this.show(back); }
      else this.lost.others = new Set([...others].filter((id) => displays.some((d) => d.id === id)));
    } else if (this.currentId !== null) {
      const current = displays.find((d) => d.id === this.currentId);
      if (current) {
        // Same screen in a new resolution: it keeps its role under its new name.
        const key = keys.get(current.id)!;
        if (key !== this.currentKey && this.d.rememberedKey() === this.currentKey) this.d.remember(key);
        this.show(current);
      } else this.lose(displays);
    }
    this.d.onDisplays(this.list());
  }

  /** The audience renderer died or hung. */
  crashed(): void {
    const now = this.d.now();
    this.crashes = [...this.crashes.filter((t) => now - t < CRASH_WINDOW_MS), now];
    if (this.crashes.length >= CRASH_LIMIT) {
      this.report({ ...this.status, health: 'failed', message: t('The audience window keeps failing. Close the audience window and open it again.') });
      return;
    }
    this.report({ ...this.status, health: 'recovering', message: t('The audience window is restarting.') });
    this.d.host.reload();
  }

  rendererReady(): void {
    if (this.status.health === 'recovering') this.report({ ...this.status, health: 'ok', message: null });
  }

  private choose(displays: RawDisplay[]): RawDisplay | null {
    const keys = displayKeys(displays);
    const remembered = this.d.rememberedKey();
    const primary = this.d.screen.primaryId();
    return displays.find((d) => keys.get(d.id) === remembered) ?? displays.find((d) => d.id !== primary) ?? displays[0] ?? null;
  }

  private show(d: RawDisplay): void {
    // Full screen on the operator's own display would hide the controls, so there it is a window unless asked for.
    const fullscreen = this.wantFullscreen ?? d.id !== this.d.screen.operatorId();
    const area = d.workArea;
    const width = Math.min(WINDOWED.width, area.width);
    const height = Math.min(WINDOWED.height, area.height);
    const bounds = fullscreen ? d.bounds : { x: Math.round(area.x + (area.width - width) / 2), y: Math.round(area.y + (area.height - height) / 2), width, height };
    const moved = this.currentId !== d.id || this.status.fullscreen !== fullscreen;
    this.currentId = d.id;
    this.currentKey = displayKeys(this.d.screen.all()).get(d.id) ?? null;
    // A window the operator has positioned stays where it is when an unrelated screen changes.
    if (!this.d.host.isOpen) this.d.host.open(bounds, fullscreen);
    else if (fullscreen || moved) this.d.host.place(bounds, fullscreen);
    const { health, message } = this.status.open && this.status.health !== 'ok' ? this.status : { health: 'ok' as const, message: null };
    this.report({ open: true, health, fullscreen, displayId: d.id, displayLabel: d.label || null, ...px(d), message, disconnected: false });
  }

  private lose(displays: RawDisplay[]): void {
    const label = this.status.displayLabel ?? '';
    this.lost = { keys: [this.currentKey, this.d.rememberedKey()], label, others: new Set(displays.map((d) => d.id)) };
    this.currentId = null;
    this.d.host.hide();
    this.report({ ...CLOSED_OUTPUT, disconnected: true, message: label
      ? t('{display} was disconnected. The audience window will return when it is reconnected.', { display: label })
      : t('The audience display was disconnected. The audience window will return when it is reconnected.') });
  }

  private report(s: OutputStatus): void { this.status = s; this.d.onStatus(s); }
}
