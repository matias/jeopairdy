import { readFileSync, readdirSync } from 'node:fs';
import { _electron } from 'playwright-core';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
const desktop = await _electron.launch({
  executablePath: resolve(
    process.env.JEOPAIRDY_RELEASE_DIR || 'release',
    'Jeopairdy.app/Contents/MacOS/Jeopairdy',
  ),
  args: ['--isolated-test'],
  timeout: 20000,
});
const click = (p, name) =>
  p
    .locator('button')
    .filter({
      hasText: new RegExp('^' + name.replaceAll('$', '[$]') + '$', 'i'),
    })
    .first()
    .click({ timeout: 5000 });
try {
  const h = await desktop.firstWindow();
  await desktop.evaluate(({ app, BrowserWindow }) => {
    for (const win of BrowserWindow.getAllWindows())
      win.webContents.setAudioMuted(true);
    app.on('web-contents-created', (_, contents) =>
      contents.setAudioMuted(true),
    );
  });
  h.setDefaultTimeout(6000);
  h.on('pageerror', (e) => console.error(e.message));
  await h.getByText('Saved Games').waitFor();
  await click(h, 'Settings');
  assert.equal(await h.locator('[name=seconds]').inputValue(), '10');
  await h.locator('[name=seconds]').fill('3');
  await click(h, 'Save settings');
  await h.locator('dialog').waitFor({ state: 'detached' });
  async function trackAudio(page) {
    await page.evaluate(() => {
      window.cues = [];
      const play = HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play = async function () {
        await play.call(this);
        if (!this.src.startsWith(new URL('audio/', location.href).href))
          throw Error('Expected bundled TV audio');
        window.cues.push(this.src.split('/').pop());
      };
    });
  }
  const heard = (page, file) =>
    page.waitForFunction(
      (name) => window.cues.includes('jeopardy-' + name),
      file,
      { timeout: 5000 },
    );
  await trackAudio(h);
  await click(
    h.locator('.saved-game').filter({ hasText: 'Around the table' }),
    'Load Game',
  );
  assert.deepEqual(await h.evaluate(() => window.cues), []);
  if (process.env.JEOPAIRDY_CAPTURE)
    await h.screenshot({ path: process.env.JEOPAIRDY_CAPTURE + '-host.png' });
  const url = await h.getByText(/^http:/).textContent();
  const local = new URL(url);
  local.hostname = '127.0.0.1';
  await desktop.evaluate(({ screen }) => {
    const d = screen.getPrimaryDisplay();
    screen.getAllDisplays = () => [d];
  });
  await desktop.evaluate(({ app }) => {
    app.once('web-contents-created', (_, contents) => {
      contents.once('media-started-playing', () => {
        global.lobbySound = contents.getURL();
      });
    });
  });
  const opened = desktop.waitForEvent('window');
  await click(h, 'Open TV display');
  const tv = await opened;
  await tv.getByText('Scan to join').waitFor({ timeout: 6000 });
  assert.deepEqual(
    await desktop.evaluate(({ BrowserWindow }) => {
      const windows = BrowserWindow.getAllWindows();
      const audience = windows.find(
        (w) => w.getTitle() === 'Jeopairdy — TV Display',
      );
      return [
        windows.length,
        audience?.isVisible(),
        audience?.isSimpleFullScreen(),
      ];
    }),
    [2, true, false],
  );
  await click(h, 'Show TV window');
  assert.equal(desktop.windows().length, 2);
  await desktop.evaluate(({ screen }) => {
    const d = screen.getPrimaryDisplay();
    screen.getAllDisplays = () => [d, { ...d, id: -123, internal: false }];
    screen.emit('display-added');
  });
  await click(h, 'Move display');
  assert.equal(
    await desktop.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows().some((w) => w.isSimpleFullScreen()),
    ),
    true,
  );
  console.log('PASS: standalone TV window, refocus, move to external display');
  async function phone(name) {
    const win = desktop.waitForEvent('window');
    await desktop.evaluate(
      ({ BrowserWindow }, { name, url }) => {
        const p = new BrowserWindow({
          width: 390,
          height: 800,
          webPreferences: { partition: name, backgroundThrottling: false },
        });
        p.loadURL(url);
      },
      { name, url: local.href },
    );
    const p = await win;
    p.setDefaultTimeout(6000);
    await p.evaluate((supported) => {
      window.pulses = [];
      Object.defineProperty(navigator, 'vibrate', {
        value: supported
          ? (ms) => {
              window.pulses.push(ms);
              return true;
            }
          : undefined,
      });
    }, name === 'Ada');
    await p.getByPlaceholder('Enter your name').fill(name);
    await click(p, 'Join');
    await p.getByText('Waiting for the game to start...').waitFor();
    return p;
  }
  const a = await phone('Ada'),
    b = await phone('Ben');
  assert.match(await desktop.evaluate(() => global.lobbySound || ''), /#tv$/);
  await trackAudio(tv);
  async function boardFill() {
    await tv.waitForFunction(() => {
      const count = document.querySelectorAll(
        '.board button:not(:empty)',
      ).length;
      return count > 0 && count < 30 && count % 5 === 0;
    });
    await tv.waitForFunction(
      () =>
        document.querySelectorAll('.board button:not(:empty)').length === 30,
    );
  }
  await click(h, 'Start game');
  await boardFill();
  await heard(tv, 'board-fill.mp3');
  await tv.locator('.board').waitFor({ timeout: 5000 });
  assert.equal(await tv.locator('.board button').count(), 30);
  await tv.evaluate(() => document.fonts.ready);
  if (process.env.JEOPAIRDY_CAPTURE)
    await tv.screenshot({ path: process.env.JEOPAIRDY_CAPTURE + '-board.png' });
  await click(h, '$200');
  await tv.getByText('Our nearest star').waitFor({ timeout: 5000 });
  await tv.evaluate(() => document.fonts.ready);
  assert.equal(await tv.locator('.scores').count(), 0);
  assert.equal(
    await tv.evaluate(() => document.fonts.check('20px Korinna')),
    true,
  );
  if (process.env.JEOPAIRDY_CAPTURE)
    await tv.screenshot({ path: process.env.JEOPAIRDY_CAPTURE + '-clue.png' });
  const button = a.locator('.buzz');
  const before = await button.boundingBox();
  await button.hover();
  await a.mouse.down();
  assert.deepEqual(await button.boundingBox(), before);
  assert.equal(
    await button.evaluate((el) => getComputedStyle(el).userSelect),
    'none',
  );
  await a.mouse.up();
  await a.getByText('Too soon!').first().waitFor();
  assert.deepEqual(await a.evaluate(() => window.pulses), []);
  await click(h, 'Unlock buzzers');
  if (process.env.JEOPAIRDY_CAPTURE) {
    await a.locator('.go').waitFor();
    await a.screenshot({ path: process.env.JEOPAIRDY_CAPTURE + '-phone.png' });
  }
  await a.waitForFunction(() => window.pulses.length === 1);
  await click(a, 'Buzz in!');
  await h.getByText('Ada answers').waitFor();
  await click(b, 'Buzz in!');
  await h.getByText(/Up next/).waitFor();
  assert.equal(await tv.locator('.answer').count(), 0);
  await h.getByText('Buzzers closed').waitFor();
  assert.doesNotMatch(
    await tv.locator('body').innerText(),
    /BUZZER|ADA|BEN|UP NEXT|CLOSED|ANSWERS/i,
  );
  await click(h, 'Incorrect');
  await h.getByText('Ben answers').waitFor({ timeout: 5000 });
  assert.equal(await tv.locator('.answer').count(), 0);
  await click(h, 'Correct');
  await tv.locator('.answer').waitFor({ timeout: 5000 });
  if (process.env.JEOPAIRDY_CAPTURE)
    await tv.screenshot({
      path: process.env.JEOPAIRDY_CAPTURE + '-answer.png',
    });
  await click(h, 'Back to board');
  await h.evaluate(() => {
    window.confirm = () => true;
  });
  await click(h, '$400');
  await click(h, 'Unlock buzzers');
  await heard(tv, 'times-up.mp3');
  assert.deepEqual(await a.evaluate(() => window.pulses), [50, 50]);
  await click(h, 'Back to board');
  await click(h, 'Next round');
  await boardFill();
  assert.equal(
    await tv.evaluate(
      () => window.cues.filter((x) => x === 'jeopardy-board-fill.mp3').length,
    ),
    2,
  );
  await click(h, 'Start Final');
  const timer = h.getByLabel('Answer time (seconds)');
  assert.equal(await timer.inputValue(), '60');
  await timer.fill('8');
  await b.getByPlaceholder('Wager').waitFor();
  assert.equal(await a.getByPlaceholder('Wager').count(), 0);
  assert.equal(await b.getByText(/This South American country/).count(), 0);
  await b.getByPlaceholder('Wager').fill('100');
  await click(b, 'Submit');
  await b.getByText('Saved · 100').waitFor();
  assert.equal(await timer.inputValue(), '8');
  await click(h, 'Show final clue');
  await b.getByText(/This South American country/).waitFor();
  await tv.getByText(/This South American country/).waitFor();
  assert.equal(await b.getByPlaceholder('Your answer').count(), 0);
  await click(h, 'Start 8 seconds');
  await heard(tv, 'think.mp3');
  assert.deepEqual(await h.evaluate(() => window.cues), []);
  console.log('PASS: local playback started for all four cues');
  await b.getByPlaceholder('Your answer').waitFor();
  assert.equal(await a.getByPlaceholder('Your answer').count(), 0);
  assert.equal(await h.getByText('Lock answers & start reveals').count(), 0);
  await b.getByPlaceholder('Your answer').fill('Ecuador');
  await click(b, 'Submit');
  await b.getByText('Saved · Ecuador').waitFor();
  await h.getByText('1 of 1 answers submitted').waitFor();
  await h
    .locator('.scores>div')
    .filter({ hasText: 'Ben' })
    .getByText('Submitted')
    .waitFor();
  assert.equal(await tv.getByText('Submitted').count(), 0);
  await click(h, 'Save & exit');
  const savedSession = h.getByRole('region', { name: 'Saved session' });
  await savedSession.getByText(/Final Jeopairdy · 2 players/).waitFor();
  await savedSession.getByRole('button', { name: 'Resume session' }).click();
  await h.getByText('Start 8 seconds').waitFor();
  const reopening = desktop.waitForEvent('window');
  await click(h, 'Open TV display');
  const finalTV = await reopening;
  await finalTV.getByText(/This South American country/).waitFor();
  await click(h, 'Start 8 seconds');
  await click(h, 'Lock answers & start reveals');
  await h.getByText('Reveal response').waitFor({ timeout: 2000 });
  await finalTV.locator('.final-grid .current').waitFor();
  assert.equal(await finalTV.locator('.response').count(), 0);
  await click(h, 'Reveal response');
  await finalTV.locator('.response').getByText('Ecuador').waitFor();
  assert.equal(await finalTV.locator('footer strong').count(), 0);
  await click(h, 'Reveal wager');
  await finalTV.locator('footer strong').getByText('$100').waitFor();
  await click(h, 'Correct');
  await finalTV.locator('.scores').getByText('$300').waitFor();
  assert.equal(await finalTV.getByText('Final standings').count(), 0);
  await finalTV.locator('.response').getByText('Ecuador').waitFor();
  await h.getByText('$300', { exact: true }).waitFor();
  const folder = resolve(
    await desktop.evaluate(({ app }) => app.getPath('userData')),
    'Logs',
  );
  const file = readdirSync(folder).find((name) => name.startsWith('game-'));
  assert.ok(file);
  const text = readFileSync(resolve(folder, file), 'utf8');
  const events = text
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line));
  assert.ok(events.some((e) => e.event === 'tap' && e.data.result === 'early'));
  assert.ok(
    events.some((e) => e.event === 'tap' && e.data.result === 'accepted'),
  );
  assert.ok(events.some((e) => e.event === 'resume'));
  assert.ok(
    events.some(
      (e) => e.event === 'state' && e.data.state.phase === 'finished',
    ),
  );
  assert.doesNotMatch(text, /"(secret|nonce|apiKey|headers)":/);
  console.log('PASS: gameplay log', events.length, 'events');
  console.log(
    'PASS: packaged Mac host, two phones, simulated TV, delayed queue, scoring, resume',
  );
} catch (e) {
  for (const w of desktop.windows())
    console.log(
      (
        await w
          .locator('body')
          .innerText({ timeout: 1000 })
          .catch(() => '')
      ).slice(0, 300),
    );
  throw e;
} finally {
  await desktop.close();
}
