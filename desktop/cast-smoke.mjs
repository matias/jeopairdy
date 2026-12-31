import { chromium, _electron } from 'playwright-core';
import { readFileSync } from 'node:fs';
const sample = JSON.parse(
  readFileSync('sample_games/pop-culture-news-geography-animals.json', 'utf8'),
);
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
const app = await _electron.launch({
  executablePath: resolve(
    process.env.JEOPAIRDY_RELEASE_DIR || 'release',
    'Jeopairdy.app/Contents/MacOS/Jeopairdy',
  ),
  args: ['--isolated-test'],
});
let browser;
try {
  const host = await app.firstWindow();
  assert.equal(
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].getTitle(),
    ),
    'Jeopairdy — Host view',
  );
  await host.getByText('Host View', { exact: true }).waitFor();
  host.setDefaultTimeout(6000);
  await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].webContents.setAudioMuted(true),
  );
  await host.evaluate(() => {
    const play = HTMLMediaElement.prototype.play;
    window.playing = [];
    HTMLMediaElement.prototype.play = function () {
      window.playing.push(this);
      return play.call(this);
    };
  });
  await host
    .locator('.saved-game')
    .filter({ hasText: sample.metadata.name || sample.metadata.topics })
    .getByText('Load Game', { exact: true })
    .click();
  await host.getByText('Open TV in Chrome').waitFor();
  const url = new URL(await host.getByText(/^http:/).textContent());
  url.hostname = '127.0.0.1';
  browser = await chromium.launch({
    channel: 'chrome',
    args: ['--mute-audio'],
  });
  const page = await browser.newPage();
  page.setDefaultTimeout(6000);
  const frames = [];
  page.on('websocket', (ws) =>
    ws.on('framereceived', ({ payload }) => frames.push(JSON.parse(payload))),
  );
  await page.addInitScript(() => {
    const WS = window.WebSocket;
    window.WebSocket = class extends WS {
      constructor(...args) {
        super(...args);
        window.connection = this;
      }
    };
    const play = HTMLMediaElement.prototype.play;
    window.cues = [];
    HTMLMediaElement.prototype.play = async function () {
      await play.call(this);
      if (!this.src.startsWith(location.origin + '/audio/'))
        throw Error('Expected loopback TV audio');
      window.cues.push(this.src);
    };
  });
  await page.goto(url.origin + '/tv');
  await page.getByText('Scan to join').waitFor();
  assert.equal(await page.locator('input,select').count(), 0);
  assert.equal(await page.getByText('Host View', { exact: true }).count(), 0);
  await page.getByText('Enable TV sound').click();
  await page.waitForFunction(() =>
    window.cues.some((x) => x.endsWith('intro-full.ogg')),
  );
  assert.equal(await host.evaluate(() => window.playing.length), 0);
  const phone = await browser.newPage();
  phone.setDefaultTimeout(6000);
  await phone.goto(url.href);
  await phone.getByPlaceholder('Enter your name').fill('Tester');
  await phone.getByText('Join', { exact: true }).click();
  await host.getByText('Start game').click();
  await page.waitForFunction(() =>
    window.cues.some((x) => x.endsWith('board-fill.mp3')),
  );
  assert.equal(await page.locator('.board button:disabled').count(), 30);
  await page.evaluate(() => window.connection.close());
  await page.getByText('Connecting to Jeopairdy…').waitFor();
  await page.locator('.board').waitFor();
  await host.getByText('$200', { exact: true }).nth(5).waitFor();
  await host.getByText('$200', { exact: true }).first().click();
  await page.getByText(sample.jeopardy.categories[0].clues[0].clue).waitFor();
  await page.reload();
  await page.getByText(sample.jeopardy.categories[0].clues[0].clue).waitFor();
  assert.equal(await page.locator('.answer').count(), 0);
  for (const frame of frames) {
    assert.equal(frame.library, undefined);
    assert.equal(frame.settings, undefined);
    assert.equal(frame.s.game.metadata, undefined);
    assert.equal(frame.s.game.finalJeopardy.answer, '');
    assert.ok(frame.s.players.every((p) => !p.secret));
    assert.equal(frame.s.game.jeopardy.categories[0].clues[0].answer, '');
    if (frame.s.clue) assert.equal(frame.s.clue.answer, '');
  }
  assert.ok(frames.length > 3);
  await page.close();
  await host.getByText('Open TV display').waitFor();
  assert.equal(await host.evaluate(() => window.playing.length), 0);
  console.log(
    'PASS: Chrome public view, audio transfer, reconnect, reload and redaction',
  );
} finally {
  await browser?.close();
  await app.close();
}
