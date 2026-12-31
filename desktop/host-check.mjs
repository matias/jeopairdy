import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { mkdtempSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const folder = mkdtempSync(resolve(tmpdir(), 'host-preview-'));
console.log(folder);
const { example, empty } = require('./src/config.ts');
const { session, addPlayer } = require('./src/game.ts');
const g = example(),
  s = session(g);
for (const name of [
  'Tina',
  'Henry',
  'Ada',
  'Alexandra',
  'Ben',
  'Isabel',
  'Tim',
  'Sasha',
  'Lily',
  'Maya',
]) {
  const p = addPlayer(s, name);
  p.score = 2000 - s.players.length * 200;
}
const browser = await chromium.launch({ channel: 'chrome' });
try {
  const p = await browser.newPage();
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  p.setDefaultTimeout(2000);
  await p.addInitScript(() => {
    window.desk = { run: async () => [], listen: (f) => (window.update = f) };
  });
  const data = {
    stats: s.players.map((p) => ({ id: p.id, rtt: 12 })),
    now: 0,
    busy: '',
    tokens: 0,
    hasKey: true,
    draft: empty(),
    settings: {
      seconds: 10,
      model: 'gemini-4-hydrogen',
      review: 'gemini-helium',
    },
    library: [
      'Around the table',
      'Shakespeare, film & the stage',
      'World history, modern art, science fiction and cooking. Include a round about astronomy, popular music and literature. '.repeat(
        4,
      ),
      'New York City',
      '90s music',
    ].map((topics, i) => ({
      ...g,
      id: String(i),
      metadata: { topics, difficulty: 'Mixed group of adults' },
    })),
  };
  for (const width of [1240, 780]) {
    await p.setViewportSize({ width, height: width === 780 ? 640 : 820 });
    await p.goto('about:blank');
    await p.goto('file://' + resolve('dist/display.html') + '#host');
    await p.waitForFunction(() => typeof window.update === 'function');
    const show = (d) =>
      p.evaluate((data) => window.update(data), { ...data, ...d });
    async function checkSheet() {
      const bounds = await p.locator('.create-sheet').boundingBox();
      const viewport = p.viewportSize();
      for (const axis of ['width', 'height'])
        assert.ok(Math.abs(bounds[axis] - viewport[axis] * 0.9) < 1);
      assert.ok(
        await p
          .locator('.sheet-body')
          .evaluate((el) => el.scrollWidth <= el.clientWidth),
      );
    }
    async function shot(name) {
      if (await p.locator('.create-sheet').count()) await checkSheet();
      await p.waitForTimeout(120);
      if (await p.locator('dialog:modal').count()) {
        const bounds = await p.locator('dialog:modal').boundingBox();
        assert.ok(
          bounds.y >= 0 && bounds.y + bounds.height <= p.viewportSize().height,
          name + ' dialog fits',
        );
      }
      console.log(
        width,
        name,
        await p.evaluate(() => [
          document.body.scrollWidth,
          document.documentElement.scrollHeight,
        ]),
      );
      assert.equal(await p.evaluate(() => document.body.scrollWidth), width);
      await p.screenshot({ path: resolve(folder, name + width + '.png') });
    }
    await show({});
    await shot('library');
    await show({
      library: Array.from({ length: 30 }, (_, i) => ({
        ...data.library[0],
        id: String(i),
      })),
    });
    const list = p.locator('.game-list');
    const toolbar = await p.locator('.toolbar').boundingBox();
    await list.evaluate((el) => (el.scrollTop = el.scrollHeight));
    assert.ok(await list.evaluate((el) => el.scrollTop > 0));
    assert.deepEqual(await p.locator('.toolbar').boundingBox(), toolbar);
    assert.equal(
      await p.evaluate(() => document.documentElement.scrollHeight),
      p.viewportSize().height,
    );
    await p.locator('.actions summary').last().click();
    await p.locator('.actions.above[open]').waitFor();
    assert.ok(
      await list.evaluate(
        (el) =>
          el.querySelector('.actions[open] div').getBoundingClientRect()
            .bottom <= el.getBoundingClientRect().bottom,
      ),
    );
    await p.keyboard.press('Escape');
    await show({});

    await p.getByRole('button', { name: 'Settings' }).click();
    await shot('settings');
    await p.keyboard.press('Escape');
    await p.getByLabel('Search games').fill('Shakespeare');
    assert.equal(await p.locator('.saved-game').count(), 1);
    await p.getByLabel('Search games').fill('');
    await p.locator('.actions summary').first().click();
    await p.getByText('Reuse topics').first().click();
    await p.getByText('Category preview').waitFor();
    await p.keyboard.press('Escape');
    await p.getByRole('button', { name: 'Create Game' }).click();
    await shot('create');
    await show({
      busy: 'Exploring categories',
      draft: { ...empty(), sample: g.jeopardy.categories },
    });
    await shot('sample');
    await show({
      busy: 'Auditing board 1 · gemini-4-hydrogen · medium · request 12',
      requestStarted: Date.now(),
      generating: true,
      generationState: 'running',
      tokens: 1234,
      draft: { ...empty(), pending: g.jeopardy.categories },
    });
    await shot('generation');
    const banner = p.locator('.progress');
    const bannerBounds = await banner.boundingBox();
    const pauseBounds = await banner.getByText('Pause').boundingBox();
    assert.ok(pauseBounds.y - bannerBounds.y >= 12);
    assert.ok(
      bannerBounds.y +
        bannerBounds.height -
        pauseBounds.y -
        pauseBounds.height >=
        12,
    );
    await p
      .locator('.sheet-body')
      .evaluate((el) => (el.scrollTop = el.scrollHeight));
    const tabs = await p.locator('.round-tabs').boundingBox();
    const category = await p.locator('.creation b').first().boundingBox();
    assert.ok(category.y >= tabs.y + tabs.height - 1);
    await p.locator('.sheet-body').evaluate((el) => (el.scrollTop = 0));
    const viewport = p.viewportSize();
    await p.setViewportSize({ width: 1040, height: 720 });
    await checkSheet();
    await p.setViewportSize(viewport);
    await show({
      busy: 'Writing Final candidates',
      generating: true,
      generationState: 'running',
      requestStarted: Date.now(),
      draft: {
        ...empty(),
        rounds: [g.jeopardy.categories, g.doubleJeopardy.categories],
      },
    });
    await shot('final-wait');
    await show({});
    await p.keyboard.press('Escape');
    await p.getByText('Edit', { exact: true }).first().click();
    await shot('edit');
    await p.getByLabel('Jump to category').selectOption('60');
    await p.getByText('Cancel', { exact: true }).click();
    await show({
      qr: await require('qrcode').toDataURL('http://127.0.0.1:5050'),
      s: { ...s, phase: 'lobby', clue: null },
      url: 'http://127.0.0.1:5050',
      ips: ['127.0.0.1'],
    });
    await shot('lobby');
    s.phase = 'board';
    s.clue = null;
    s.turn = '';
    await show({ s });
    await shot('board');
    await p.locator('.adjust summary').first().click();
    await p.locator('[name=delta]').first().fill('100');
    await p.getByText('Apply', { exact: true }).first().click();
    s.phase = 'live';
    s.clue = g.jeopardy.categories[0].clues[0];
    s.turn = s.players[0].id;
    s.end = 20000;
    s.buzzes = s.players.slice(0, 3).map((x) => ({ id: x.id }));
    await show({ s });
    await shot('clue');
    await p.goto('about:blank');
    await p.goto('file://' + resolve('dist/display.html') + '#tv');
    await p.waitForFunction(() => typeof window.update === 'function');
    const history = s.players.map((p, i) => ({
      id: p.id,
      response: i % 2 ? 'What is Ecuador?' : 'What is Colombia?',
      wager: 100 + i * 100,
      right: i % 2 === 1,
    }));
    const final = {
      ...s,
      clue: null,
      turn: '',
      phase: 'review',
      history: history.slice(0, 6),
      finalists: s.players.slice(6).map((p) => p.id),
      step: 1,
    };
    await show({ s: final });
    await shot('review');
    assert.equal(await p.locator('.response').count(), 7);
    assert.equal(await p.locator('footer strong').count(), 6);
    await show({ s: { ...final, phase: 'finished', history, finalists: [] } });
    await shot('finished');
    assert.equal(await p.locator('.final-grid article').count(), 10);
    assert.equal(await p.locator('.scores>div').count(), 10);
    assert.ok(
      await p.evaluate(
        () => document.documentElement.scrollHeight <= innerHeight,
      ),
    );
    assert.deepEqual(errors, []);
  }
} finally {
  await browser.close();
}
