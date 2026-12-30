import React from 'react';
import type { GameConfig } from '../../shared/types';
const paths = {
  library: 'M3 4v16M7 4v16M11 6v14M15 4l5 15',
  create: 'M12 4v16M4 12h16',
  settings: 'M4 6h5m4 0h7M4 12h10m4 0h2M4 18h2m4 0h10M9 4v4m5 2v4m-4 2v4',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15 15l6 6',
  load: 'M7 4l12 8-12 8z',
  import: 'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
  chrome: 'M3 7V4h18v15h-6M3 11a8 8 0 0 1 8 8M3 15a4 4 0 0 1 4 4M3 19h.1',
  tv: 'M3 4h18v13H3zM8 21h8m-4-4v4',
  arrow: 'M9 5l7 7-7 7',
};
export function Icon({ name }: { name: keyof typeof paths }) {
  return (
    <svg
      aria-hidden="true"
      width="16"
      height="16"
      viewBox="0 0 24 24"
      stroke="currentColor"
      fill="none"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name]} />
    </svg>
  );
}
export function GameTopics({ game: g }: { game: GameConfig }) {
  return (
    <details className="topics">
      <summary>
        <Icon name="arrow" />
        <span>{g.metadata?.topics || 'Imported game'}</span>
      </summary>
      {[g.jeopardy, g.doubleJeopardy].map((round, i) => (
        <p key={i}>
          <b>{i ? 'Double' : 'First round'}</b>{' '}
          {round.categories.map((c) => c.name).join(' · ')}
        </p>
      ))}
      <p>
        <b>Final</b> {g.finalJeopardy.category}
      </p>
    </details>
  );
}
export function matchesGame(g: GameConfig, query: string) {
  return [
    g.metadata?.topics,
    g.metadata?.difficulty,
    ...g.jeopardy.categories.map((c) => c.name),
    ...g.doubleJeopardy.categories.map((c) => c.name),
    g.finalJeopardy.category,
  ]
    .join(' ')
    .toLowerCase()
    .includes(query.trim().toLowerCase());
}
