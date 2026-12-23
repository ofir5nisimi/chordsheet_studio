import type { Page } from '@playwright/test';
import { expect, line, openSong, pdfItems, test } from './app';

const texts = (app: Page) => app.locator('.block.line').allTextContents();
const pageBox = async (app: Page) => (await app.locator('.page').first().boundingBox())!;

for (const dir of ['rtl', 'ltr'] as const) {
  test(`a click in the empty column starts writing there (${dir})`, async ({ app }) => {
    await openSong(app, { title: 'שיר', settings: { dir }, lines: ['אחת', 'שתיים', 'שלוש'] });
    const page = await pageBox(app);
    const x = page.x + page.width * (dir === 'rtl' ? 0.25 : 0.75);
    // In the middle of the column, not only at its top.
    await app.mouse.click(x, page.y + 500);
    await app.keyboard.type('עמודה שנייה');
    await app.keyboard.press('Enter');
    await app.keyboard.type('ועוד');
    expect(await texts(app)).toEqual(['אחת', 'שתיים', 'שלוש', 'עמודה שנייה', 'ועוד']);
    const [first, second] = [(await line(app, 0).boundingBox())!, (await line(app, 3).boundingBox())!];
    expect(second.y).toBeCloseTo(first.y, 0);
    expect(x).toBeGreaterThan(second.x);
    expect(x).toBeLessThan(second.x + second.width);
    // The first column can still grow without pushing the second one.
    await line(app, 2).click();
    await app.keyboard.press('End');
    await app.waitForTimeout(60);
    await app.keyboard.press('Enter');
    await app.keyboard.type('ארבע');
    expect((await line(app, 4).boundingBox())!.y).toBeCloseTo(first.y, 0);
    const [print] = await pdfItems(await app.pdf({ preferCSSPageSize: true }));
    expect(print.map((i) => i.s).join(' ')).toContain('ועוד');
  });
}

test('the third column can be started while the second is empty, and undo takes it back', async ({ app }) => {
  await openSong(app, { settings: { columns: 3 }, lines: ['אחת'] });
  const page = await pageBox(app);
  await app.mouse.click(page.x + 120, page.y + 400);
  await app.keyboard.type('שלישית');
  const third = (await app.locator('.block.line').last().boundingBox())!;
  expect(third.x).toBeLessThan(page.x + 120);
  await app.mouse.click(page.x + page.width / 2, page.y + 400);
  await app.keyboard.type('אמצע');
  expect(await texts(app)).toEqual(['אחת', 'אמצע', 'שלישית']);
  for (let i = 0; i < 6 && (await texts(app)).length > 1; i++) await app.keyboard.press('Control+z');
  expect(await texts(app)).toEqual(['אחת']);
});

test('an empty line at the end moves along, and a click under existing text adds nothing', async ({ app }) => {
  await openSong(app, { lines: ['אחת', 'שתיים', ''] });
  const page = await pageBox(app);
  await app.mouse.click(page.x + page.width * 0.75, page.y + 600);
  expect(await texts(app)).toEqual(['אחת', 'שתיים', '']);
  await app.mouse.click(page.x + page.width * 0.25, page.y + 600);
  await app.keyboard.type('חדש');
  expect(await texts(app)).toEqual(['אחת', 'שתיים', 'חדש']);
  await app.mouse.click(page.x + page.width * 0.25, page.y + 700);
  await app.waitForTimeout(60);
  await app.keyboard.type('!');
  expect(await texts(app)).toEqual(['אחת', 'שתיים', 'חדש!']);
});
