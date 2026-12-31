import { expect, test } from './support/app';
import { goTo, liveStatus, lookUp, openBible, press, retype, saved, thumb, thumbs } from './support/ui';

test.describe('B. Bible', () => {
  test('B1 translation, book, chapter and verses by mouse; slides name the translation; both translations present', async ({ Graceland }) => {
    const { op } = Graceland;
    await openBible(op);
    await op.getByTestId('bible-translation').selectOption({ label: 'King James Version (1769) (KJV)' });
    await op.getByTestId('bible-book').filter({ hasText: /^Psalms$/ }).click();
    await op.getByRole('button', { name: 'Chapter 23', exact: true }).click();
    const verse = (n: number) => op.locator(`[data-testid="bible-verse"][data-verse="${n}"]`);
    await expect(verse(1)).toContainText('The LORD is my shepherd; I shall not want.');
    await verse(1).click();
    await verse(3).click({ modifiers: ['Shift'] });
    await expect(op.getByRole('heading', { name: 'Psalm 23:1–3' })).toBeVisible();
    await verse(6).click({ modifiers: ['Control'] });
    await expect(op.getByRole('heading', { name: 'Psalm 23:1–3, 6' })).toBeVisible();
    await op.getByTestId('bible-present').click();
    const out = await Graceland.audience();
    await out.shows('1 The LORD is my shepherd; I shall not want.');
    await out.shows('Psalm 23:1–2 (KJV)');
    await press(op, 'ArrowRight');
    await out.shows('Psalm 23:3, 6 (KJV)');

    await test.step('the same passage in the World English Bible', async () => {
      await goTo(op, 'bible');
      await op.getByTestId('bible-translation').selectOption({ label: 'World English Bible (WEB)' });
      await expect(verse(1)).toContainText(/Yahweh is my shepherd/);
      await expect(op.getByTestId('bible-slides')).toContainText('Yahweh is my shepherd');
      await op.getByTestId('bible-present').click();
      await out.shows('Yahweh is my shepherd');
      await out.shows('(WEB)');
    });
  });

  test('B2 quick reference: ranges, abbreviations, numbered books, and references that do not exist', async ({ Graceland }) => {
    const { op } = Graceland;
    await op.keyboard.press('Control+G');
    await expect(op.getByTestId('bible-reference')).toBeFocused();
    await openBible(op);
    const heading = (name: string) => op.getByRole('heading', { name, exact: true });
    await lookUp(op, 'John 3:16-18');
    await expect(heading('John 3:16–18')).toBeVisible();
    await expect(op.getByTestId('bible-slides').getByRole('listitem')).not.toHaveCount(0);
    await lookUp(op, 'ps 23:1,4-6');
    await expect(heading('Psalm 23:1, 4–6')).toBeVisible();
    await lookUp(op, '1 Cor 13:4-7');
    await expect(heading('1 Corinthians 13:4–7')).toBeVisible();
    await lookUp(op, 'Rom 8:28');
    await expect(heading('Romans 8:28')).toBeVisible();
    for (const bad of ['Hezekiah 3:1', 'John 99:1', 'John 3:', 'nonsense']) {
      await lookUp(op, bad);
      if (bad !== 'John 3:') await expect(op.getByRole('alert')).toHaveText('Not found in this Bible');
    }
  });

  test('B3 a verse number that does not exist is refused, not silently ignored', async ({ Graceland }) => {
    const { op } = Graceland;
    await openBible(op);
    await lookUp(op, 'John 3:99');
    await expect(op.locator('[data-testid="bible-chapter"][aria-current]')).toHaveText('3');
    await expect(op.getByRole('alert')).toHaveText('John 3 has 36 verses');
    await lookUp(op, 'John 3:35-40');
    await expect(op.getByRole('heading', { name: 'John 3:35–36', exact: true })).toBeVisible();
    await expect(op.getByRole('alert')).toHaveText('John 3 has 36 verses');
  });

  test('B4 search words, make a presentation, edit it, present the edit', async ({ Graceland }) => {
    const { op } = Graceland;
    await openBible(op);
    await op.getByTestId('bible-tab-search').click();
    await op.getByTestId('bible-search').fill('valley of the shadow of death');
    await op.getByTestId('bible-hit').filter({ hasText: 'Psalm 23:4' }).click();
    await expect(op.getByRole('heading', { name: 'Psalm 23:4', exact: true })).toBeVisible();
    await op.getByTestId('bible-create-presentation').click();
    await expect(op.getByLabel('Presentation name')).toHaveValue(/Psalm 23:4 \((KJV|WEB)\)/);
    await expect(thumbs(op)).toHaveCount(1);
    await op.getByTestId('mode-edit').click();
    const reference = await op.getByTestId('canvas-element').nth(1).getAttribute('aria-label');
    await retype(op, reference!.replace('Text: ', ''), 'Psalm of David');
    await saved(op);
    await op.getByTestId('live-go').click();
    const out = await Graceland.audience();
    await out.shows('Psalm of David');
    await out.shows(/valley of the shadow of death/);
    await expect(liveStatus(op)).toContainText('On air');
    await op.getByTestId('mode-grid').click();
    await expect(thumb(op, 0)).toHaveAttribute('data-live', 'true');
  });
});
