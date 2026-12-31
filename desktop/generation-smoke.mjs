import { _electron } from 'playwright-core';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
const app = await _electron.launch({
  executablePath: resolve(
    process.env.JEOPAIRDY_RELEASE_DIR || 'release',
    'Jeopairdy.app/Contents/MacOS/Jeopairdy',
  ),
  args: ['--isolated-test'],
});
try {
  const h = await app.firstWindow();
  h.setDefaultTimeout(7000);
  let endSession = false;
  h.on('dialog', async (d) => {
    if (endSession && d.message().startsWith('End this session'))
      return d.accept();
    console.log(d.message());
    await d.dismiss();
  });
  await h.getByText('Saved Games').waitFor();
  await app.evaluate(({ safeStorage }) => {
    safeStorage.isEncryptionAvailable = () => true;
    safeStorage.encryptString = () => Buffer.from('mock');
    safeStorage.decryptString = () => 'mock';
    let n = 0,
      audits = 0;
    global.calls = 0;
    global.fetch = async (url, { body, signal }) => {
      global.calls++;
      const { contents, generationConfig } = JSON.parse(body);
      const prompt = contents[0].parts[0].text;
      if (
        n >= 2 &&
        audits >= 2 &&
        !prompt.startsWith('Solve each') &&
        !prompt.includes('Make it harder.')
      )
        throw Error('Feedback missing');
      const reviewer = /^(Solve each|Independent trivia|Choose the best)/.test(
        prompt,
      );
      if (
        !url.includes(reviewer ? 'gemini-helium:' : 'gemini-4-hydrogen:') ||
        generationConfig.thinkingConfig.thinkingLevel !==
          (reviewer ? 'MINIMAL' : 'MEDIUM')
      )
        throw Error('Wrong model settings');
      const payload = (text) => ({
        usageMetadata: { totalTokenCount: 100 },
        candidates: [{ content: { parts: [{ text }] } }],
      });
      let result;
      if (prompt.startsWith('Solve each'))
        result = {
          solutions: JSON.parse(
            prompt
              .split(' for [')
              .pop()
              .split('\nRespond')[0]
              .replace(/^/, '['),
          ),
        };
      else if (prompt.startsWith('Independent trivia')) {
        audits++;
        result = {
          issues: ([1, 3].includes(audits)
            ? [0, 12]
            : [2, 4].includes(audits)
              ? [12]
              : []
          ).map((index) => ({ index, reason: 'Ambiguous' })),
        };
      } else if (prompt.includes('Write a replacement at the same difficulty'))
        result = {
          clue: 'Fresh clue ' + audits,
          answer: 'Fresh answer ' + audits,
        };
      else if (prompt.includes('Write a replacement'))
        result = {
          replacements: [0, 12].map((index) => ({
            index,
            clue: 'Revision ' + index,
            answer: 'Changed ' + n + ' ' + index,
          })),
        };
      else if (prompt.includes('Create five distinct Final'))
        result = {
          candidates: Array.from({ length: 5 }, (_, i) => ({
            category: 'Geography',
            clue: 'The imaginary line ' + i,
            answer: 'Exampleland ' + audits + '-' + i,
          })),
        };
      else if (prompt.startsWith('Choose the best')) result = { index: 1 };
      else {
        if (!url.endsWith(':streamGenerateContent?alt=sse'))
          throw Error('Expected streaming');
        if (
          !prompt.includes('avoidPastAnswers') ||
          (n < 3 && !prompt.includes('milky way')) ||
          (n < 4 && !prompt.includes('kiwi'))
        )
          throw Error('missing library history');
        n++;
        if (n === 5 && !prompt.includes('Response 4-0-1'))
          throw Error('Missing previous second round');
        if (n === 3 && !prompt.includes('Response 2-0-1'))
          throw Error('Missing previous board');
        const raw = JSON.stringify({
          categories: Array.from({ length: 6 }, (_, i) => ({
            name: 'Category ' + n + '-' + i,
            clues: Array.from({ length: 5 }, (_, j) => ({
              clue:
                'A clue with "quotes" and {braces} ' + n + '-' + i + '-' + j,
              answer: 'Response ' + n + '-' + i + '-' + j,
            })),
          })),
        });
        const split = raw.indexOf('},{') + 2;
        return new Response(
          new ReadableStream({
            start(controller) {
              const send = (chunk) =>
                controller.enqueue(
                  new TextEncoder().encode(
                    'data: ' + JSON.stringify(payload(chunk)) + '\r\n\r\n',
                  ),
                );
              send(raw.slice(0, split));
              const finish = () => {
                send(raw.slice(split));
                controller.close();
              };
              signal.addEventListener('abort', () =>
                controller.error(signal.reason),
              );
              if (n <= 4) global.continueBoard = finish;
              else finish();
            },
          }),
          { headers: { 'Content-Type': 'text/event-stream' } },
        );
      }
      return Response.json(payload(JSON.stringify(result)));
    };
  });
  const click = (name) =>
    h.getByRole('button', { name: new RegExp('^' + name + '$', 'i') }).click();
  await app.evaluate(({ dialog, shell }) => {
    global.originalDialog = dialog.showMessageBox;
    global.requests = 0;
    dialog.showMessageBox = async (_, options) => {
      global.options = options;
      return { response: global.requests++ === 0 ? 1 : 0 };
    };
    shell.openExternal = async (url) => {
      global.keyLink = url;
    };
  });
  await click('Create Game');
  await h.waitForFunction(() => !document.querySelector('dialog'));
  await click('Create Game');
  await h.locator('[name=key]').waitFor();
  await app.evaluate(({ dialog }) => {
    dialog.showMessageBox = global.originalDialog;
  });
  assert.equal(
    await app.evaluate(() => global.options.buttons[0]),
    'Open Settings',
  );
  await h.getByRole('link', { name: /Google AI Studio/ }).click();
  assert.equal(
    await app.evaluate(() => global.keyLink),
    'https://aistudio.google.com/api-keys',
  );

  assert.equal(await h.getByLabel('Generation thinking').inputValue(), 'LOW');
  assert.equal(await h.getByLabel('Review thinking').inputValue(), 'LOW');
  await h.getByLabel('Generation thinking').selectOption('MEDIUM');
  await h.getByLabel('Review thinking').selectOption('MINIMAL');
  await h.locator('[name=key]').fill('mock');
  await click('Save settings');
  await h.getByText('Category preview').waitFor();
  await click('Close');
  await h.locator('dialog').waitFor({ state: 'detached' });
  await click('Settings');
  await h.locator('[name=seconds]').fill('30');
  await click('Forget key');
  await click('Cancel');
  await click('Settings');
  assert.equal(await h.locator('[name=seconds]').inputValue(), '10');
  await h.keyboard.press('Escape');
  await click('Create Game');
  const sheetBounds = await h.locator('.create-sheet').boundingBox();
  await h.locator('textarea').first().fill('Practice');
  await click('Generate first round');
  await h.getByText('Response 1-0-0', { exact: true }).waitFor();
  await h.getByText(/Receiving board/).waitFor();
  assert.equal(await h.locator('.ghost').count(), 29);
  assert.equal(await h.locator('.creation em').count(), 1);
  assert.equal(await h.locator('textarea').count(), 0);
  await click('Cancel');
  await h.getByText(/Generation cancelled/).waitFor();
  assert.equal(await h.locator('textarea').first().inputValue(), 'Practice');
  await click('Generate first round');
  await h.getByText('Response 2-0-0', { exact: true }).waitFor();
  await click('Pause');
  await h.getByText(/Pausing after this request/).waitFor();
  await app.evaluate(() => global.continueBoard());
  await h.getByText(/Paused · Solving board 1/).waitFor();
  assert.equal(await h.locator('.creation em').count(), 30);
  await click('Cancel');
  await h.getByText(/Generation cancelled/).waitFor();
  await click('Resume generation');
  await h.getByText('Review first round', { exact: true }).waitFor();
  const feedback = h.getByLabel('Feedback');
  assert.ok((await feedback.boundingBox()).height <= 36);
  await feedback.focus();
  assert.ok((await feedback.boundingBox()).height >= 70);
  await click('Too hard');
  await click('Too easy');
  assert.match(await h.getByLabel('Feedback').inputValue(), /^Make it harder/);
  await click('Regenerate first round');
  await h.getByText('Response 3-0-0', { exact: true }).waitFor();
  await app.evaluate(() => global.continueBoard());
  await h.getByText('Review first round', { exact: true }).waitFor();
  await h.keyboard.press('Escape');
  await h.getByText('Response 3-0-1', { exact: true }).waitFor();
  await click('Keep & continue');
  await h.getByText('Response 4-0-0', { exact: true }).waitFor();
  await click('Pause');
  await app.evaluate(() => global.continueBoard());
  await h.getByText(/Paused · Solving board 2/).waitFor();
  await click('Resume');
  await h.getByText('Review second round', { exact: true }).waitFor();
  await click('Regenerate second round');
  await h.getByText('Response 5-0-0', { exact: true }).waitFor();
  await h.getByText('Review second round', { exact: true }).waitFor();
  await click('Regenerate clue 8 in Double Jeopairdy');
  await h.getByText('Fresh answer 6', { exact: true }).waitFor();
  await click('Keep & continue');
  await h.getByText(/Game saved · 2,300 tokens/).waitFor();
  await h.locator('.creation').getByText('Exampleland 7-1').waitFor();
  assert.equal(await h.locator('.final-options section').count(), 4);
  await click('First Round');
  assert.equal(await h.locator('.creation .checked').count(), 29);
  assert.equal(await h.locator('.creation .warning').count(), 1);
  await h.getByText('Revision 12', { exact: true }).waitFor();
  await click('Double Jeopairdy');
  assert.equal(await h.locator('.creation .checked').count(), 30);
  await h.getByText('Fresh answer 6', { exact: true }).waitFor();
  await click('Final Jeopairdy');
  const calls = await app.evaluate(() => global.calls);
  assert.deepEqual(await h.locator('.create-sheet').boundingBox(), sheetBounds);
  await h.locator('.final-options button').first().click();
  await h
    .locator('.creation')
    .getByText('The imaginary line 0', { exact: true })
    .waitFor();
  await h.locator('.creation').getByText('Exampleland 7-0').waitFor();
  await h
    .locator('.final-options section')
    .filter({ hasText: 'Recommended' })
    .getByRole('button')
    .click();
  await h.locator('.creation').getByText('Exampleland 7-1').waitFor();
  assert.equal(await app.evaluate(() => global.calls), calls);
  await click('Generate five new Final clues');
  await h.locator('.creation').getByText('Exampleland 8-1').waitFor();
  await click('Start game');
  await click('Save & exit');
  await click('End Session');
  await h.getByRole('button', { name: 'Resume session' }).waitFor();
  endSession = true;
  await click('End Session');
  await h
    .getByRole('region', { name: 'Saved session' })
    .waitFor({ state: 'detached' });

  await h.getByText('Practice', { exact: true }).first().waitFor();
  assert.equal(
    await h
      .locator('.saved-game')
      .getByRole('button', { name: /^review$/i })
      .count(),
    0,
  );
  await app.evaluate(() => {
    global.fetch = async () => {
      global.unexpectedRequest = true;
      throw Error('Unexpected request');
    };
  });
  const edit = h
    .locator('.saved-game')
    .filter({ hasText: 'Practice' })
    .getByRole('button', { name: 'Edit' });
  const summary = h.locator('summary').filter({ hasText: 'Review notes (4)' });
  await edit.click();
  await summary.waitFor();
  assert.equal(await h.locator('details[open]').count(), 0);
  await summary.click();
  await h.locator('details p').filter({ hasText: 'Warning' }).waitFor();
  await h.getByLabel('Game name').fill('Friday trivia');
  await click('Save game');
  await h.locator('.topics summary').getByText('Friday trivia').waitFor();
  await edit.click();
  await summary.waitFor();
  assert.equal(await h.locator('details[open]').count(), 0);
  assert.equal(await h.getByLabel('Game name').inputValue(), 'Friday trivia');
  assert.equal(
    await h.getByLabel('Topics', { exact: true }).inputValue(),
    'Practice',
  );
  await click('Cancel');
  const row = h.locator('.saved-game').filter({ hasText: 'Practice' });
  await row.locator('.actions summary').click();
  assert.equal(await h.getByText('Use first round').count(), 0);
  await click('Reuse topics');
  await h.getByText('Category preview').waitFor();
  assert.equal(await h.locator('textarea').first().inputValue(), 'Practice');
  await click('Close');
  await click('Create Game');
  await h.getByText('Category preview').waitFor();
  assert.equal(await h.locator('textarea').first().inputValue(), '');
  await h.keyboard.press('Escape');
  await h.locator('dialog').waitFor({ state: 'detached' });
  assert.equal(await app.evaluate(() => !!global.unexpectedRequest), false);
  console.log(
    'Cancel, checkpoint recovery, pause, resume, streaming, separate thinking levels, answer history, batch rewrite, warning, tabs and saved game passed',
  );
} finally {
  await app.close();
}
