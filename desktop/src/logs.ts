import { appendFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import type { State } from './game';

export type RecordEvent = (
  event: string,
  data?: Record<string, unknown>,
) => void;
export const silent: RecordEvent = () => {};
const privateFields =
  /^(secret|nonce|apiKey|key|authorization|headers|rejoin|x-goog-api-key)$/i;

// Serialize before the next mutation, but never wait for disk on a buzz.
export class Logs {
  private tail = Promise.resolve();
  private boot = randomUUID();
  private sequence = 0;
  error = false;
  enabled = true;
  constructor(
    readonly directory: string,
    readonly version: string,
  ) {}
  open(kind: 'generation' | 'game', id: string, credential = ''): RecordEvent {
    if (!/^[a-z0-9-]+$/i.test(id)) return silent;
    const file = join(this.directory, kind + '-' + id + '.jsonl');
    return (event, data = {}) => {
      if (!this.enabled) return;
      try {
        const row = {
          schema: 1,
          version: this.version,
          boot: this.boot,
          seq: ++this.sequence,
          at: new Date().toISOString(),
          time: performance.timeOrigin + performance.now(),
          kind,
          id,
          event,
          data,
        };
        const line = JSON.stringify(row, (k, v) => {
          if (privateFields.test(k)) return undefined;
          if (typeof v !== 'string') return v;
          return (
            credential ? v.replaceAll(credential, '[redacted]') : v
          ).replace(/AIza[\w-]{30,}/g, '[redacted]');
        });
        this.tail = this.tail
          .then(async () => {
            await mkdir(this.directory, { recursive: true, mode: 0o700 });
            await appendFile(file, line + '\n', { mode: 0o600 });
          })
          .catch(() => {
            this.error = true;
          });
      } catch {
        this.error = true;
      }
    };
  }
  flush() {
    return this.tail;
  }
}
export function gameSnapshot(s: State) {
  const { game, players, nonce, ...state } = s;
  return {
    ...state,
    gameId: game.id,
    players: players.map(({ secret, ...player }) => player),
  };
}
