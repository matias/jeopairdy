import React, { useState } from 'react';
import type { Draft, Pair, Grid } from './config';

const labels = ['First Round', 'Double Jeopairdy', 'Final Jeopairdy'];
export function CreationBoard({
  draft,
  preview,
  complete,
  waiting,
  refreshing,
  disabled,
  onRefresh,
}: {
  draft: Draft;
  preview?: Grid;
  complete: boolean;
  waiting: boolean;
  refreshing?: string;
  disabled: boolean;
  onRefresh?: (round: number, index: number, candidate?: number) => void;
}) {
  const [selected, select] = useState<number>();
  const active = draft.awaitingApproval
    ? draft.rounds.length - 1
    : Math.min(2, draft.rounds.length);
  const tab = selected ?? active;
  const board =
    draft.rounds[tab] ??
    (tab === active ? (draft.pending ?? preview) : undefined);
  const last = draft.final ?? draft.finalPreview;
  const marks = draft.reviews?.[tab] ?? [];
  function tile(index: number, p?: Pair) {
    const status = marks[index];
    const updating = refreshing === tab + '-' + index;
    const label =
      tab === 2
        ? 'Generate five new Final clues'
        : 'Regenerate clue ' + (index + 1) + ' in ' + labels[tab];
    const text = {
      checked: 'Reviewed',
      fixing: 'Revising',
      checking: 'Checking',
      warning: 'Needs attention',
      skipped: 'Skipped',
    }[status];
    return (
      <article
        key={index}
        className={waiting && !p ? 'ghost' : updating ? 'updating' : ''}
      >
        <div>
          {tab !== 2 && (
            <span className="amount">
              ${(((index % 5) + 1) * (tab ? 400 : 200)).toLocaleString('en-US')}
            </span>
          )}
          {tab === 2 && complete && (
            <span className="final-choice">
              Saved choice
              {draft.selectedFinal === draft.recommended
                ? ' · Recommended'
                : ''}
            </span>
          )}
          {status && (
            <strong className={status} aria-label={text} title={text}>
              {status === 'checked' ? '✓' : status === 'warning' ? '⚠' : text}
            </strong>
          )}
          {onRefresh &&
            p &&
            (tab === 2 || status === 'checked' || status === 'warning') && (
              <button
                className="refresh"
                title={label}
                aria-label={label}
                disabled={disabled}
                onClick={() => onRefresh(tab, index)}
              >
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M21 4v6h-6M3 20v-6h6M21 10a9 9 0 0 0-16-4M3 14a9 9 0 0 0 16 4" />
                </svg>
              </button>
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
        <>
          {' '}
          <div className="board creation final-preview">
            <b>{last?.category || 'Final Jeopairdy'}</b>
            {last ? (
              tile(0, last)
            ) : (
              <article className={waiting ? 'ghost' : ''}>
                {draft.candidates
                  ? 'Selecting from five candidates…'
                  : 'Writing candidates…'}
              </article>
            )}
          </div>
          {complete && draft.candidates && (
            <>
              <div className="row">
                <h3 className="grow">Other Final clues</h3>
                <small>
                  Choosing a clue reviews it and updates the saved game.
                </small>
              </div>
              <div className="final-options">
                {draft.candidates.map((c, i) =>
                  i === draft.selectedFinal ? null : (
                    <section key={i}>
                      <div className="row">
                        <strong className="grow">{c.category}</strong>
                        {i === draft.recommended && <small>Recommended</small>}
                        <button
                          disabled={disabled}
                          onClick={() => onRefresh?.(2, 0, i)}
                        >
                          Choose
                        </button>
                      </div>
                      <p>{c.clue}</p>
                      <strong>{c.answer}</strong>
                    </section>
                  ),
                )}
              </div>
            </>
          )}
        </>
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
