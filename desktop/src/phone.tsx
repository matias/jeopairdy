import React, { useState, useEffect, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import type { phoneState } from './room';
import './style.css';
import { JeopardyTitle } from '../../components/JeopardyTitle';
const room = location.search.slice(1),
  rejoin = location.hash.slice(1),
  key = 'player:' + room;
function Phone() {
  const [s, set] = useState<ReturnType<typeof phoneState>>(),
    [status, connect] = useState('Connecting…'),
    [name, rename] = useState(''),
    [message, flash] = useState(''),
    [offset, sync] = useState<number>(),
    [now, tick] = useState(0);
  const ws = useRef<WebSocket>(),
    timer = useRef<number>(),
    held = useRef(false);
  function send(data: object) {
    if (ws.current?.readyState === 1)
      ws.current.send(JSON.stringify({ room, ...data }));
  }
  useEffect(() => {
    let done = false,
      retry: number,
      last = performance.now();
    function init() {
      const socket = (ws.current = new WebSocket('ws://' + location.host));
      socket.onopen = () => {
        last = performance.now();
        connect('');
        const secret = localStorage.getItem(key);
        if (secret || rejoin) send({ join: true, secret, rejoin });
      };
      socket.onclose = (e) => {
        sync(undefined);
        set(undefined);
        if (e.code === 4001) {
          connect('Session ended. Scan the QR code to rejoin.');
          localStorage.removeItem(key);
          return;
        }
        connect('Reconnecting…');
        if (!done) retry = window.setTimeout(init, 800);
      };
      socket.onmessage = (e) => {
        const m = JSON.parse(e.data);
        if (m.ping) {
          last = performance.now();
          send({ pong: m.ping, local: last });
        }
        if (m.sync !== undefined) sync(m.sync);
        if (m.secret) {
          localStorage.setItem(key, m.secret);
          if (location.hash)
            history.replaceState(null, '', location.pathname + location.search);
        }
        if (m.error) {
          flash(m.error);
          if (!s) localStorage.removeItem(key);
        }
        if (m.state) {
          set(m.state);
          flash('');
        }
        if (m.result) {
          set(
            (prev) => prev && { ...prev, penalty: m.penalty || prev.penalty },
          );
          flash(
            m.result === 'early'
              ? ''
              : m.result === 'locked'
                ? ''
                : m.result === 'accepted'
                  ? 'Buzzed in'
                  : m.result === 'expired'
                    ? 'Try again'
                    : 'Closed',
          );
          clearTimeout(timer.current);
          timer.current = window.setTimeout(() => flash(''), 450);
        }
      };
    }
    init();
    const watch = setInterval(() => {
      if (performance.now() - last > 6000 && ws.current?.readyState === 1)
        ws.current.close();
    }, 1000);
    return () => {
      done = true;
      clearInterval(watch);
      clearTimeout(retry);
      ws.current?.close();
    };
  }, []);
  useEffect(() => {
    const id = setInterval(() => tick(performance.now() + (offset ?? 0)), 25);
    return () => clearInterval(id);
  }, [offset]);
  useEffect(() => {
    if (s?.phase === 'check' && offset !== undefined && !document.hidden)
      send({ ready: true, nonce: s.nonce });
  }, [s?.phase, s?.nonce, offset]);
  useEffect(() => {
    const reset = () => (held.current = false);
    window.addEventListener('pointerup', reset);
    window.addEventListener('pointercancel', reset);
    window.addEventListener('blur', reset);
    return () => {
      window.removeEventListener('pointerup', reset);
      window.removeEventListener('pointercancel', reset);
      window.removeEventListener('blur', reset);
    };
  }, []);
  const active =
    s?.phase === 'live' && offset !== undefined && now >= s.open && now < s.end;
  const early = !!s && now < s.penalty;
  const opening =
    active && !early && !s.turn && !s.queued && !status ? s.nonce : undefined;
  const lastPulse = useRef<string>();
  useEffect(() => {
    if (!opening || lastPulse.current === opening) return;
    lastPulse.current = opening;
    try {
      navigator.vibrate?.(50);
    } catch {
      // Browser policy can block optional haptics.
    }
  }, [opening]);
  if (status)
    return (
      <main className="phone">
        <h2>{status}</h2>
      </main>
    );
  if (!s)
    return (
      <main className="phone">
        <JeopardyTitle />
        <h2>Join Game</h2>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            send({ join: true, name });
          }}
        >
          <input
            required
            maxLength={26}
            placeholder="Enter your name"
            value={name}
            onChange={(e) => rename(e.target.value)}
          />
          <button>Join</button>
        </form>
        {message}
      </main>
    );
  const closed = s.phase === 'reveal' || (s.phase === 'live' && now >= s.end);
  const label = s.turn
    ? 'Your turn!'
    : s.queued
      ? 'Buzzed in'
      : closed
        ? 'Closed'
        : early
          ? 'Too soon!'
          : message || (active ? 'Buzz in!' : 'Wait');
  const writing = s.phase === 'write',
    wager = s.phase === 'wagers';
  function press(t: number) {
    if (held.current || !s || s.queued || offset === undefined) return;
    held.current = true;
    send({ tap: t, nonce: s.nonce, clueId: s.clueId });
    flash('Sending…');
  }
  return (
    <main className="phone">
      <header>
        <b>{s.name}</b>
        <strong>${s.score}</strong>
      </header>
      <small>{s.category || 'Jeopairdy'}</small>
      <p>{s.clue}</p>
      {['lobby', 'board', 'finished'].includes(s.phase) ? (
        <h2>
          {s.phase === 'finished'
            ? 'Game over'
            : s.phase === 'board'
              ? 'Wait for the clue...'
              : 'Waiting for the game to start...'}
        </h2>
      ) : (wager || writing) && s.eligible ? (
        <form
          key={s.phase}
          onSubmit={(e) => {
            e.preventDefault();
            const input = new FormData(e.currentTarget).get('value');
            send({ nonce: s.nonce, value: wager ? Number(input) : input });
          }}
        >
          <h2>
            {wager
              ? 'Wager up to $' + s.score
              : Math.max(0, Math.ceil((s.end - now) / 1000)) + 's left'}
          </h2>
          <input
            required
            name="value"
            defaultValue={wager ? s.wager : s.response}
            type={wager ? 'number' : 'text'}
            min="0"
            max={s.score}
            maxLength={300}
            placeholder={wager ? 'Wager' : 'Your answer'}
          />
          <button>Submit</button>
          <p>
            {(wager ? s.wager : s.response) !== undefined
              ? 'Saved · ' + (wager ? s.wager : s.response)
              : ''}
          </p>
        </form>
      ) : ['read', 'check', 'blocked', 'live', 'reveal'].includes(s.phase) ? (
        <>
          <button
            className={
              'buzz ' +
              (s.turn
                ? 'turn'
                : s.queued
                  ? 'sent'
                  : closed
                    ? 'closed'
                    : early
                      ? 'early'
                      : active
                        ? 'go'
                        : '')
            }
            draggable={false}
            onContextMenu={(e) => e.preventDefault()}
            onPointerDown={(e) => {
              e.preventDefault();
              if (e.isPrimary) press(e.timeStamp);
            }}
            onKeyDown={(e) => {
              if (!e.repeat && [' ', 'Enter'].includes(e.key))
                press(e.timeStamp);
            }}
            onKeyUp={() => (held.current = false)}
          >
            <span>{label}</span>
          </button>
          <p>
            {active
              ? Math.ceil((s.end - now) / 1000) + 's left'
              : closed
                ? 'Buzzers closed'
                : 'Wait for the clue...'}
          </p>
        </>
      ) : (
        <h2>Final Jeopardy</h2>
      )}
    </main>
  );
}
createRoot(document.getElementById('root')!).render(<Phone />);
