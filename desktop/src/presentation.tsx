import { useEffect, useLayoutEffect, useRef } from 'react';
import { JeopardyTitle } from '../../components/JeopardyTitle';
import type { Clue } from '../../shared/types';
import type { State } from './game';
import { audioManager } from '../../lib/audio';

declare const LOCAL_AUDIO: string;

// Play the host's existing local files from one window only.
export function useGameSound(
  s: State,
  enabled: boolean,
  unanswered = s.buzzes.length === 0,
) {
  const last = useRef<State['phase']>();
  const phase = s.phase;
  const emptyBoard = !s.game[s.round].categories.some((c) =>
    c.clues.some((q) => s.used.includes(q.id)),
  );

  useEffect(() => {
    const before = last.current;
    last.current = phase;
    if (!enabled) return;
    const cue =
      phase === 'lobby'
        ? 'intro-full.ogg'
        : phase === 'write'
          ? 'think.mp3'
          : phase === 'board' && emptyBoard
            ? 'board-fill.mp3'
            : phase === 'reveal' && before === 'live' && unanswered
              ? 'times-up.mp3'
              : null;
    if (!cue) return;
    const path =
      (location.protocol === 'http:' ? '/audio/' : LOCAL_AUDIO) +
      'jeopardy-' +
      cue;
    void audioManager.play(path, {
      loop: phase === 'lobby' || phase === 'write',
      volume: phase === 'lobby' ? 0.6 : 1,
    });
    return () => audioManager.stop(path);
  }, [phase, s.round, enabled, emptyBoard, unanswered]);
}

export function RoundHeading({ state: s }: { state: State }) {
  const final = ['wagers', 'finalRead', 'write', 'review', 'finished'].includes(
    s.phase,
  );
  return (
    <div className="masthead">
      <JeopardyTitle />
      {s.phase !== 'lobby' && (
        <b>
          {final
            ? 'FINAL JEOPARDY'
            : s.round === 'doubleJeopardy'
              ? 'DOUBLE JEOPARDY ROUND'
              : 'FIRST ROUND'}
        </b>
      )}
    </div>
  );
}

export function PublicClue({ clue, reveal }: { clue: Clue; reveal: boolean }) {
  const panel = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const el = panel.current!;
    const fit = () => {
      let low = 10,
        high = Math.min(innerWidth * 0.054, innerHeight * 0.09);
      while (high - low > 0.5) {
        const mid = (low + high) / 2;
        el.style.fontSize = mid + 'px';
        if (
          el.scrollHeight > el.clientHeight ||
          el.scrollWidth > el.clientWidth
        )
          high = mid;
        else low = mid;
      }
      el.style.fontSize = low + 'px';
    };
    const observer = new ResizeObserver(fit);
    observer.observe(el);
    fit();
    void document.fonts.ready.then(fit);
    return () => observer.disconnect();
  }, [clue.id, reveal]);
  return (
    <section className="stage public-clue" ref={panel}>
      <div>
        <small>{clue.category}</small>
        <span className="amount">${clue.value.toLocaleString('en-US')}</span>
        <h1>{clue.clue}</h1>
        {reveal && <h2 className="answer">{clue.answer}</h2>}
      </div>
    </section>
  );
}

// Keep the revealed text within its own cell even for long phone submissions.
function Fitted({ text }: { text: string }) {
  const node = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = node.current!;
    const fit = () => {
      el.style.fontSize = '';
      let high = parseFloat(getComputedStyle(el).fontSize),
        low = 8;
      if (
        el.scrollHeight <= el.clientHeight &&
        el.scrollWidth <= el.clientWidth
      )
        return;
      while (high - low > 0.5) {
        const mid = (low + high) / 2;
        el.style.fontSize = mid + 'px';
        if (
          el.scrollHeight > el.clientHeight ||
          el.scrollWidth > el.clientWidth
        )
          high = mid;
        else low = mid;
      }
      el.style.fontSize = low + 'px';
    };
    const observer = new ResizeObserver(fit);
    observer.observe(el);
    fit();
    void document.fonts.ready.then(fit);
    return () => observer.disconnect();
  }, [text]);
  return (
    <div className="fitted" ref={node}>
      <span>{text}</span>
    </div>
  );
}

export function FinalReveals({
  s,
  money,
}: {
  s: State;
  money: (amount: number) => string;
}) {
  const final = s.game.finalJeopardy;
  const ids = [...s.history.map((entry) => entry.id), ...s.finalists];
  const columns = ids.length > 5 ? Math.ceil(ids.length / 2) : ids.length;
  return (
    <>
      <div className="final-question">
        <b>{final.category}</b>
        <Fitted text={final.clue} />
        {s.phase === 'finished' && (
          <div className="solution">
            <Fitted text={final.answer} />
          </div>
        )}
      </div>
      {!!ids.length && (
        <div
          className="final-grid"
          style={{
            gridTemplateColumns: 'repeat(' + columns + ',minmax(0,1fr))',
            gridTemplateRows:
              ids.length > 5 ? 'repeat(2,minmax(0,1fr))' : 'minmax(0,1fr)',
          }}
        >
          {ids.map((id, i) => {
            const player = s.players.find((p) => p.id === id)!;
            const result = s.history[i];
            const current = s.finalists[0] === id;
            const response =
              result?.response ??
              (current && s.step >= 1
                ? player.response || 'No response'
                : undefined);
            const wager =
              result?.wager ??
              (current && s.step >= 2 ? player.wager : undefined);
            return (
              <article
                key={id}
                className={current ? 'current' : result ? 'judged' : ''}
              >
                <header>
                  <Fitted text={player.name} />
                </header>
                {response !== undefined ? (
                  <div className="response">
                    <Fitted text={response} />
                  </div>
                ) : (
                  <div className="concealed" aria-label="Response hidden" />
                )}
                <footer
                  className={
                    result ? (result.right ? 'correct' : 'incorrect') : ''
                  }
                >
                  {result && (
                    <span>{result.right ? 'Correct' : 'Incorrect'}</span>
                  )}
                  {wager !== undefined && (
                    <strong>
                      {result ? (result.right ? '+' : '−') : ''}
                      {money(wager)}
                    </strong>
                  )}
                </footer>
              </article>
            );
          })}
        </div>
      )}
    </>
  );
}
