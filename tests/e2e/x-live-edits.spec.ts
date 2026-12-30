/** Exploratory findings kept as tests: an impatient volunteer, five minutes before the service. */
import { expect, test } from './support/app';
import { confirmDialog, goTo, liveStatus, moreActions, newPresentation, newSong, openSong, presentSong, retype, saved, saveSong, tap, thumb, thumbs } from './support/ui';

test('X2 deleting the song, then the presentation, that is on air leaves the audience alone', async ({ chancel }) => {
  const { op } = chancel;
  await presentSong(op);
  const out = await chancel.audience();
  await openSong(op, 'Amazing Grace');
  await moreActions(op, 'Amazing Grace', 'Delete song…');
  await op.getByTestId('confirm-ok').click();
  await expect(op.getByTestId('song-row')).toHaveCount(2);
  await out.shows('Amazing grace!');
  await tap(op, 'next');
  await out.shows('I once was lost');
  await liveStatus(op).click();
  await expect(thumb(op, 1)).toHaveAttribute('data-live', 'true');

  await newPresentation(op, 'Doomed');
  await op.getByTestId('mode-grid').click();
  await op.keyboard.press('Control+D');
  await saved(op);
  await thumb(op, 0).dblclick();
  await out.shows('Doomed');
  await goTo(op, 'presentations');
  await moreActions(op, 'Doomed', 'Delete…');
  await op.getByTestId('confirm-ok').click();
  await expect(op.getByTestId('presentation-card')).toHaveCount(0);
  await out.shows('Doomed');
  await tap(op, 'next');
  await expect(liveStatus(op)).toContainText('Slide 2 of 2');
  await liveStatus(op).click();
  await expect(thumb(op, 1)).toHaveAttribute('data-live', 'true');
});

test('X3 adding slides before the one on air and deleting it: "Update live" never jumps to a stranger', async ({ chancel }) => {
  const { op } = chancel;
  await newPresentation(op, 'Moving');
  for (const t of ['Second', 'Third']) { await op.getByTestId('slide-add').click(); await retype(op, 'empty', t); }
  await op.getByTestId('live-go').click();
  const out = await chancel.audience();
  await out.shows('Third');
  await op.getByTestId('mode-grid').click();
  await thumb(op, 0).click();
  await op.keyboard.press('Control+D');
  await op.keyboard.press('Control+D');
  await expect(thumbs(op)).toHaveCount(5);
  await op.getByTestId('live-update').click();
  await out.shows('Third');
  await expect(liveStatus(op)).toContainText('Slide 5 of 5');
  await test.step('delete the slide on air', async () => {
    await thumb(op, 4).click();
    await op.keyboard.press('Delete');
    await expect(thumbs(op)).toHaveCount(4);
    await out.shows('Third');
    await op.getByTestId('live-update').click();
    await out.shows('Second');
    await expect(liveStatus(op)).toContainText('Slide 4 of 4');
  });
});

test('X13 "Present now" on an edited announcement or song goes live without another question', async ({ chancel }) => {
  const { op } = chancel;
  // A race between saving and redrawing. Holding back the drawing by 40 ms, as a busy computer may, settles its order.
  await op.evaluate(() => {
    const post = MessagePort.prototype.postMessage;
    MessagePort.prototype.postMessage = function (this: MessagePort, ...args: unknown[]) { setTimeout(() => Reflect.apply(post, this, args), 40); } as typeof post;
  });
  const goesLive = async () => {
    await expect(op.getByTestId('page-workspace').or(confirmDialog(op)).first()).toBeVisible();
    expect(await confirmDialog(op).count(), 'questions asked after "Present now"').toBe(0);
    await expect(op.getByTestId('page-workspace')).toBeVisible();
  };
  await goTo(op, 'announcements');
  await op.getByTestId('announcement-new').click();
  await op.getByTestId('announcement-title').fill('Lunch today');
  await op.getByTestId('announcement-save').click();
  await expect(op.getByTestId('announcement-save')).toHaveText('Saved');
  await op.getByTestId('announcement-body').fill('In the hall');
  await op.getByTestId('announcement-present').click();
  await goesLive();
  await (await chancel.audience()).shows('In the hall');
  for (let i = 0; i < 4; i++) {
    await openSong(op, 'Amazing Grace');
    await op.getByLabel('Lyrics of Verse 1').fill(`Corrected ${i}`);
    await op.getByTestId('song-present').click();
    await goesLive();
  }
});

const PATCHWORK = 'Verse 1\nOne one\n\nVerse 2\nTwo twoo\n\nVerse 3\nThree three';
test('X14 a song corrected on air keeps its place even when words were added before it', async ({ chancel }) => {
  const { op } = chancel;
  await newSong(op, 'Patchwork', PATCHWORK);
  await op.getByTestId('song-present').click();
  const out = await chancel.audience();
  await tap(op, 'next');
  await out.shows('Two twoo');
  await openSong(op, 'Patchwork');
  await op.getByLabel('Lyrics of Verse 1').fill('Zero zero\n\nOne one');
  await op.getByLabel('Lyrics of Verse 2').fill('Two two');
  await op.getByTestId('song-save').click();
  await op.getByTestId('live-update').click();
  await out.shows('Two two');
});

test('X15 the same correction inside a running service does keep its place', async ({ chancel }) => {
  const { op } = chancel;
  await newSong(op, 'Patchwork', PATCHWORK);
  await goTo(op, 'services');
  await op.getByTestId('service-new').click();
  await op.getByRole('dialog').getByLabel('Start from').selectOption({ label: 'An empty service' });
  await op.getByTestId('new-service-create').click();
  await op.getByTestId('service-add-song').click();
  await op.getByTestId('list-pick').filter({ hasText: 'Patchwork' }).click();
  await saved(op);
  await op.getByTestId('service-start').click();
  await op.getByTestId('live-go').click();
  const out = await chancel.audience();
  await tap(op, 'next');
  await out.shows('Two twoo');
  await openSong(op, 'Patchwork');
  await op.getByLabel('Lyrics of Verse 1').fill('Zero zero\n\nOne one');
  await op.getByLabel('Lyrics of Verse 2').fill('Two two');
  await op.getByTestId('song-save').click();
  await op.getByTestId('live-update').click();
  await out.shows('Two two');
  await expect(liveStatus(op)).toContainText('Slide 3 of 4');
});

// BUG-208: the button keeps offering the version from before the last save for about a third of a second.
test.fail('X23 "Update live" pressed right after the second correction sends the second correction', async ({ chancel }) => {
  const { op } = chancel;
  await presentSong(op);
  const out = await chancel.audience();
  await openSong(op, 'Amazing Grace');
  const words = op.getByLabel('Lyrics of Verse 1');
  await words.fill('First correction');
  await saveSong(op);
  await expect(op.getByTestId('live-update')).toBeVisible();
  await words.fill('Second correction');
  await saveSong(op);
  await op.getByTestId('live-update').click();
  await out.shows('Second correction');
});
