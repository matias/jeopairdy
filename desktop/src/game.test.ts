import { test } from 'node:test';
import assert from 'node:assert/strict';
import { example, normalize, empty, compile, allPairs } from './config';
import {
  addPlayer,
  advance,
  host,
  recover,
  session,
  submit,
  tap,
} from './game';
import { phoneState } from './room';
import { generate, flags, type Ask } from './generate';
import { Store } from './store';
function start() {
  const s = session(example());
  const [a, b, c] = ['A', 'B', 'C'].map((x) => addPlayer(s, x));
  host(s, 'start', '', 0);
  host(s, 'select', 'jeopardy0-0', 0);
  host(s, 'unlock', '', 100);
  s.ready = s.players.map((x) => x.id);
  advance(s, 110);
  return { s, a, b, c, t: s.open };
}
test('one shared opening, repeated early taps and no queued holds', () => {
  const { s, a, b, t } = start();
  assert.equal(tap(s, a, t - 150, t + 1), 'early');
  assert.equal(tap(s, a, t - 50, t + 3), 'early');
  assert.equal(tap(s, a, t + 199, t + 201), 'locked');
  assert.equal(s.buzzes.length, 0);
  assert.equal(tap(s, a, t + 200, t + 210), 'accepted');
  assert.equal(tap(s, a, t + 202, t + 212), 'closed');
  assert.equal(tap(s, b, t, t + 20), 'accepted');
  advance(s, t + 500);
  assert.equal(s.turn, b.id);
});
test('reversed arrival, no displacement and queued players after zero', () => {
  const { s, a, b, c, t } = start();
  tap(s, b, t + 20, t + 21);
  tap(s, a, t + 10, t + 35);
  advance(s, t + 40);
  assert.equal(s.turn, '');
  advance(s, t + 150);
  assert.equal(s.turn, a.id);
  tap(s, c, t + 900, t + 901);
  advance(s, s.end + 500);
  assert.equal(s.turn, a.id);
  host(s, 'wrong', a.id, s.end + 600);
  host(s, 'wrong', a.id, s.end + 610);
  assert.equal(a.score, -200);
  assert.equal(s.turn, b.id);
  host(s, 'wrong', b.id, s.end + 620);
  assert.equal(s.turn, c.id);
  host(s, 'right', c.id, s.end + 640);
  assert.equal(s.phase, 'reveal');
  assert.equal(c.score, 200);
});
test('empty queue after incorrect and boundary drain', () => {
  const { s, a, b, c, t } = start();
  tap(s, a, t, t + 1);
  advance(s, t + 300);
  host(s, 'wrong', a.id, t + 400);
  assert.equal(s.phase, 'live');
  advance(s, s.end);
  assert.equal(tap(s, c, s.end, s.end + 1), 'closed');
  assert.equal(tap(s, b, s.end - 2, s.end + 20), 'accepted');
  advance(s, s.end + 200);
  assert.equal(s.turn, b.id);
  assert.equal(tap(s, c, s.end - 1, s.end + 500), 'closed');
});
test('no buzzes and readiness failure', () => {
  const { s } = start();
  advance(s, s.end + s.allowance);
  assert.equal(s.phase, 'reveal');
  host(s, 'board', '', 25000);
  host(s, 'select', 'jeopardy0-1', 25000);
  host(s, 'unlock', '', 25001);
  advance(s, 27000);
  assert.equal(s.phase, 'blocked');
  host(s, 'proceed', '', 28000);
  assert.ok(s.open > 28000);
});
test('exact ties do not duplicate turns, recovery preserves the winner and does not send solutions', () => {
  const { s, a, b, t } = start();
  tap(s, a, t, t);
  tap(s, b, t, t);
  advance(s, t + 300);
  assert.ok(s.turn === a.id || s.turn === b.id);
  const db = new Store(':memory:');
  db.put('live', s);
  const copy = recover(db.get('live', s), 100000);
  db.db.close();
  assert.equal(copy.turn, s.turn);
  assert.equal(
    JSON.stringify(phoneState(copy, a)).includes(s.clue!.answer),
    false,
  );
  assert.ok(!('game' in phoneState(copy, b)));
});
test('ten players, validation and full two-board game with Final', () => {
  const s = session(normalize(example()), 5);
  for (let i = 0; i < 10; i++) addPlayer(s, 'P' + i);
  assert.throws(() => addPlayer(s, 'extra'));
  const a = s.players[0];
  host(s, 'start', '', 0);
  for (const round of [s.game.jeopardy, s.game.doubleJeopardy]) {
    for (const c of round.categories)
      for (const q of c.clues) {
        host(s, 'select', q.id, 0);
        host(s, 'unlock', '', 1);
        s.ready = s.players.map((p) => p.id);
        advance(s, 2);
        assert.equal(s.end - s.open, 5000);
        tap(s, a, s.open, s.open);
        advance(s, s.open + 500);
        host(s, 'right', a.id, s.open + 700);
        host(s, 'board', '', s.end);
      }
    host(s, 'next', '', 0);
  }
  assert.equal(s.used.length, 60);
  assert.equal(a.score, 54000);
  host(s, 'final', '', 0);
  assert.equal(submit(s, a, 54001, 0), false);
  submit(s, a, 2000, 0);
  host(s, 'show', '', 0);
  host(s, 'timer', '', 1);
  assert.equal(s.end, 60001);
  assert.equal(submit(s, a, 'Ecuador', 50000), true);
  assert.equal(submit(s, a, 'late', 60001), false);
  advance(s, 60001);
  host(s, 'uncover', a.id, 60002);
  host(s, 'uncover', a.id, 60003);
  host(s, 'right', a.id, 60004);
  assert.equal(s.phase, 'finished');
  assert.equal(a.score, 56000);
  assert.throws(() =>
    normalize({
      ...example(),
      finalJeopardy: { answer: '', clue: '', category: '' },
    }),
  );
});
test('giveaway and repeated solutions', () => {
  assert.deepEqual(
    flags(
      {
        clue: 'This city lies in New York State',
        answer: 'What is New York City?',
      },
      'Maps',
      [{ answer: 'New York City', clue: 'Big Apple' }],
    ),
    ['duplicate', 'possible giveaway'],
  );
});
test('failed second board resumes from saved first board, review and compilation', async () => {
  const d = empty();
  d.topics = 'test';
  const g = example();
  let calls = 0;
  const mock: Ask = async (prompt) => {
    if (prompt.includes('Solve each'))
      return {
        solutions: JSON.parse(prompt.slice(prompt.indexOf(' for [') + 5)),
      };
    if (prompt.includes('Independent trivia')) return { issues: [] };
    if (prompt.includes('Write a replacement'))
      return { clue: 'new ' + calls, answer: 'alternate ' + calls++ };
    if (prompt.includes('five distinct Final'))
      return { candidates: Array(5).fill(g.finalJeopardy) };
    if (prompt.includes('Choose the best')) return { index: 2 };
    if (prompt.includes('Double Jeopairdy')) throw Error('timeout');
    return g.jeopardy;
  };
  await assert.rejects(
    generate(d, mock, () => {}, false),
    /timeout/,
  );
  assert.equal(d.rounds.length, 1);
  await generate(
    d,
    async (p) => (p.includes('Double Jeopairdy') ? g.doubleJeopardy : mock(p)),
    () => {},
    false,
  );
  assert.equal(allPairs(compile(d)).length, 61);
});
test('restart recovers a pending answer and separate replayable content from disk', async () => {
  const { mkdtemp, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dir = await mkdtemp(join(tmpdir(), 'jeopairdy-db-'));
  try {
    const file = join(dir, 'game.sqlite');
    const { s, a, t } = start();
    const db = new Store(file);
    db.put('library', [s.game]);
    tap(s, a, t + 10, t + 15);
    db.put('live', s);
    db.db.close();
    const fresh = new Store(file);
    const restored = recover(fresh.get('live', s), t + 5000);
    assert.equal(restored.turn, a.id);
    assert.equal(session(fresh.get('library', [s.game])[0]).used.length, 0);
    fresh.db.close();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
test('the host can bypass a failed audit but cannot save a malformed board', async () => {
  const d = empty(),
    g = example();
  d.topics = 'Dinner';
  d.rounds = [g.jeopardy.categories, g.doubleJeopardy.categories];
  d.candidates = [g.finalJeopardy];
  await generate(
    d,
    async () => {
      throw Error('unexpected request');
    },
    () => {},
    false,
    true,
  );
  assert.match(d.notes[0], /Warning/);
  assert.equal(compile(d).finalJeopardy.answer, 'Ecuador');
  d.rounds[1][3].clues.pop();
  assert.throws(() => compile(d));
});
test('thirty issues get one batch and resume directly at the recheck', async () => {
  const d = empty();
  d.topics = 'test';
  d.pending = example().jeopardy.categories;
  const indices = Array.from({ length: 30 }, (_, index) => ({ index }));
  let calls = 0;
  await assert.rejects(
    generate(
      d,
      async (prompt) => {
        calls++;
        if (calls === 1) return { solutions: indices };
        if (calls === 2)
          return {
            issues: indices.map((x) => ({ ...x, reason: 'ambiguous' })),
          };
        if (calls === 3) {
          assert.match(prompt, /flagged index/);
          return {
            replacements: indices.map(({ index }) => ({
              index,
              clue: 'Revised ' + index,
              answer: 'Response ' + index,
            })),
          };
        }
        throw Error('interrupted');
      },
      () => {},
      false,
    ),
    /interrupted/,
  );
  assert.equal(calls, 4);
  assert.equal(d.pending[5].clues[4].clue, 'Revised 29');
  await assert.rejects(
    generate(
      d,
      async (prompt) => {
        calls++;
        if (calls === 5) {
          assert.match(prompt, /^Independent trivia/);
          return { issues: [{ index: 29, reason: 'still ambiguous' }] };
        }
        assert.match(prompt, /Double Jeopairdy/);
        throw Error('next board');
      },
      () => {},
      false,
    ),
    /next board/,
  );
  assert.equal(d.reviews?.[0].filter((m) => m === 'checked').length, 29);
  assert.equal(d.reviews?.[0][29], 'warning');
});
test('Final locks wagers and duration on reveal, then accepts revisions until the chosen deadline', () => {
  const s = session(example()),
    a = addPlayer(s, 'A'),
    b = addPlayer(s, 'B'),
    c = addPlayer(s, 'C');
  a.score = 500;
  b.score = 200;
  host(s, 'start', '', 0);
  host(s, 'final', '', 0);
  assert.deepEqual(s.finalists, [b.id, a.id]);
  assert.equal(phoneState(s, a).clue, '');
  assert.equal(submit(s, c, 0, 0), false);
  assert.equal(submit(s, a, 250, 0), true);
  for (const n of [0, 1.5, NaN, 3601])
    assert.throws(() => host(s, 'show', '', 0, 0, n));
  assert.equal(s.phase, 'wagers');
  host(s, 'show', '', 0, 0, 15);
  assert.equal(phoneState(s, b).wager, 0);
  assert.equal(submit(s, a, 200, 1), false);
  assert.equal(phoneState(s, a).clue, s.game.finalJeopardy.clue);
  assert.equal(submit(s, a, 'early', 1), false);
  host(s, 'timer', '', 100);
  assert.equal(s.end, 15100);
  assert.equal(submit(s, a, 'first', 300), true);
  assert.equal(submit(s, a, 'second', 15099), true);
  assert.equal(submit(s, a, 'late', 15100), false);
  assert.equal(phoneState(s, a).response, 'second');
  assert.equal(submit(s, c, 'ineligible', 300), false);
  const resumed = recover(structuredClone(s), 20000);
  host(resumed, 'timer', '', 20000);
  assert.equal(resumed.end, 35000);
  advance(s, 15100);
  assert.equal(s.phase, 'review');
});

test('both rounds get a fresh fill order and use the ten-second default', () => {
  const s = session(example());
  addPlayer(s, 'Player');
  assert.equal(s.seconds, 10);
  for (const [action, now] of [
    ['start', 100],
    ['next', 5000],
  ] as const) {
    host(s, action, '', now);
    assert.equal(s.fill?.started, now);
    assert.deepEqual(
      new Set(s.fill?.order),
      new Set(
        s.game[s.round].categories.flatMap((c) => c.clues.map((q) => q.id)),
      ),
    );
  }
  host(s, 'select', s.fill!.order[0], 8000);
  assert.equal(s.fill, null);
});

test('early Final review requires all finalists, locks edits and reveals nothing automatically', () => {
  const s = session(example());
  const a = addPlayer(s, 'A'),
    b = addPlayer(s, 'B');
  addPlayer(s, 'Spectator');
  a.score = 100;
  b.score = 200;
  host(s, 'start', '', 0);
  host(s, 'final', '', 1);
  host(s, 'show', '', 2);
  host(s, 'timer', '', 3);
  submit(s, a, 'first', 4);
  submit(s, b, ' ', 5);
  host(s, 'startReveals', '', 6);
  assert.equal(s.phase, 'write');
  submit(s, b, 'second', 7);
  assert.equal(submit(s, a, 'revised', 8), true);
  assert.equal(s.phase, 'write');
  host(s, 'startReveals', '', 9);
  assert.equal(s.phase, 'review');
  assert.equal(s.step, 0);
  assert.equal(s.end, 9);
  assert.equal(submit(s, b, 'late', 10), false);
  assert.equal(phoneState(s, a).response, 'revised');
});

test('recent answers prioritize frequent solutions and bound prompt size', async () => {
  const { avoidList } = await import('./generate');
  const names = avoidList([
    ['Paris', 'Who is Taylor Swift?', 'What is a platypus?', '2'],
    ['Taylor Swift', 'What is the Platypus?'],
    Array.from({ length: 150 }, (_, i) => 'City ' + i),
  ]);
  assert.equal(names.length, 120);
  assert.deepEqual(names.slice(0, 3), ['taylor swift', 'platypus', 'paris']);
  assert.ok(!names.includes('2'));
});
test('a repeated answer triggers one batch repair even when the model misses it', async () => {
  const d = empty();
  d.reviewFirst = true;
  d.variety = { angle: 'Test', avoid: ['milky way'] };
  let fixes = 0;
  await generate(
    d,
    async (prompt) => {
      if (prompt.startsWith('Solve each'))
        return {
          solutions: Array.from({ length: 30 }, (_, index) => ({ index })),
        };
      if (prompt.startsWith('Independent trivia')) return { issues: [] };
      if (prompt.includes('Write a replacement')) {
        fixes++;
        assert.match(prompt, /recently used answer/);
        return {
          replacements: [
            {
              index: 2,
              answer: 'What is Andromeda?',
              clue: 'A nearby spiral galaxy',
            },
          ],
        };
      }
      return example().jeopardy;
    },
    () => {},
    false,
  );
  assert.equal(fixes, 1);
  assert.equal(d.rounds[0][0].clues[2].answer, 'What is Andromeda?');
});
test('thinking settings have model-specific options and safe defaults', async () => {
  const { thinkingLevel } = await import('./thinking');
  assert.equal(thinkingLevel('gemini-helium'), 'LOW');
  assert.equal(thinkingLevel('gemini-4-hydrogen', 'MEDIUM'), 'MEDIUM');
  assert.throws(() => thinkingLevel('gemini-4-hydrogen', 'MINIMAL'));
  assert.equal(thinkingLevel('gemini-helium', 'MINIMAL'), 'MINIMAL');
  assert.equal(thinkingLevel('custom'), undefined);
});

test('spoken clue targets include spaces and allow exactly 20 words and 119 characters', async () => {
  const { lengthIssues } = await import('./generate');
  const boundary = Array(20).fill('abcde').join(' ');
  assert.equal(boundary.length, 119);
  assert.deepEqual(lengthIssues(boundary), []);
  assert.equal(lengthIssues(boundary + '.').length, 1);
  assert.equal(lengthIssues('hi '.repeat(21).trim()).length, 1);
});
test('overlong clues enter the existing repair batch once and persistent issues stay playable', async () => {
  const d = empty();
  d.reviewFirst = true;
  const board = example().jeopardy;
  board.categories[0].clues[0].clue = 'far '.repeat(21).trim();
  let batches = 0;
  await generate(
    d,
    async (prompt) => {
      if (prompt.startsWith('Solve each'))
        return {
          solutions: Array.from({ length: 30 }, (_, index) => ({ index })),
        };
      if (prompt.startsWith('Independent trivia')) return { issues: [] };
      assert.match(prompt, /Target 15 words/);
      if (prompt.includes('Write a replacement')) {
        batches++;
        assert.match(prompt, /Too long/);
        return {
          replacements: [{ index: 0, clue: 'x'.repeat(120), answer: 'Sun' }],
        };
      }
      return board;
    },
    () => {},
    false,
  );
  assert.equal(batches, 1);
  assert.equal(d.reviews?.[0][0], 'warning');
  assert.equal(d.rounds[0][0].clues[0].clue.length, 120);
});
