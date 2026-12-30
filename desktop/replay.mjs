// Offline only. Never send a logged prompt back to Gemini.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
const require = createRequire(import.meta.url);
const { generate, writeGrid } = require('./src/generate.ts');
const { compile } = require('./src/config.ts');
const file = process.argv[2];
if (!file) throw Error('Pass a Jeopairdy JSONL file path.');
const events = readFileSync(file, 'utf8')
  .trim()
  .split('\n')
  .map((line) => JSON.parse(line));
const first = events[0];
if (first.event === 'legacy.draft') {
  console.log(
    'Partial checkpoint only:',
    first.draft.rounds.length,
    'reviewed boards,',
    first.draft.pending?.length ?? 0,
    'pending categories',
  );
} else if (first.kind === 'game') {
  const names = new Map();
  let prior = '';
  for (const { at, event, data: d } of events) {
    const s = d.state;
    if (s) {
      for (const p of s.players) names.set(p.id, p.name);
      const scores = s.players.map((p) => p.name + ' ' + p.score).join(', ');
      const summary = [
        s.phase,
        s.round,
        s.clue?.category,
        s.clue?.value,
        names.get(s.turn),
        scores,
      ]
        .filter(Boolean)
        .join(' · ');
      if (summary !== prior) console.log(at, summary);
      prior = summary;
    } else if (event === 'tap') {
      console.log(
        at,
        names.get(d.player),
        d.result,
        'tap vs open',
        Math.round(d.time - d.open),
        'ms, received',
        Math.round(d.received - d.open),
        'ms, RTT',
        Math.round(d.sample?.rtt),
        'ms',
      );
    } else
      console.log(at, event, d.action ?? '', names.get(d.player || d.id) ?? '');
  }
} else {
  const { action, input, settings } = first.data;
  for (const { at, event, data } of events)
    console.log(
      at,
      event,
      data.step ?? data.model ?? data.message ?? '',
      data.call ?? '',
      data.status ?? '',
    );
  if (
    !['sample', 'generate', 'skip'].includes(action) ||
    events.some((e) => e.event === 'failure' || e.event === 'cancelled') ||
    !events.some((e) => e.event === 'end')
  ) {
    console.log('Timeline only. No completed generation to reproduce.');
  } else {
    const requests = events.filter((e) => e.event === 'model.request');
    const responses = events.filter((e) => e.event === 'model.response');
    let i = 0;
    async function ask(prompt, review = false, search = false) {
      const req = requests[i++]?.data;
      if (
        !req ||
        req.body.contents[0].parts[0].text !==
          prompt + '\nRespond only with valid JSON.' ||
        req.role !== (review ? 'review' : 'generation') ||
        !!req.body.tools !== search
      )
        throw Error(
          'Prompt or settings differ at call ' +
            i +
            '. Check the app version and redactions.',
        );
      const r = responses.find((e) => e.data.call === req.call)?.data;
      if (!r?.raw) throw Error('Missing response for ' + req.call);
      const data = JSON.parse(
        r.raw
          .trim()
          .replace(/^\x60{3}(json)?\s*/i, '')
          .replace(/\x60{3}$/, ''),
      );
      if (search && !r.grounding?.length) data.unverified = true;
      return data;
    }
    const supported = [3, 4].includes(first.data.pipeline);
    if (first.data.pipeline === 3) input.legacyLength = true;
    const legacy = !supported && action !== 'sample';
    if (action === 'sample' && !supported) {
      console.log('Legacy preview timeline only.');
    } else if (action === 'sample')
      assert.deepEqual(
        await writeGrid(input, ask, true),
        events.find((e) => e.event === 'sample').data.sample,
      );
    else {
      const draft = legacy
        ? events.find((e) => e.event === 'stage' && e.data.step === 'Ready')
            .data.draft
        : input;
      if (!legacy)
        await generate(
          input,
          ask,
          () => {},
          settings.search,
          action === 'skip',
        );
      const paused = events.find((e) => e.event === 'approval');
      if (paused) {
        assert.deepEqual(draft.rounds, paused.data.draft.rounds);
        assert.deepEqual(draft.notes, paused.data.draft.notes);
        assert.equal(draft.awaitingApproval, true);
      } else {
        const result = compile(draft);
        const { game, notes } = events.find((e) => e.event === 'compiled').data;
        for (const k of [
          'jeopardy',
          'doubleJeopardy',
          'finalJeopardy',
          'metadata',
        ])
          assert.deepEqual(result[k], game[k], 'Replay mismatch in ' + k);
        assert.deepEqual(draft.notes, notes, 'Review notes differ');
      }
    }
    if (legacy)
      console.log(
        'Verified legacy Ready checkpoint and review notes. Model calls were not replayed.',
      );
    else if (supported) {
      assert.equal(i, requests.length);
      console.log('Verified offline replay of', i, 'model calls.');
    }
  }
}
