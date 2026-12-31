import { DisplayManager, displayKeys, type OutputHost, type RawDisplay, type Rect } from '../../src/main/modules/display';
import type { OutputStatus } from '../../src/shared/live';

const display = (id: number, label: string, x: number, width = 1920, height = 1080, scaleFactor = 1): RawDisplay => ({ id, label, bounds: { x, y: 0, width, height }, workArea: { x, y: 0, width, height: height - 40 }, scaleFactor });
const laptop = display(1, 'Laptop', 0, 1440, 900);
const projector = display(2, 'EPSON', 1440);

class FakeHost implements OutputHost {
  isOpen = false; visible = false; bounds: Rect | null = null; fullscreen = false; reloads = 0; opens = 0; places = 0;
  open(b: Rect, f: boolean) { this.isOpen = true; this.opens++; this.place(b, f); }
  place(b: Rect, f: boolean) { this.places++; this.visible = true; this.bounds = b; this.fullscreen = f; }
  hide() { this.visible = false; }
  close() { this.isOpen = false; this.visible = false; }
  reload() { this.reloads++; }
}
function setup(displays: RawDisplay[], remembered: string | null = null, operatorId = 1) {
  const env = { displays, remembered, operatorId, now: 0, status: null as OutputStatus | null, host: new FakeHost() };
  const m = new DisplayManager({
    screen: { all: () => env.displays, primaryId: () => 1, operatorId: () => env.operatorId }, host: env.host, now: () => env.now,
    rememberedKey: () => env.remembered, remember: (k) => { env.remembered = k; }, onStatus: (s) => { env.status = s; }, onDisplays: () => undefined,
  });
  return { env, m, plug: (list: RawDisplay[]) => { env.displays = list; m.displaysChanged(); } };
}

test('identical screens are numbered from the left; size is in physical pixels', () => {
  const keys = displayKeys([display(7, 'DELL', 3000), display(5, 'DELL', 100), display(9, 'Mac', 0, 1440, 900, 2)]);
  expect([keys.get(5), keys.get(7), keys.get(9)]).toEqual(['DELL|1920x1080', 'DELL|1920x1080#2', 'Mac|2880x1800']);
});

describe('choosing a display', () => {
  test('the remembered one, by name rather than id', () => {
    const { m } = setup([laptop, projector, display(77, 'TV', 4000)], 'TV|1920x1080');
    expect(m.list().find((d) => d.selected)?.id).toBe(77);
  });
  test('otherwise the first that is not primary, full screen', () => {
    const { m, env } = setup([laptop, projector], 'Old TV|1x1');
    m.open();
    expect(env.host).toMatchObject({ bounds: projector.bounds, fullscreen: true });
    expect(env.status).toMatchObject({ open: true, displayId: 2, fullscreen: true, message: null });
    expect(env.remembered).toBe('Old TV|1x1');
  });
  test('with a single screen, a movable window that fits', () => {
    const { m, env } = setup([laptop]);
    m.open();
    expect(env.host).toMatchObject({ bounds: { x: 240, y: 160, width: 960, height: 540 }, fullscreen: false });
    m.setFullscreen(true);
    expect(env.host).toMatchObject({ bounds: laptop.bounds, fullscreen: true });
    m.setFullscreen(false);
    expect(env.host.fullscreen).toBe(false);
  });
  test('never full screen over the operator’s own window', () => {
    const { m, env } = setup([laptop, projector], null, 2);
    m.open();
    expect(env.host.fullscreen).toBe(false);
  });
  test('selecting moves an open output at once and is remembered', () => {
    const { m, env } = setup([laptop, projector, display(3, 'TV', 5000)]);
    m.open(); m.select('TV|1920x1080');
    expect(env.host.bounds?.x).toBe(5000);
    expect(env.remembered).toBe('TV|1920x1080');
    expect(m.select('nonsense').filter((d) => d.selected)).toHaveLength(1);
    expect(env.remembered).toBe('TV|1920x1080');
  });
});

describe('unplugging the audience display', () => {
  test('hides the output, never moves it to the operator’s screen, and explains', () => {
    const { m, env, plug } = setup([laptop, projector]);
    m.open(); const places = env.host.places;
    plug([laptop]);
    expect(env.host).toMatchObject({ visible: false, isOpen: true, places });
    expect(env.status).toMatchObject({ open: false, disconnected: true, message: expect.stringContaining('EPSON was disconnected') });
    plug([laptop]);
    expect(env.host.visible).toBe(false);
  });
  test('returns when plugged in again, even with a new id or resolution', () => {
    const { m, env, plug } = setup([laptop, projector]);
    m.open(); plug([laptop]); plug([laptop, display(50, 'EPSON', 1440, 1280, 720)]);
    expect(env.host).toMatchObject({ visible: true, fullscreen: true, bounds: { width: 1280 } });
    expect(env.status).toMatchObject({ open: true, displayId: 50, message: null, disconnected: false });
  });
  test('an identical screen that was there all along is not taken over', () => {
    const [left, right] = [display(2, 'DELL', 1440), display(3, 'DELL', 3360)];
    const { m, env, plug } = setup([laptop, left, right], 'DELL|1920x1080');
    m.open(); expect(env.status?.displayId).toBe(2);
    plug([laptop, right]); plug([laptop, right]);
    expect(env.host.visible).toBe(false);
    plug([laptop, display(9, 'DELL', 1440), right]);
    expect(env.status?.displayId).toBe(9);
  });
  test('opening again by hand uses what is there', () => {
    const { m, env, plug } = setup([laptop, projector]);
    m.open(); plug([laptop]); m.open();
    expect(env.host).toMatchObject({ visible: true, fullscreen: false });
  });
});

test('a resolution change refits the window and keeps the display remembered', () => {
  const { m, env, plug } = setup([laptop, projector], 'EPSON|1920x1080');
  m.open(); plug([laptop, display(2, 'EPSON', 1440, 1024, 768)]);
  expect(env.host.bounds).toMatchObject({ width: 1024, height: 768 });
  expect(env.status).toMatchObject({ width: 1024, height: 768 });
  expect(env.remembered).toBe('EPSON|1024x768');
});
test('an unrelated change neither forgets an absent favourite nor moves the operator’s window', () => {
  const { m, env, plug } = setup([laptop], 'EPSON|1920x1080');
  m.open(); const places = env.host.places;
  plug([laptop, display(8, 'Other', 1440)]);
  expect(env.host.places).toBe(places);
  expect(env.remembered).toBe('EPSON|1920x1080');
});

describe('a failing audience renderer', () => {
  test('is reloaded, then given up on after three crashes in 30 seconds', () => {
    const { m, env } = setup([laptop, projector]);
    m.open(); m.crashed();
    expect(env.status?.health).toBe('recovering');
    m.rendererReady(); expect(env.status).toMatchObject({ health: 'ok', message: null });
    env.now = 10_000; m.crashed(); m.rendererReady();
    env.now = 20_000; m.crashed();
    expect(env.host.reloads).toBe(2);
    expect(env.status?.health).toBe('failed');
    m.displaysChanged(); expect(env.status?.health).toBe('failed');
    m.open();
    expect(env.host.opens).toBe(2);
    expect(env.status?.health).toBe('ok');
  });
  test('crashes far apart do not add up', () => {
    const { m, env } = setup([laptop, projector]);
    m.open();
    for (let i = 0; i < 5; i++) { env.now += 31_000; m.crashed(); m.rendererReady(); }
    expect(env.host.reloads).toBe(5);
    expect(env.status?.health).toBe('ok');
  });
});

test('closing the window by hand is explained only while live', () => {
  const { m, env } = setup([laptop, projector]);
  m.open(); env.host.close(); m.windowClosed(true);
  expect(env.status).toMatchObject({ open: false, message: expect.stringContaining('closed') });
  m.open(); m.windowClosed(false);
  expect(env.status?.message).toBeNull();
});
