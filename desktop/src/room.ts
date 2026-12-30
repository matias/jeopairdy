import { fileURLToPath } from 'node:url';
declare const LOCAL_AUDIO: string;
const cues = [
  'jeopardy-intro-full.ogg',
  'jeopardy-think.mp3',
  'jeopardy-times-up.mp3',
  'jeopardy-board-fill.mp3',
];
import { silent, gameSnapshot, type RecordEvent } from './logs';
import { createServer } from 'node:http';
import { createReadStream, readFileSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { join } from 'node:path';
import { WebSocketServer, WebSocket } from 'ws';
import {
  addPlayer,
  advance,
  host,
  submit,
  tap,
  type State,
  type Person,
} from './game';
export const clock = () => performance.timeOrigin + performance.now();
export function addresses() {
  return Object.values(networkInterfaces())
    .flat()
    .filter((n) => n && !n.internal && n.family === 'IPv4')
    .map((n) => n!.address);
}
type Peer = {
  socket: WebSocket;
  id?: string;
  samples: { offset: number; rtt: number; at: number }[];
  sent: number;
  last: number;
};
export function phoneState(s: State, p: Person) {
  return {
    room: s.room,
    phase: s.phase,
    name: p.name,
    score: p.score,
    clueId: s.clue?.id,
    nonce: s.nonce,
    turn: s.turn === p.id,
    queued: s.buzzes.some((b) => b.id === p.id),
    penalty: p.penalty,
    open: s.open,
    end: s.end,
    eligible: s.finalists.includes(p.id),
    response: p.response,
    wager: p.wager,
    clue:
      s.clue?.clue ??
      (['finalRead', 'write', 'review', 'finished'].includes(s.phase)
        ? s.game.finalJeopardy.clue
        : ''),
    category:
      s.clue?.category ??
      (s.phase === 'wagers' ? s.game.finalJeopardy.category : ''),
  };
}
export class Room {
  peers = new Set<Peer>();
  displays = new Set<WebSocket>();
  speaker?: WebSocket;
  private local(req: import('node:http').IncomingMessage) {
    return (
      req.socket.remoteAddress === '127.0.0.1' &&
      req.headers.host === '127.0.0.1:' + this.port
    );
  }
  show(snapshot: { now: number; qr: string; s?: State; unanswered: boolean }) {
    for (const socket of this.displays)
      if (socket.readyState === WebSocket.OPEN)
        socket.send(
          JSON.stringify({
            ...snapshot,
            sound: this.speaker === socket,
          }),
        );
  }
  server = createServer((req, res) => {
    const file: Record<string, string> = {
      '/': 'phone.html',
      '/phone.css': 'phone.css',
      '/phone.js': 'phone.js',
    };
    const path = req.url?.split('?')[0] || '';
    if (this.local(req)) {
      Object.assign(file, {
        '/tv': 'display.html',
        '/display.css': 'display.css',
        '/display.js': 'display.js',
      });
      if (cues.some((c) => path === '/audio/' + c)) {
        res.setHeader(
          'Content-Type',
          path.endsWith('ogg') ? 'audio/ogg' : 'audio/mpeg',
        );
        createReadStream(fileURLToPath(new URL(path.slice(7), LOCAL_AUDIO)))
          .on('error', () =>
            res.headersSent ? res.destroy() : res.writeHead(404).end(),
          )
          .pipe(res);
        return;
      }
    }
    if (!Object.hasOwn(file, path)) {
      res.writeHead(404).end();
      return;
    }
    res.setHeader(
      'Content-Type',
      (path === '/' || path === '/tv'
        ? 'text/html'
        : path.endsWith('js')
          ? 'text/javascript'
          : 'text/css') + '; charset=utf-8',
    );
    res.setHeader('Cache-Control', 'no-store');
    res.end(readFileSync(join(this.dir, file[path])));
  });
  ws = new WebSocketServer({
    server: this.server,
    maxPayload: 4096,
    verifyClient: ({
      origin,
      req,
    }: {
      origin: string;
      req: import('node:http').IncomingMessage;
    }) =>
      (req.url !== '/tv' || this.local(req)) &&
      origin === 'http://' + req.headers.host &&
      [...addresses(), '127.0.0.1'].some(
        (a) => req.headers.host === a + ':' + this.port,
      ),
  });
  record: RecordEvent = silent;
  port = 0;
  interval?: NodeJS.Timeout;
  constructor(
    public dir: string,
    public state: State | undefined,
    public update: (persist: boolean) => void,
  ) {
    this.ws.on('connection', (socket, req) => {
      if (req.url === '/tv') {
        this.displays.add(socket);
        socket.on('error', () => socket.terminate());
        socket.on('close', () => {
          this.displays.delete(socket);
          if (this.speaker === socket) this.speaker = undefined;
          this.update(false);
        });
        socket.on('message', (raw) => {
          if (raw.toString() !== 'sound') return;
          this.speaker = socket;
          this.update(false);
        });
        this.update(false);
        return;
      }
      const peer: Peer = { socket, samples: [], sent: 0, last: clock() };
      this.peers.add(peer);
      socket.on('error', () => socket.terminate());
      socket.on('close', () => {
        if (this.peers.delete(peer) && peer.id)
          this.record('player.disconnected', { player: peer.id });
        this.update(false);
      });
      socket.on('message', (raw) => {
        try {
          this.receive(peer, JSON.parse(raw.toString()));
        } catch (e) {
          this.send(peer, {
            error: e instanceof Error ? e.message : 'Unable to join',
          });
        }
      });
      this.ping(peer);
    });
  }
  async start(port = 0) {
    await new Promise<void>((resolve, reject) => {
      this.server.once('error', reject);
      this.server.listen(port, '0.0.0.0', resolve);
    });
    const addr = this.server.address();
    if (addr && typeof addr !== 'string') this.port = addr.port;
    this.interval = setInterval(() => {
      const t = clock();
      if (this.state && advance(this.state, t)) {
        this.record('timer', { now: t, phase: this.state.phase });
        this.publish();
      }
      for (const peer of this.peers) {
        if (t - peer.last > 9000) {
          peer.socket.terminate();
          continue;
        }
        if (
          t - peer.sent >
          (peer.samples.length < 4 && peer.last >= peer.sent ? 160 : 1700)
        )
          this.ping(peer);
      }
    }, 15);
  }
  stop() {
    clearInterval(this.interval);
    this.disconnect();
    for (const socket of this.displays) socket.terminate();
    this.ws.close();
    this.server.close();
  }
  disconnect() {
    for (const p of this.peers) p.socket.terminate();
    this.peers.clear();
  }
  send(p: Peer, m: unknown) {
    if (p.socket.readyState === WebSocket.OPEN)
      p.socket.send(JSON.stringify(m));
  }
  ping(p: Peer) {
    p.sent = clock();
    this.send(p, { ping: p.sent });
  }
  sample(p: Peer) {
    return p.samples
      .filter((x) => clock() - x.at < 10000)
      .sort((a, b) => a.rtt - b.rtt)[0];
  }
  stats() {
    return [...this.peers]
      .filter((p) => p.id && this.sample(p))
      .map((p) => ({ id: p.id, rtt: Math.round(this.sample(p).rtt) }));
  }
  receive(peer: Peer, m: any) {
    const now = clock(),
      s = this.state;
    if (
      peer.last < peer.sent &&
      m.pong === peer.sent &&
      Number.isFinite(m.local)
    ) {
      peer.last = now;
      peer.samples.push({
        offset: (now + peer.sent) / 2 - m.local,
        rtt: now - peer.sent,
        at: now,
      });
      peer.samples = peer.samples.slice(-8);
      this.send(peer, { sync: this.sample(peer).offset });
      this.update(false);
      return;
    }
    if (!s || m.room !== s.room) {
      this.send(peer, { error: 'Scan the current QR code to join.' });
      return;
    }
    if (m.join && !peer.id) {
      if (m.rejoin && s.phase !== 'lobby') {
        const match = s.players.find((x) => x.secret === m.rejoin);
        if (!match) throw Error('Ask the host for a new reconnect code.');
        m.secret = match.secret;
      }
      const returning = s.players.find((x) => x.secret === m.secret);
      const player = returning ?? addPlayer(s, String(m.name || ''));
      for (const old of this.peers)
        if (old.id === player.id) {
          old.id = undefined;
          old.socket.close(4001);
        }
      peer.id = player.id;
      this.record(returning ? 'player.reconnected' : 'player.joined', {
        player: player.id,
        name: player.name,
      });
      this.send(peer, { secret: player.secret });
      this.publish();
      return;
    }
    const p = s.players.find((x) => x.id === peer.id);
    if (!p) return;
    if (
      m.tap !== undefined
        ? !s.clue || m.clueId !== s.clue.id
        : m.nonce !== s.nonce
    ) {
      this.record('stale', {
        player: p.id,
        kind: m.tap !== undefined ? 'tap' : m.ready ? 'ready' : 'submit',
      });
      return;
    }
    if (
      m.ready &&
      s.phase === 'check' &&
      this.sample(peer) &&
      now - peer.last < 3000 &&
      !s.ready.includes(p.id)
    ) {
      this.record('ready', { player: p.id, now, sample: this.sample(peer) });
      s.ready.push(p.id);
      this.publish();
    } else if (m.tap !== undefined) {
      const sample = this.sample(peer);
      const input = {
        player: p.id,
        clue: s.clue?.id,
        local: m.tap,
        received: now,
        sample,
        open: s.open,
        end: s.end,
      };
      if (!sample || !Number.isFinite(m.tap)) {
        this.record('tap', { ...input, result: 'expired' });
        this.send(peer, { result: 'expired' });
        return;
      }
      const t = Math.min(now, m.tap + sample.offset);
      if (t < now - 1000) {
        this.record('tap', { ...input, result: 'expired' });
        this.send(peer, { result: 'expired' });
        return;
      }
      const result = tap(s, p, t, now);
      this.record('tap', {
        ...input,
        time: t,
        result,
        penalty: p.penalty,
        settle: s.settle,
      });
      this.send(peer, { result, penalty: p.penalty });
      if (result === 'accepted') this.publish();
    } else if (m.value !== undefined) {
      const accepted = submit(s, p, m.value, now);
      this.record('submission', {
        player: p.id,
        phase: s.phase,
        now,
        accepted,
        value: accepted ? m.value : undefined,
      });
      if (accepted) this.publish();
    }
  }
  command(action: string, id: string, amount: number) {
    if (!this.state) return;
    const delay = Math.max(
      20,
      ...[...this.peers].flatMap((p) => p.samples.slice(-4).map((x) => x.rtt)),
    );
    const now = clock();
    this.record('host', {
      action,
      id,
      amount,
      now,
      delay,
      phase: this.state.phase,
    });
    host(this.state, action, id, now, delay, amount);
    if (action === 'remove')
      for (const p of this.peers) if (p.id === id) p.socket.close(4001);
    this.publish();
  }
  publish() {
    const s = this.state;
    if (!s) return;
    s.revision++;
    this.record('state', { state: gameSnapshot(s) });
    for (const peer of this.peers) {
      const p = s.players.find((x) => x.id === peer.id);
      if (p) this.send(peer, { state: phoneState(s, p) });
    }
    this.update(true);
  }
}
