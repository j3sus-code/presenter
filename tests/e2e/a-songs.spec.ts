import { expect, test } from './support/app';
import { dialog, goTo, liveStatus, newSong, openPresentation, openSong, press, saveSong, tap, thumbs } from './support/ui';

const LYRICS = `Verse 1
Morning light on the hills
Every valley sings
Every river answers
Praise to the King

Chorus
Sing, sing, sing
All the earth will sing

[Bridge]
Higher than the mountains`;

test.describe('A. Songs', () => {
  test('A1 create by pasting lyrics, edit, reorder, save, reopen after restart, find by lyric', async ({ chancel }) => {
    const { op } = chancel;
    await goTo(op, 'songs');
    await op.getByTestId('song-new').click();
    await op.getByTestId('song-title').fill('Hills of Morning');
    await op.getByTestId('song-paste').click();
    await op.getByTestId('paste-text').fill(LYRICS);
    // The dialog shows what was recognised before anything is replaced.
    await expect(op.getByLabel('Sections found')).toContainText('Bridge');
    await op.getByTestId('paste-use').click();
    const names = op.getByLabel('Section name');
    await expect(names).toHaveCount(3);
    const order = () => names.evaluateAll((all) => all.map((e) => (e as HTMLInputElement).value));
    expect(await order()).toEqual(['Verse 1', 'Chorus', 'Bridge']);

    await test.step('type into a section', async () => {
      const chorus = op.getByLabel('Lyrics of Chorus');
      await chorus.click();
      await op.keyboard.press('Control+End');
      await op.keyboard.type('\nBless His holy name');
      await expect(chorus).toHaveValue('Sing, sing, sing\nAll the earth will sing\nBless His holy name');
    });
    await test.step('move the bridge above the chorus by keyboard drag', async () => {
      await op.getByRole('button', { name: 'Move Bridge' }).focus();
      await op.keyboard.press('Space');
      const top = async (n: number) => (await op.getByTestId('song-section').nth(n).boundingBox())!.y;
      const [chorusAt, bridgeAt] = [await top(1), await top(2)];
      // The arrow counts only once the card has been lifted, and one press moves it one place.
      await expect(op.locator('[aria-live]').filter({ hasText: /picked up|was moved over/i })).not.toHaveCount(0);
      await op.keyboard.press('ArrowUp');
      await expect.poll(() => top(2)).toBeLessThan(bridgeAt);
      await expect.poll(() => top(1)).toBeGreaterThan(chorusAt);
      await op.keyboard.press('Space');
      await expect.poll(order).toEqual(['Verse 1', 'Bridge', 'Chorus']);
    });
    await test.step('slides follow: 4 lines at 2 per slide, a bridge, 3 chorus lines as 2 + 1', async () => {
      const slides = op.getByTestId('song-slides').getByRole('listitem');
      await expect(slides).toHaveCount(5);
      await expect(slides.nth(0)).toContainText('Morning light on the hills\nEvery valley sings');
      await expect(slides.nth(2)).toContainText('Higher than the mountains');
      await expect(slides.nth(4)).toContainText('Bless His holy name');
    });
    await saveSong(op);

    await chancel.restart();
    const again = chancel.op;
    await goTo(again, 'songs');
    // A word from the lyrics, not the title.
    await again.getByTestId('song-search').fill('higher than');
    await expect(again.getByTestId('song-row')).toHaveCount(1);
    await again.getByTestId('song-row').click();
    await expect(again.getByTestId('song-title')).toHaveValue('Hills of Morning');
    await expect(again.getByLabel('Section name')).toHaveCount(3);
    await expect(again.getByLabel('Section name').nth(1)).toHaveValue('Bridge');
    await expect(again.getByLabel('Lyrics of Chorus')).toHaveValue(/Bless His holy name$/);
  });

  test('A2 generate a presentation, reopen it, present, advance and go back on the audience window', async ({ chancel }) => {
    const { op } = chancel;
    await newSong(op, 'Hills of Morning', LYRICS);
    await op.getByTestId('song-create-presentation').click();
    await expect(op.getByLabel('Presentation name')).toHaveValue('Hills of Morning');
    await expect(thumbs(op)).toHaveCount(4);
    await openPresentation(op, 'Hills of Morning');
    await op.getByTestId('live-go').click();
    const out = await chancel.audience();
    await out.shows('Morning light on the hills\nEvery valley sings');
    await tap(op, 'next');
    await out.shows('Every river answers\nPraise to the King');
    await press(op, 'ArrowRight');
    await out.shows('Sing, sing, sing');
    await expect(liveStatus(op)).toContainText('Slide 3 of 4');
    await press(op, 'ArrowLeft');
    await out.shows('Every river answers');
    await expect(out.slide).not.toContainText('Morning light');
  });

  test('A3 Mongolian Cyrillic with Ө and Ү: typed, searched in any case, projected unchanged', async ({ chancel }) => {
    const { op } = chancel;
    const first = 'Өглөөний нар мандахад\nҮүрийн гэгээ цацарна';
    await newSong(op, 'Өглөөний магтаал', `${first}\n\nЭзэн минь ээ, Таныг магтъя\nҮргэлж, үүрд мөнхөд`);
    // Letters missing from a font would be measured in another one; the slide must keep every character.
    await op.getByTestId('song-search').fill('ҮҮРИЙН ГЭГЭЭ');
    await expect(op.getByTestId('song-row')).toHaveCount(1);
    await op.getByTestId('song-search').fill('өглөөний');
    await expect(op.getByTestId('song-row')).toHaveCount(1);
    await op.getByTestId('song-present').click();
    const out = await chancel.audience();
    await out.shows(first);
    await press(op, 'PageDown');
    await out.shows('Эзэн минь ээ, Таныг магтъя\nҮргэлж, үүрд мөнхөд');
    expect(await out.page.evaluate(() => document.fonts.check('700 40px "Montserrat"', 'ӨөҮү'))).toBe(true);
    expect(await out.slide.locator('[data-element-id]').first().evaluate((e) => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
  });

  test('A4 favourite, arrangement order, leaving with unsaved changes, delete', async ({ chancel }) => {
    const { op } = chancel;
    await test.step('favourite and filter', async () => {
      await openSong(op, 'Holy, Holy, Holy');
      await op.getByRole('button', { name: 'Add to favourites', exact: true }).click();
      await expect(op.getByRole('button', { name: 'Remove from favourites', exact: true })).toBeVisible();
      await op.getByRole('button', { name: 'Favourites only' }).click();
      await expect(op.getByTestId('song-row')).toHaveCount(1);
      await op.getByRole('button', { name: 'Favourites only' }).click();
    });
    await test.step('an arrangement repeats the chorus', async () => {
      await openSong(op, 'It Is Well with My Soul');
      const count = op.getByTestId('song-slides').getByRole('listitem');
      const plain = await count.count();
      await op.getByRole('group', { name: 'Arrangement', exact: true }).getByRole('button', { name: 'Sung order' }).click();
      await expect.poll(() => count.count()).toBeGreaterThan(plain);
    });
    await test.step('leaving asks first; "Keep editing" stays, "Discard" drops the change', async () => {
      await op.getByTestId('song-title').fill('Changed by accident');
      await op.getByTestId('nav-bible').click();
      await expect(dialog(op).or(op.getByTestId('confirm-dialog'))).toContainText('Save changes to Changed by accident?');
      await op.getByTestId('confirm-cancel').click();
      await expect(op.getByTestId('song-title')).toHaveValue('Changed by accident');
      await op.getByTestId('nav-home').click();
      await op.getByTestId('confirm-alternative').click();
      await openSong(op, 'It Is Well with My Soul');
    });
    await test.step('delete', async () => {
      await op.getByRole('button', { name: 'Actions for It Is Well with My Soul' }).click();
      await op.getByRole('menuitem', { name: 'Delete song…' }).click();
      await op.getByTestId('confirm-ok').click();
      await expect(op.getByTestId('song-row')).toHaveCount(2);
    });
  });
});
