import { _electron } from 'playwright-core';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
const desktop = await _electron.launch({
  executablePath: resolve('release/Jeopairdy.app/Contents/MacOS/Jeopairdy'),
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
  h.setDefaultTimeout(6000);
  h.on('pageerror', (e) => console.error(e.message));
  await h.getByText('Game night').waitFor();
  await click(h, 'Settings');
  await h.locator('[name=seconds]').fill('3');
  await click(h, 'Save settings');
  await h.waitForFunction(() => document.body.innerText.endsWith('Saved'));
  await click(h, 'Library');
  await click(h, 'Host →');
  if (process.env.JEOPAIRDY_CAPTURE)
    await h.screenshot({ path: process.env.JEOPAIRDY_CAPTURE + '-host.png' });
  const url = await h.getByText(/^http:/).textContent();
  const local = new URL(url);
  local.hostname = '127.0.0.1';
  await desktop.evaluate(({ screen }) => {
    const d = screen.getPrimaryDisplay();
    screen.getAllDisplays = () => [d];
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
    await p.getByPlaceholder('Your name').fill(name);
    await click(p, 'Join game');
    await p.getByText('You’re in!').waitFor();
    return p;
  }
  const a = await phone('Ada'),
    b = await phone('Ben');
  await click(h, 'Start game →');
  await tv.locator('.board').waitFor({ timeout: 5000 });
  assert.equal(await tv.locator('.board button').count(), 30);
  await click(h, '$200');
  await tv.getByText('Our nearest star').waitFor({ timeout: 5000 });
  await click(a, 'Wait');
  await a.getByText('Too soon!').first().waitFor();
  await click(h, 'Unlock buzzers');
  if (process.env.JEOPAIRDY_CAPTURE) {
    await a.locator('.go').waitFor();
    await a.screenshot({ path: process.env.JEOPAIRDY_CAPTURE + '-phone.png' });
  }
  await click(a, 'Buzz in!');
  await h.getByText('Ada answers').waitFor();
  await click(b, 'Buzz in!');
  await h.getByText(/Up next/).waitFor();
  assert.equal(await tv.locator('.answer').count(), 0);
  await h.getByText('Buzzers closed').waitFor();
  await click(h, 'Incorrect');
  await tv.getByText('Ben answers').waitFor({ timeout: 5000 });
  assert.equal(await tv.locator('.answer').count(), 0);
  await click(h, 'Correct');
  await tv.locator('.answer').waitFor({ timeout: 5000 });
  await click(h, 'Back to board →');
  await h.evaluate(() => {
    window.confirm = () => true;
  });
  await click(h, 'Next round →');
  await click(h, 'Start Final →');
  await b.getByPlaceholder('Wager').fill('100');
  await click(b, 'Submit');
  await b.getByText('Saved · 100').waitFor();
  await click(h, 'Show final clue');
  await click(h, 'Start 60 seconds');
  await b.getByPlaceholder('Your answer').fill('Ecuador');
  await click(b, 'Submit');
  await b.getByText('Saved · Ecuador').waitFor();
  await click(h, 'Save & exit');
  await click(h, 'Resume session →');
  await h.getByText('Start 60 seconds').waitFor();
  await click(h, 'Start 60 seconds');
  await h.getByText('Reveal response').waitFor({ timeout: 67000 });
  await click(h, 'Reveal response');
  await click(h, 'Reveal wager');
  await click(h, 'Correct');
  await h.getByText('Final standings').waitFor();
  await h.getByText('$300', { exact: true }).waitFor();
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
