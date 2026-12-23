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

const verse = (name: string, n: number) => [{ text: name, kind: 'section' as const }, ...Array.from({ length: n }, (_, i) => ({ text: `${name} שורה ${i + 1}`, chords: [{ at: 0, symbol: 'Fm' }, { at: 5, symbol: 'A♭' }] })), ''];
const places = (app: Page) => app.locator('.block.line[data-kind="section"]').evaluateAll((els) => els.map((e) => ({ name: e.textContent, x: Math.round(e.getBoundingClientRect().right), y: Math.round(e.getBoundingClientRect().top) })));

test('when a bigger font makes the first column run over, the next section goes on below it', async ({ app }) => {
  const lines = [...verse('בית 1', 8), ...verse('בית 2', 8), ...verse('מעבר', 1), ...verse('בית 3', 5).map((l, i) => (i === 0 && typeof l !== 'string' ? { ...l, columnBreak: true } : l)), ...verse('פזמון', 4)];
  await openSong(app, { title: 'שיר', settings: { columns: 3, fontSize: 16 }, lines });
  const before = await places(app);
  expect(new Set(before.slice(0, 3).map((p) => p.x)).size).toBe(1);
  expect(before[3].x).toBeLessThan(before[0].x);
  await expect(app.locator('.column-label')).toHaveCount(1);

  for (let i = 0; i < 2; i++) await app.getByRole('button', { name: 'הגדלת הגופן' }).click();
  const [, , bridge, third, chorus] = await places(app);
  // The part that did not fit is at the top of the second column, and the rest follows right below it.
  expect(bridge.x).toBeCloseTo(before[3].x, -1);
  expect(third.x).toBe(bridge.x);
  expect(third.y).toBeGreaterThan(bridge.y + 100);
  expect(chorus.x).toBe(bridge.x);
  await expect(app.locator('.column-label')).toHaveCount(0);

  for (let i = 0; i < 2; i++) await app.getByRole('button', { name: 'הקטנת הגופן' }).click();
  expect(await places(app)).toEqual(before);
});

test('a column started on purpose after text that ran over stays a new column', async ({ app }) => {
  await openSong(app, { settings: { columns: 3 }, lines: Array.from({ length: 50 }, (_, i) => `שורה ${i + 1}`) });
  const page = await pageBox(app);
  const ends = async () => (await app.locator('.block.line').last().boundingBox())!.x;
  const second = await ends();
  await app.mouse.click(page.x + 120, page.y + 400);
  await app.keyboard.type('שלישית');
  expect(await ends()).toBeLessThan(second - 100);
  await app.reload();
  expect(await ends()).toBeLessThan(second - 100);
  // The same with the keyboard, in the middle of the second column.
  await openSong(app, { settings: { columns: 3 }, lines: Array.from({ length: 50 }, (_, i) => `שורה ${i + 1}`) });
  await line(app, 49).click();
  await app.keyboard.press('Home');
  await app.waitForTimeout(60);
  await app.keyboard.press('Control+Enter');
  expect(await ends()).toBeLessThan(second - 100);
});
