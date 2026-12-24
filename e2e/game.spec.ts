import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';

const contexts: BrowserContext[] = [];
test.afterEach(async () => {
  await Promise.all(contexts.splice(0).map((c) => c.close()));
});

// Each player gets their own browser context = their own device and identity.
async function player(browser: Browser) {
  const ctx = await browser.newContext();
  contexts.push(ctx);
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  return { ctx, page, errors };
}

async function createGame(page: Page, name: string): Promise<string> {
  await page.goto('./');
  await page.getByLabel('Your name').fill(name);
  await page.getByRole('button', { name: 'Create a game' }).click();
  return page.getByTestId('invite-link').inputValue();
}

async function joinGame(page: Page, link: string, name: string) {
  await page.goto('./');
  await page.getByLabel('Your name').fill(name);
  await page.goto(link);
}

async function type(page: Page, code: string) {
  for (const d of code) await page.getByRole('button', { name: `Digit ${d}`, exact: true }).click();
}

async function lock(page: Page, code: string) {
  await type(page, code);
  await page.getByRole('button', { name: 'Lock' }).click();
}

async function guess(page: Page, code: string) {
  await expect(page.getByTestId('turn')).toHaveClass(/\bgo\b/); // my turn (normal or last chance)
  await type(page, code);
  await page.getByRole('button', { name: 'Guess', exact: true }).click();
}

const connected = (page: Page) => expect(page.getByTestId('net')).toHaveAttribute('data-state', 'connected');
const lastRow = (page: Page, board: 'my-board' | 'their-board') => page.getByTestId(board).locator('li.turn:not(.pending)').last();

async function expectRow(page: Page, board: 'my-board' | 'their-board', g: string, bulls: number, cows: number) {
  const row = lastRow(page, board);
  await expect(row).toHaveAttribute('data-guess', g);
  await expect(row.getByTestId('bulls')).toHaveText(String(bulls));
  await expect(row.getByTestId('cows')).toHaveText(String(cows));
}

test('full game: connect by link, play, chat safely, verified result', async ({ browser }) => {
  const a = await player(browser);
  const b = await player(browser);
  const link = await createGame(a.page, 'Alice');
  await joinGame(b.page, link, 'Bob');
  await connected(a.page);
  await connected(b.page);

  await lock(a.page, '1234');
  await expect(a.page.getByTestId('waiting')).toContainText('Bob');
  await lock(b.page, '5678');

  await guess(a.page, '5612');
  await expectRow(a.page, 'my-board', '5612', 2, 0);
  await expectRow(b.page, 'their-board', '5612', 2, 0);
  // Alice is one guess ahead now and has to wait for Bob.
  await expect(a.page.getByTestId('turn')).toContainText('Waiting for Bob');

  await guess(b.page, '1243');
  await expectRow(b.page, 'my-board', '1243', 2, 2);

  await guess(a.page, '5678'); // Alice cracks it in round 2
  await expect(b.page.getByTestId('turn')).toContainText('last guess');
  await guess(b.page, '1290');

  await expect(a.page.getByTestId('result')).toHaveAttribute('data-kind', 'won');
  await expect(b.page.getByTestId('result')).toHaveAttribute('data-kind', 'lost');
  await expect(a.page.getByTestId('opp-secret')).toHaveText('5678');
  await expect(a.page.getByTestId('verify')).toHaveAttribute('data-state', 'ok');
  await expect(b.page.getByTestId('verify')).toHaveAttribute('data-state', 'ok');

  // Chat is shown as text, never as HTML (the original game had an XSS hole here).
  const evil = '<img src=x onerror="window.__xss=1">hi';
  await b.page.getByLabel('Chat message').fill(evil);
  await b.page.getByLabel('Chat message').press('Enter');
  await expect(a.page.getByTestId('messages')).toContainText(evil);
  expect(await a.page.evaluate(() => (window as unknown as { __xss?: number }).__xss)).toBeUndefined();

  // Rematch moves both players to a fresh game.
  await a.page.getByRole('button', { name: 'Play again' }).click();
  await expect(a.page.getByRole('heading', { name: 'Pick your secret number' })).toBeVisible();
  await expect(b.page.getByRole('heading', { name: 'Pick your secret number' })).toBeVisible();

  expect(a.errors).toEqual([]);
  expect(b.errors).toEqual([]);
});

test('page killed while sharing the link (switching to WhatsApp) still works', async ({ browser }) => {
  const a = await player(browser);
  const b = await player(browser);
  const link = await createGame(a.page, 'Alice');
  await lock(a.page, '1234');
  await a.page.close(); // the phone throws the tab away

  await joinGame(b.page, link, 'Bob');
  await lock(b.page, '5678');
  await expect(b.page.getByTestId('waiting')).toBeVisible();

  const a2 = await a.ctx.newPage(); // Alice comes back and taps the link again
  await a2.goto(link);
  await connected(a2);
  await connected(b.page);
  await guess(a2, '5612');
  await expectRow(b.page, 'their-board', '5612', 2, 0);
  expect(b.errors).toEqual([]);
});

test('opponent disappears mid-game; guesses wait and the game resumes', async ({ browser }) => {
  const a = await player(browser);
  const b = await player(browser);
  const link = await createGame(a.page, 'Alice');
  await joinGame(b.page, link, 'Bob');
  await lock(a.page, '1234');
  await lock(b.page, '5678');
  await guess(a.page, '5612');
  await guess(b.page, '1243');
  await expectRow(a.page, 'their-board', '1243', 2, 2);

  await b.page.close(); // Bob's browser dies
  await expect(a.page.getByTestId('net')).toHaveAttribute('data-state', 'away');

  // Alice guesses while Bob is gone: it is kept and sent when he is back.
  await guess(a.page, '9870');
  await expect(a.page.getByTestId('turn')).toContainText('reconnects');

  const b2 = await b.ctx.newPage();
  await b2.goto(link);
  await connected(b2);
  // Bob's board came back from storage, and Alice's waiting guess arrived and got answered.
  await expectRow(b2, 'their-board', '9870', 1, 1);
  await expectRow(a.page, 'my-board', '9870', 1, 1);
  await expectRow(b2, 'my-board', '1243', 2, 2);

  // A plain reload keeps everything too.
  await a.page.reload();
  await connected(a.page);
  await expectRow(a.page, 'my-board', '9870', 1, 1);
  await guess(b2, '3412');
  await expectRow(a.page, 'their-board', '3412', 0, 4);
});

test('a third person with the link is turned away', async ({ browser }) => {
  const a = await player(browser);
  const b = await player(browser);
  const c = await player(browser);
  const link = await createGame(a.page, 'Alice');
  await joinGame(b.page, link, 'Bob');
  await connected(a.page);
  await connected(b.page);
  await c.page.goto(link);
  await expect(c.page.getByTestId('problem')).toContainText('already has two players');
  await expect(a.page.getByTestId('opp-name')).toHaveText('Bob');
});

test('a link with the wrong key cannot join', async ({ browser }) => {
  const a = await player(browser);
  const b = await player(browser);
  const link = await createGame(a.page, 'Alice');
  const forged = link.replace(/k=[A-Za-z0-9]+/, 'k=' + 'Z'.repeat(22));
  await b.page.goto(forged);
  // Depending on who sends the first offer, B learns either directly (decrypt failure) or after a timeout.
  await expect(b.page.getByTestId('problem')).toContainText(/doesn’t match|link may be damaged/, { timeout: 30_000 });
  await expect(b.page.getByTestId('net')).not.toHaveAttribute('data-state', 'connected');
  await expect(a.page.getByTestId('net')).toHaveAttribute('data-state', 'waiting');
  // The creator's link is fine, so they must not be told it is wrong.
  await expect(a.page.getByTestId('problem')).toHaveCount(0);
});

test('damaged links and junk URL params never break the page', async ({ browser }) => {
  const a = await player(browser);
  await a.page.goto('./#/r/abc?k=short');
  await expect(a.page.getByRole('alert')).toContainText('incomplete or damaged');
  await a.page.goto('./#/r/%%%');
  await expect(a.page.getByRole('heading', { name: 'Bulls & Cows' })).toBeVisible();
  const link = await createGame(a.page, 'Alice');
  await a.page.goto(link + '&tab=nonsense&extra=1');
  await expect(a.page.getByRole('heading', { name: 'Pick your secret number' })).toBeVisible();
  expect(a.errors).toEqual([]);
});

test('opening the same game in a second tab hands it over cleanly', async ({ browser }) => {
  const a = await player(browser);
  const b = await player(browser);
  const link = await createGame(a.page, 'Alice');
  await joinGame(b.page, link, 'Bob');
  await connected(b.page);
  const tab2 = await a.ctx.newPage();
  await tab2.goto(link);
  await expect(a.page.getByRole('heading', { name: 'This game is open in another tab' })).toBeVisible();
  await connected(tab2);
  await a.page.getByRole('button', { name: 'Play here instead' }).click();
  await expect(tab2.getByRole('heading', { name: 'This game is open in another tab' })).toBeVisible();
  await connected(a.page);
});
