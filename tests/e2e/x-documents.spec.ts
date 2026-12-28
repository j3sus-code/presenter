/** Exploratory findings kept as tests: an impatient volunteer, five minutes before the service. */
import { expect, test } from './support/app';
import { confirmDialog, goTo, newPresentation, newSong, openPresentation, openSong, press, retype, saved, thumb, thumbs } from './support/ui';

test('X4 leaving the page or closing the app straight after typing loses nothing', async ({ chancel }) => {
  let { op } = chancel;
  await newPresentation(op, 'Hurry');
  await retype(op, 'Hurry', 'Typed and gone');
  await op.getByTestId('nav-songs').click();
  await goTo(op, 'presentations');
  await openPresentation(op, 'Hurry');
  await op.getByTestId('mode-edit').click();
  await op.getByTestId('canvas-element').first().dblclick();
  await op.keyboard.press('Control+A');
  await op.keyboard.insertText('Last words');
  // The window's own close button, with the cursor still in the text.
  const gone = new Promise<void>((done) => chancel.app.process().once('exit', () => done()));
  await chancel.closeWindow('operator.html');
  await gone;
  await chancel.start();
  op = chancel.op;
  await openPresentation(op, 'Hurry');
  await op.getByTestId('live-go').click();
  await (await chancel.audience()).shows('Last words');
});

test('X5 closing the app with an unsaved song asks; "Save" saves it', async ({ chancel }) => {
  const { op } = chancel;
  await goTo(op, 'songs');
  await op.getByTestId('song-new').click();
  await op.getByTestId('song-title').fill('Half written');
  await op.getByTestId('section-text').fill('Only one line');
  await chancel.closeWindow('operator.html');
  await expect(confirmDialog(op)).toContainText('Save changes to Half written?');
  await op.getByTestId('confirm-cancel').click();
  await expect(op.getByTestId('song-title')).toHaveValue('Half written');
  const gone = new Promise<void>((done) => chancel.app.process().once('exit', () => done()));
  await chancel.closeWindow('operator.html');
  await op.getByTestId('confirm-ok').click();
  await gone;
  await chancel.start();
  await openSong(chancel.op, 'Half written');
  await expect(chancel.op.getByTestId('section-text')).toHaveValue('Only one line');
});

test('X6 a 200-slide presentation opens, steps and jumps without delay', async ({ chancel }) => {
  const { op } = chancel;
  await newSong(op, 'Marathon', Array.from({ length: 200 }, (_, i) => `Line number ${i + 1}`).join('\n\n').replace(/^/, 'Verse 1\n'));
  await op.getByTestId('song-create-presentation').click();
  await expect(thumbs(op)).toHaveCount(200);
  await op.getByTestId('live-go').click();
  const out = await chancel.audience();
  await out.shows('Line number 1');
  await thumb(op, 0).focus();
  await op.keyboard.press('End');
  await op.keyboard.press('Enter');
  await out.shows('Line number 200');
  await press(op, 'ArrowLeft');
  await out.shows('Line number 199');
  const took = await op.evaluate(async () => {
    const t = performance.now();
    await window.chancel.live.command({ type: 'select', index: 99 });
    return performance.now() - t;
  });
  await out.shows('Line number 100');
  expect(took).toBeLessThan(500);
  await op.keyboard.press('Control+A');
  await op.keyboard.press('Control+D');
  await expect(thumbs(op)).toHaveCount(400);
  await saved(op);
});

test('X9 a double click on a "create" button makes one document', async ({ chancel }) => {
  test.fail(true, 'BUG-003: the create handlers have no in-flight guard, so a double click makes two documents');
  const { op } = chancel;
  await goTo(op, 'presentations');
  await op.getByTestId('presentation-new').click();
  await op.getByTestId('new-presentation-name').fill('Once');
  await op.getByTestId('new-presentation-create').dblclick();
  await expect(op.getByTestId('canvas')).toBeVisible();
  await goTo(op, 'services');
  await op.getByTestId('service-new').click();
  await op.getByTestId('new-service-create').dblclick();
  await expect(op.getByTestId('service-item')).not.toHaveCount(0);
  await openSong(op, 'Amazing Grace');
  await op.getByTestId('song-create-presentation').dblclick();
  await expect(op.getByLabel('Presentation name')).toHaveValue('Amazing Grace');
  const made = await op.evaluate(async () => ({
    presentations: (await window.chancel.presentations.list({})).map((p) => p.name).sort(),
    services: (await window.chancel.services.list()).filter((s) => !s.isTemplate).map((s) => s.name),
  }));
  expect(made).toEqual({ presentations: ['Amazing Grace', 'Once'], services: ['Sunday service'] });
});
