import React, { useState } from 'react';
import type { Draft, Pair, Grid } from './config';

const labels = ['First Round', 'Double Jeopairdy', 'Final Jeopairdy'];
export function CreationBoard({
  draft,
  preview,
  complete,
}: {
  draft: Draft;
  preview?: Grid;
  complete: boolean;
}) {
  const [selected, select] = useState<number>();
  const active = draft.awaitingApproval ? 0 : Math.min(2, draft.rounds.length);
  const tab = selected ?? (complete ? 0 : active);
  const board =
    draft.rounds[tab] ??
    (tab === active ? (draft.pending ?? preview) : undefined);
  const last = draft.final ?? draft.finalPreview;
  const marks = draft.reviews?.[tab] ?? [];
  function tile(index: number, p?: Pair) {
    const status = marks[index];
    const text = {
      checked: 'Reviewed',
      fixing: 'Revising',
      checking: 'Checking',
      warning: 'Needs attention',
      skipped: 'Skipped',
    }[status];
    return (
      <article key={index}>
        <div>
          {tab !== 2 && (
            <span className="amount">
              ${(((index % 5) + 1) * (tab ? 400 : 200)).toLocaleString('en-US')}
            </span>
          )}
          {status && (
            <strong className={status} aria-label={text} title={text}>
              {status === 'checked' ? '✓' : status === 'warning' ? '⚠' : text}
            </strong>
          )}
        </div>
        {p && (
          <>
            <p>{p.clue}</p>
            <em>{p.answer}</em>
          </>
        )}
      </article>
    );
  }
  return (
    <>
      <nav className="row round-tabs" aria-label="Generated rounds">
        {labels.map((name, i) => (
          <button
            key={name}
            disabled={i > active}
            aria-pressed={tab === i}
            className={tab === i ? 'active' : ''}
            onClick={() => select(i === active && !complete ? undefined : i)}
          >
            {name}
          </button>
        ))}
        <small>
          {tab === 2
            ? last
              ? 1
              : 0
            : (board?.reduce((n, c) => n + c.clues.length, 0) ?? 0)}
          /{tab === 2 ? 1 : 30} clues ·{' '}
          {marks.filter((m) => m === 'checked' || m === 'warning').length}{' '}
          reviewed
        </small>
      </nav>
      {tab === 2 ? (
        <div className="board creation final-preview">
          <b>{last?.category || 'Final Jeopairdy'}</b>
          {last ? (
            tile(0, last)
          ) : (
            <article>
              {draft.candidates
                ? 'Selecting from five candidates…'
                : 'Writing candidates…'}
            </article>
          )}
        </div>
      ) : (
        <div className="board creation">
          {Array.from({ length: 6 }, (_, i) => (
            <b key={'category' + i}>{board?.[i]?.name || ' '}</b>
          ))}
          {Array.from({ length: 30 }, (_, i) =>
            tile(
              (i % 6) * 5 + Math.floor(i / 6),
              board?.[i % 6]?.clues[Math.floor(i / 6)],
            ),
          )}
        </div>
      )}
      {draft.notes.length > 0 && (
        <details>
          <summary>
            Review · {draft.notes.length} notes ·{' '}
            {draft.notes.filter((n) => n.startsWith('Warning')).length} warnings
          </summary>
          {draft.notes.map((note, i) => (
            <p key={i}>{note}</p>
          ))}
        </details>
      )}
    </>
  );
}
