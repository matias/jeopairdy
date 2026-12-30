import type { GameConfig, Clue } from '../../shared/types';
import { randomUUID } from 'node:crypto';
export type Person = {
  id: string;
  name: string;
  score: number;
  secret: string;
  wager?: number;
  response?: string;
  penalty: number;
};
type Buzz = {
  id: string;
  time: number;
  received: number;
  tie: number;
  result?: boolean;
};
export type Phase =
  | 'lobby'
  | 'board'
  | 'read'
  | 'check'
  | 'blocked'
  | 'live'
  | 'reveal'
  | 'wagers'
  | 'finalRead'
  | 'write'
  | 'review'
  | 'finished';
export function session(game: GameConfig, seconds = 10) {
  return {
    room: randomUUID(),
    game,
    seconds,
    finalSeconds: 60,
    fill: null as null | { started: number; order: string[] },
    players: [] as Person[],
    round: 'jeopardy' as 'jeopardy' | 'doubleJeopardy',
    phase: 'lobby' as Phase,
    used: [] as string[],
    clue: null as Clue | null,
    turn: '',
    control: '',
    buzzes: [] as Buzz[],
    open: 0,
    end: 0,
    settle: 0,
    allowance: 100,
    nonce: '',
    ready: [] as string[],
    finalists: [] as string[],
    step: 0,
    revision: 0,
    history: [] as {
      id: string;
      wager: number;
      response: string;
      right: boolean;
    }[],
  };
}
export type State = ReturnType<typeof session>;
export function addPlayer(s: State, name: string) {
  name = name.trim().slice(0, 26);
  if (
    !name ||
    s.phase !== 'lobby' ||
    s.players.length >= 10 ||
    s.players.some((p) => p.name.toLowerCase() === name.toLowerCase())
  )
    throw Error('Use a unique name in an open lobby (10 players max).');
  const p = {
    name,
    id: randomUUID(),
    secret: randomUUID(),
    score: 0,
    penalty: 0,
  };
  s.players.push(p);
  return p;
}
export function resetClock(s: State) {
  s.open = s.end = s.settle = 0;
  s.ready = [];
  s.nonce = randomUUID();
  for (const p of s.players) p.penalty = 0;
}
export function schedule(s: State, now: number, delay: number) {
  s.phase = 'live';
  s.allowance = Math.min(180, Math.max(55, Math.ceil(delay * 1.5 + 30)));
  s.open = now + Math.max(300, s.allowance * 3);
  s.end = s.open + s.seconds * 1000;
}
export function tap(s: State, p: Person, time: number, now: number) {
  if (
    !['read', 'check', 'blocked', 'live'].includes(s.phase) ||
    !Number.isFinite(time) ||
    time > now ||
    s.buzzes.some((b) => b.id === p.id)
  )
    return 'closed';
  if (s.phase !== 'live' || time < s.open) {
    p.penalty = Math.max(p.penalty, time + 250);
    return 'early';
  }
  if (time < p.penalty) return 'locked';
  if (time >= s.end || now >= s.end + s.allowance) return 'closed';
  if (!s.buzzes.some((b) => b.result === undefined) && !s.turn)
    s.settle = now + s.allowance;
  s.buzzes.push({ id: p.id, time, received: now, tie: Math.random() });
  s.buzzes.sort((a, b) => a.time - b.time || a.tie - b.tie);
  return 'accepted';
}
export function advance(s: State, now: number) {
  if (s.phase === 'write' && now >= s.end) {
    s.phase = 'review';
    return true;
  }
  if (
    s.phase === 'check' &&
    (s.players.every((p) => s.ready.includes(p.id)) || now >= s.end)
  ) {
    if (s.ready.length < s.players.length) s.phase = 'blocked';
    else schedule(s, now, s.allowance);
    return true;
  }
  if (s.phase !== 'live' || s.turn) return false;
  const next = s.buzzes.find((b) => b.result === undefined);
  if (next && now >= Math.min(s.settle, s.end + s.allowance)) {
    s.turn = next.id;
    return true;
  }
  if (
    !next &&
    (now >= s.end + s.allowance || s.buzzes.length === s.players.length)
  ) {
    s.phase = 'reveal';
    return true;
  }
  return false;
}
function startBoard(s: State, now: number) {
  s.phase = 'board';
  const order = s.game[s.round].categories.flatMap((c) =>
    c.clues.map((q) => q.id),
  );
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  s.fill = { started: now, order };
}
export function host(
  s: State,
  action: string,
  id: string,
  now: number,
  delay = 50,
  amount = action === 'show' ? 60 : 0,
) {
  const p = s.players.find((x) => x.id === id);
  if (
    action === 'adjust' &&
    p &&
    Number.isSafeInteger(amount) &&
    Math.abs(amount) <= 100000 &&
    ['board', 'reveal', 'lobby'].includes(s.phase)
  ) {
    p.score += amount;
    return;
  }
  switch (s.phase) {
    case 'lobby':
      if (action === 'remove') s.players = s.players.filter((x) => x.id !== id);
      if (action === 'start' && s.players.length) startBoard(s, now);
      break;
    case 'board': {
      if (action === 'next' && s.round === 'jeopardy') {
        s.round = 'doubleJeopardy';
        startBoard(s, now);
        break;
      }
      if (action === 'final') {
        s.fill = null;
        s.finalists = s.players
          .filter((p) => p.score > 0)
          .sort((a, b) => a.score - b.score)
          .map((p) => p.id);
        s.phase = s.finalists.length ? 'wagers' : 'finished';
        break;
      }
      const clue = s.game[s.round].categories
        .flatMap((c) => c.clues)
        .find((c) => c.id === id);
      if (action === 'select' && clue && !s.used.includes(id)) {
        s.used.push(id);
        s.fill = null;
        s.clue = clue;
        s.buzzes = [];
        s.turn = '';
        resetClock(s);
        s.phase = 'read';
      }
      break;
    }
    case 'blocked':
      if (action === 'proceed') {
        schedule(s, now, delay);
        break;
      }
    // retry uses a fresh readiness challenge
    case 'read':
      if (action === 'unlock') {
        s.ready = [];
        s.nonce = randomUUID();
        s.phase = 'check';
        s.allowance = delay;
        s.end = now + 1200;
      }
      break;
    case 'live': {
      const b = s.buzzes.find((b) => b.id === id);
      if (
        !p ||
        !b ||
        id !== s.turn ||
        b.result !== undefined ||
        !['right', 'wrong'].includes(action)
      )
        break;
      b.result = action === 'right';
      p.score += (b.result ? 1 : -1) * s.clue!.value;
      s.turn = '';
      if (b.result) {
        s.control = id;
        s.phase = 'reveal';
      } else advance(s, now);
      break;
    }
    case 'reveal':
      if (action === 'board') {
        s.clue = null;
        s.phase = 'board';
        s.buzzes = [];
        resetClock(s);
      }
      break;
    case 'wagers':
      if (action === 'show') {
        if (!Number.isSafeInteger(amount) || amount < 1 || amount > 3600)
          throw Error('Use 1–3600 whole seconds for Final.');
        s.finalSeconds = amount;
        for (const x of s.players)
          if (s.finalists.includes(x.id)) x.wager ??= 0;
        s.phase = 'finalRead';
      }
      break;
    case 'finalRead':
      if (action === 'timer') {
        s.end = now + s.finalSeconds * 1000;
        s.phase = 'write';
      }
      break;
    case 'write':
      if (
        action === 'startReveals' &&
        s.finalists.length &&
        s.finalists.every(
          (id) => s.players.find((player) => player.id === id)?.response,
        )
      ) {
        s.end = now;
        s.phase = 'review';
      }
      break;
    case 'review':
      if (id !== s.finalists[0] || !p) break;
      if (action === 'uncover' && s.step < 2) {
        s.step++;
        break;
      }
      if (s.step === 2 && ['right', 'wrong'].includes(action)) {
        const right = action === 'right';
        p.score += (right ? 1 : -1) * (p.wager ?? 0);
        s.history.push({
          id,
          wager: p.wager ?? 0,
          response: p.response || 'No response',
          right,
        });
        s.step = 0;
        s.finalists.shift();
        if (!s.finalists.length) s.phase = 'finished';
      }
      break;
  }
}
export function submit(s: State, p: Person, value: unknown, now: number) {
  if (!s.finalists.includes(p.id)) return false;
  if (
    s.phase === 'wagers' &&
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= p.score
  ) {
    p.wager = value;
    return true;
  }
  if (
    s.phase === 'write' &&
    now < s.end &&
    typeof value === 'string' &&
    value.trim()
  ) {
    p.response = value.trim().slice(0, 300);
    return true;
  }
  return false;
}
export function recover(s: State, now: number) {
  s.finalSeconds ??= 60;
  if (['check', 'blocked'].includes(s.phase)) {
    s.phase = 'read';
    resetClock(s);
  }
  if (s.phase === 'live') {
    if (!s.buzzes.length) {
      s.phase = 'read';
      resetClock(s);
    } else {
      s.end = now - s.allowance;
      s.settle = now;
      advance(s, now);
    }
  }
  if (s.phase === 'write') s.phase = 'finalRead';
  return s;
}
