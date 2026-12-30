import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { Logs, gameSnapshot } from './logs';
import { session, addPlayer } from './game';
import { empty, example, compile } from './config';
import { generate, gemini } from './generate';

test('game records are ordered, immutable and omit secrets', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'game-logs-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const logs = new Logs(dir, 'test');
  const state = session(example());
  const p = addPlayer(state, 'Ada');
  const log = logs.open('game', state.room);
  log('state', { state: gameSnapshot(state) });
  p.score = 300;
  log('state', { state: gameSnapshot(state) });
  logs.enabled = false;
  log('ignored');
  await logs.flush();
  const path = join(dir, 'game-' + state.room + '.jsonl');
  const raw = readFileSync(path, 'utf8');
  assert.equal(raw.includes(p.secret), false);
  assert.deepEqual(
    raw
      .trim()
      .split('\n')
      .map((s) => JSON.parse(s).data.state.players[0].score),
    [0, 300],
  );
  assert.equal(statSync(path).mode & 0o077, 0);
});
test('replay full generation from Gemini traces without network and capture invalid replies', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'generation-logs-'));
  const logs = new Logs(dir, 'test');
  const original = global.fetch;
  t.after(() => {
    global.fetch = original;
    rmSync(dir, { recursive: true, force: true });
  });
  const key = 'sensitive-token';
  const log = logs.open('generation', 'example', key);
  const d = empty();
  d.topics = 'Family';
  const board = example();
  const replies = [board.jeopardy, board.doubleJeopardy];
  let number = 0;
  global.fetch = async (_, opts) => {
    const prompt = JSON.parse(String(opts?.body)).contents[0].parts[0].text;
    let result;
    if (prompt.startsWith('Solve each'))
      result = {
        solutions: JSON.parse(
          prompt.slice(prompt.indexOf(' for [') + 5).split('\nRespond only')[0],
        ),
      };
    else if (prompt.startsWith('Independent trivia')) result = { issues: [] };
    else if (prompt.startsWith('Choose the best')) result = { index: 1 };
    else if (prompt.includes('Create five distinct Final'))
      result = { candidates: Array(5).fill(board.finalJeopardy) };
    else if (prompt.includes('Write a replacement'))
      result = {
        answer: 'Y' + ++number,
        clue: 'An alternative clue ' + number,
      };
    else result = replies.shift();
    return Response.json({
      modelVersion: 'test',
      candidates: [
        {
          content: {
            parts: [
              { thought: true, text: 'internal' },
              { text: JSON.stringify(result) },
            ],
          },
        },
      ],
    });
  };
  log('start', {
    pipeline: 3,
    action: 'generate',
    input: d,
    settings: { search: false },
  });
  await generate(d, gemini(key, 'test', 'test', log), () => {}, false);
  log('compiled', { game: compile(d), notes: d.notes });
  log('end');
  await logs.flush();
  const file = join(dir, 'generation-example.jsonl');
  assert.match(
    execFileSync(process.execPath, ['--import', 'tsx', 'replay.mjs', file], {
      encoding: 'utf8',
    }),
    /Verified offline replay/,
  );
  const errorLog = logs.open('generation', 'error', key);
  global.fetch = async () =>
    Response.json({
      candidates: [{ content: { parts: [{ text: 'invalid ' + key }] } }],
    });
  await assert.rejects(gemini(key, 'test', 'test', errorLog)('prompt'));
  await logs.flush();
  const raw = readFileSync(join(dir, 'generation-error.jsonl'), 'utf8');
  assert.match(raw, /model.error/);
  assert.match(raw, /invalid \[redacted\]/);
  assert.doesNotMatch(
    raw + readFileSync(file, 'utf8'),
    /internal|sensitive-token/,
  );
});
