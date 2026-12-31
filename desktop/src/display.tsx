import { thinkingLevels, type ThinkingSettings } from './thinking';
import { CreationBoard } from './CreationBoard';
import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { State } from './game';
import type { GameConfig } from '../../shared/types';
import { empty, allPairs, type Draft } from './config';
import './style.css';
import './host.css';
import { GameTopics, Icon } from './HostTools';
import { JeopardyTitle } from '../../components/JeopardyTitle';
import {
  FinalReveals,
  RoundHeading,
  PublicClue,
  useGameSound,
} from './presentation';
type Data = {
  s?: State;
  stats: { id: string; rtt: number }[];
  now: number;
  qr: string;
  url: string;
  ips: string[];
  external: boolean;
  tvOpen: boolean;
  sound: boolean;
  unanswered?: boolean;
  library: GameConfig[];
  draft: Draft;
  busy: string;
  requestStarted?: number;
  preview?: Draft['pending'];
  tokens: number;
  generating: boolean;
  generationId?: string;
  generationState?: 'running' | 'pausing' | 'paused' | 'cancelling';
  settings: ThinkingSettings & {
    avoidRepeats?: boolean;
    seconds: number;
    model: string;
    review: string;
    search: boolean;
  };
  hasKey: boolean;
  logging: boolean;
  logError: boolean;
  saved?: Pick<State, 'phase' | 'round'> & { topics: string; players: number };
};
declare global {
  interface Window {
    desk: {
      run: (a: string, d?: unknown) => Promise<any>;
      listen: (f: (d: Data) => void) => void;
    };
  }
}
const chromeTV = location.protocol === 'http:';
const tv = chromeTV || location.hash === '#tv';
const run = window.desk?.run;
const money = (n: number) =>
  n.toLocaleString('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0,
  });
function App() {
  const socket = React.useRef<WebSocket>();
  const [data, set] = useState<Data>(),
    [error, fail] = useState(''),
    [modal, open] = useState<'create' | 'settings' | 'setup'>(),
    [editing, edit] = useState<GameConfig>();
  useEffect(() => {
    const update = (d: Data) => {
      if (d.s) open(undefined);
      set({ ...d, now: d.now - performance.now() });
    };
    if (chromeTV) {
      document.title = 'Jeopairdy — TV Display';
      let stopped = false,
        timer: number;
      function connect() {
        const ws = (socket.current = new WebSocket(
          'ws://' + location.host + '/tv',
        ));
        ws.onmessage = (e) => update(JSON.parse(e.data));
        ws.onopen = () => {
          if (navigator.userActivation.hasBeenActive) ws.send('sound');
        };
        ws.onclose = () => {
          if (stopped) return;
          set(undefined);
          timer = window.setTimeout(connect, 1200);
        };
      }
      connect();
      return () => {
        stopped = true;
        clearTimeout(timer);
        socket.current?.close();
      };
    }
    window.desk.listen(update);
    window.onunhandledrejection = (e) => {
      e.preventDefault();
      fail(e.reason.message || String(e.reason));
    };
  }, []);
  if (!data)
    return chromeTV ? (
      <main className="tv">
        <JeopardyTitle />
        <p>Connecting to Jeopairdy…</p>
      </main>
    ) : null;
  async function create(metadata?: GameConfig['metadata']) {
    const initial = empty();
    if (metadata) {
      initial.topics = metadata.topics;
      initial.difficulty = metadata.difficulty;
    }
    const setup = !data?.hasKey;
    if (setup && !(await run('requestKey'))) return;
    await run('draft', initial);
    fail('');
    open(setup ? 'setup' : 'create');
  }
  function close() {
    if (!data || data.busy) return;
    if (modal === 'setup') void run('draft', empty());
    if (modal === 'create') {
      const d = data.draft;
      if (
        (d.rounds.length || d.pending || d.sample) &&
        !confirm('Discard this unfinished game?')
      )
        return;
      void run('draft', empty());
    }
    fail('');
    open(undefined);
  }
  const status = (
    <>
      {' '}
      {error && (
        <aside role="alert" onClick={() => fail('')}>
          {error} ×
        </aside>
      )}
      {!tv && data.logError && (
        <aside>
          Some log entries could not be saved. Check available disk space.
        </aside>
      )}
      {!tv && data.busy && (
        <aside className="progress row">
          <span role="status">
            {data.generationState === 'paused'
              ? 'Paused · '
              : data.generationState === 'pausing'
                ? 'Pausing after this request · '
                : data.generationState === 'cancelling'
                  ? 'Cancelling · '
                  : ''}
            {data.busy} · {data.tokens.toLocaleString()} tokens
          </span>
          {data.requestStarted && (
            <RequestTimer
              key={data.requestStarted}
              start={data.requestStarted}
              streaming={!!data.preview?.some((c) => c.name || c.clues.length)}
            />
          )}
          {data.generating && data.generationState !== 'cancelling' && (
            <div>
              {data.generationState === 'running' ? (
                <button
                  title="Pause after the current request"
                  onClick={() => run('pauseGeneration', data.generationId)}
                >
                  Pause
                </button>
              ) : (
                <button
                  onClick={() => run('resumeGeneration', data.generationId)}
                >
                  Resume
                </button>
              )}
              <button
                title="Stop now and keep the last saved draft"
                onClick={() => run('cancelGeneration', data.generationId)}
              >
                Cancel
              </button>
            </div>
          )}
          <button onClick={() => run('logs')}>Open Logs</button>
        </aside>
      )}
    </>
  );
  return (
    <main className={tv ? 'tv' : 'host'}>
      {chromeTV && data.s && !data.sound && (
        <button
          className="enable-sound"
          onClick={() => socket.current?.send('sound')}
        >
          Enable TV sound
        </button>
      )}
      {!tv && (
        <header className="topbar">
          <div className="grow host-title">
            <JeopardyTitle />
            <span>Host View</span>
          </div>
          {data.s ? (
            <>
              <button onClick={() => run('tv')}>
                <Icon name="tv" />
                {data.tvOpen
                  ? data.external
                    ? 'Move display'
                    : 'Show TV window'
                  : 'Open TV display'}
              </button>
              <button onClick={() => run('chromeTV')}>
                <Icon name="chrome" />
                Open TV in Chrome
              </button>
              <button
                onClick={async () => {
                  await run('home');
                  window.scrollTo(0, 0);
                }}
              >
                {data.s.phase === 'finished' ? 'Home' : 'Save & exit'}
              </button>
            </>
          ) : (
            !editing && (
              <button
                onClick={() => {
                  fail('');
                  open('settings');
                }}
              >
                <Icon name="settings" />
                Settings
              </button>
            )
          )}
        </header>
      )}
      {modal && !data.s ? (
        <HostDialog
          key={modal}
          creating={modal === 'create'}
          busy={!!data.busy}
          close={close}
          status={status}
        >
          {modal === 'create' ? (
            <Creator d={data} />
          ) : (
            <Settings
              d={data}
              setup={modal === 'setup'}
              close={() => {
                fail('');
                if (modal === 'setup') open('create');
                else close();
              }}
            />
          )}
        </HostDialog>
      ) : (
        status
      )}
      {data.s ? (
        <Game d={data} s={data.s} />
      ) : tv ? (
        <JeopardyTitle />
      ) : editing ? (
        <Editor g={editing} done={() => edit(undefined)} />
      ) : (
        <>
          <div className="toolbar row">
            <h1>Saved Games</h1>
            <button className="primary" onClick={() => create()}>
              <Icon name="create" />
              Create Game
            </button>{' '}
            <button onClick={() => run('import')}>
              <Icon name="import" />
              Import JSON
            </button>{' '}
          </div>
          {data.saved && (
            <section className="session-resume row" aria-label="Saved session">
              <div className="grow">
                <strong>Saved session</strong> ·{' '}
                {data.saved.phase === 'lobby'
                  ? 'Lobby'
                  : data.saved.phase === 'finished'
                    ? 'Finished'
                    : ['wagers', 'finalRead', 'write', 'review'].includes(
                          data.saved.phase,
                        )
                      ? 'Final Jeopairdy'
                      : data.saved.round === 'jeopardy'
                        ? 'First Round'
                        : 'Double Jeopairdy'}{' '}
                · {data.saved.players}{' '}
                {data.saved.players === 1 ? 'player' : 'players'}
                <div title={data.saved.topics}>{data.saved.topics}</div>
              </div>
              <button
                className="end-session"
                onClick={() => {
                  if (
                    confirm(
                      'End this session and discard all player scores and progress? The game will stay in Saved Games.',
                    )
                  )
                    run('endSession');
                }}
              >
                End Session
              </button>
              <button className="primary" onClick={() => run('resume')}>
                Resume session
              </button>
            </section>
          )}
          {!data.library.length ? (
            <p>No saved games. Create a game or import JSON.</p>
          ) : (
            <div className="columns">
              <span>Game name / Topics</span>
              <span>Difficulty</span>
              <span>Created</span>
              <span>Actions</span>
            </div>
          )}
          <div
            className="game-list"
            role="region"
            aria-label="Saved games list"
            tabIndex={0}
          >
            {data.library.map((g) => (
              <section key={g.id} className="saved-game">
                <GameTopics game={g} />
                <span className="difficulty">{g.metadata?.difficulty}</span>
                <time dateTime={g.createdAt}>
                  {new Date(g.createdAt).toLocaleDateString(undefined, {
                    month: 'short',
                    day: 'numeric',
                    year: 'numeric',
                  })}
                  <br />
                  <small>
                    {new Date(g.createdAt).toLocaleTimeString(undefined, {
                      hour: 'numeric',
                      minute: '2-digit',
                    })}
                  </small>
                </time>
                <div className="row">
                  <button onClick={() => edit(g)}>Edit</button>
                  <details
                    className="actions"
                    onToggle={(e) => {
                      const menu = e.currentTarget;
                      if (!menu.open) return;
                      const bounds = menu
                        .closest('.game-list')!
                        .getBoundingClientRect();
                      const button = menu.getBoundingClientRect();
                      const below = bounds.bottom - button.bottom;
                      menu.classList.toggle(
                        'above',
                        below < menu.querySelector('div')!.offsetHeight + 5 &&
                          button.top - bounds.top > below,
                      );
                    }}
                    onBlur={(e) => {
                      if (!e.currentTarget.contains(e.relatedTarget))
                        e.currentTarget.open = false;
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') e.currentTarget.open = false;
                    }}
                  >
                    <summary aria-label="More actions">
                      <svg
                        width="18"
                        height="16"
                        viewBox="0 0 18 16"
                        fill="currentColor"
                      >
                        {[3, 9, 15].map((cx) => (
                          <circle key={cx} cx={cx} cy="8" r="1.6" />
                        ))}
                      </svg>
                    </summary>
                    <div
                      onClick={(e) => {
                        e.currentTarget.closest('details')!.open = false;
                      }}
                    >
                      <button
                        disabled={
                          !!data.busy ||
                          !g.metadata?.topics ||
                          g.metadata.topics === 'Imported game'
                        }
                        onClick={() => create(g.metadata)}
                      >
                        Reuse topics
                      </button>
                      <button onClick={() => run('export', g.id)}>
                        Export
                      </button>
                      <button
                        onClick={() =>
                          confirm('Delete this game?') && run('delete', g.id)
                        }
                      >
                        Delete
                      </button>
                    </div>
                  </details>{' '}
                  <button
                    className="primary"
                    disabled={!!data.busy}
                    onClick={() => {
                      if (
                        !data.saved ||
                        confirm('Replace the saved session with a new game?')
                      )
                        run('play', g.id);
                    }}
                  >
                    <Icon name="load" />
                    Load Game
                  </button>
                </div>
              </section>
            ))}
          </div>
        </>
      )}
    </main>
  );
}
function HostDialog({
  creating,
  busy,
  close,
  status,
  children,
}: {
  creating: boolean;
  busy: boolean;
  close: () => void;
  status: React.ReactNode;
  children: React.ReactNode;
}) {
  const ref = React.useRef<HTMLDialogElement>(null);
  React.useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    dialog.querySelector('textarea')?.focus();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className={creating ? 'create-sheet' : 'settings-sheet'}
      aria-labelledby="sheet-title"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <div className="sheet-head row">
        <h1 className="grow" id="sheet-title">
          {creating ? 'Create Game' : 'Settings'}
        </h1>
        {creating && (
          <button disabled={busy} onClick={close}>
            Close
          </button>
        )}
      </div>
      {status}
      <div className="sheet-body">{children}</div>
      {!creating && (
        <div className="sheet-footer row">
          <button disabled={busy} onClick={close}>
            Cancel
          </button>
          <button disabled={busy} className="primary" form="preferences">
            Save settings
          </button>
        </div>
      )}
    </dialog>
  );
}
function ModelSetting({
  role,
  model,
  thinking,
}: {
  role: 'Generation' | 'Review';
  model: string;
  thinking?: string;
}) {
  const [id, setId] = useState(model);
  const [level, setLevel] = useState(thinking ?? 'LOW');
  const levels = thinkingLevels(id);
  return (
    <div className="model-row">
      <label>
        {role} model
        <input
          name={role === 'Generation' ? 'model' : 'review'}
          required
          value={id}
          onChange={(e) => setId(e.target.value)}
        />
      </label>
      <label>
        {role} thinking
        <select
          name={role === 'Generation' ? 'generationThinking' : 'reviewThinking'}
          value={levels.includes(level) ? level : 'LOW'}
          disabled={!levels.length}
          onChange={(e) => setLevel(e.target.value)}
        >
          {levels.length ? (
            levels.map((x) => (
              <option key={x} value={x}>
                {x === 'XHIGH' ? 'Extra high' : x[0] + x.slice(1).toLowerCase()}
              </option>
            ))
          ) : (
            <option value="LOW">Model default</option>
          )}
        </select>
      </label>
    </div>
  );
}
function Settings({
  d,
  close,
  setup,
}: {
  d: Data;
  close: () => void;
  setup: boolean;
}) {
  const [msg, set] = useState('');
  const [forget, forgetKey] = useState(false);
  return (
    <section className="settings">
      <form
        id="preferences"
        onSubmit={async (e) => {
          e.preventDefault();
          const form = e.currentTarget;
          const x = Object.fromEntries(new FormData(form));
          if (d.busy) return;
          await run('settings', {
            forget,
            ...x,
            seconds: Number(x.seconds),
            search: !!x.search,
            avoidRepeats: !!x.avoidRepeats,
            logging: !!x.logging,
          });
          (form.elements.namedItem('key') as HTMLInputElement).value = '';
          close();
        }}
      >
        <label>
          Buzz window · seconds
          <input
            type="number"
            name="seconds"
            defaultValue={d.settings.seconds}
            required
            min={1}
            max={120}
          />
        </label>
        <label>
          Gemini key · encrypted on this Mac
          <input
            disabled={forget}
            name="key"
            required={setup}
            autoFocus={setup}
            type="password"
            autoComplete="off"
            placeholder={d.hasKey ? 'Saved · leave blank to keep' : 'Enter key'}
          />
        </label>
        <a
          className="key-link"
          href="https://aistudio.google.com/api-keys"
          onClick={(e) => {
            e.preventDefault();
            void run('openKeyPage');
          }}
        >
          Create a Gemini API key in Google AI Studio ↗
        </a>
        <ModelSetting
          role="Generation"
          model={d.settings.model}
          thinking={d.settings.generationThinking}
        />
        <ModelSetting
          role="Review"
          model={d.settings.review}
          thinking={d.settings.reviewThinking}
        />
        <p>Higher thinking levels can increase generation time and cost.</p>
        <label>
          <input
            type="checkbox"
            name="avoidRepeats"
            defaultChecked={d.settings.avoidRepeats !== false}
          />{' '}
          Avoid recent answers
        </label>
        <p>
          Send up to 120 answer names from recent games and first-round drafts
          to Gemini. Turning this off clears the draft answer history.
        </p>
        <label>
          <input
            name="search"
            type="checkbox"
            defaultChecked={d.settings.search}
          />{' '}
          Use Google Search for review (may incur additional charges)
        </label>
        <label>
          <input type="checkbox" name="logging" defaultChecked={d.logging} />{' '}
          Save generation and game logs on this Mac
        </label>
        <p>
          Logs include prompts, source material, model replies, player names,
          answers and scores. Files are unencrypted. You can delete them in
          Finder.
        </p>
      </form>
      <button
        disabled={!d.hasKey || !!d.busy}
        onClick={async () => {
          await run('test');
          set('Both models responded');
        }}
      >
        Test saved models
      </button>
      <button disabled={!d.hasKey} onClick={() => forgetKey(!forget)}>
        {forget ? 'Undo key removal' : 'Forget key'}
      </button>{' '}
      <button onClick={() => run('logs')}>Open Logs</button>
      {forget ? 'Key will be removed when you save.' : msg}
    </section>
  );
}
const suggestions = {
  'Too easy':
    'Make it harder. Keep the opening clues accessible, but require deduction for the top three values.',
  'Too hard':
    'Make it easier. Use more familiar references and give clearer hints at each level.',
};
function RequestTimer({
  start,
  streaming,
}: {
  start: number;
  streaming: boolean;
}) {
  const [now, tick] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => tick(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return (
    <small className="request-time">
      {streaming ? 'Receiving board' : 'Waiting for Gemini'} ·{' '}
      {Math.max(0, Math.floor((now - start) / 1000))}s
    </small>
  );
}
function Creator({ d }: { d: Data }) {
  const [x, set] = useState(d.draft);
  const [cancelled, setCancelled] = useState(false);
  const [result, finish] = useState<{
    completed: Draft;
    tokens: number;
    gameId: string;
  }>();
  const draft = result?.completed ?? (d.busy ? d.draft : x);
  const second = draft.rounds.length === 2;
  const roundName = second ? 'second round' : 'first round';
  const [refreshing, refresh] = useState<string>();
  async function regenerate(round: number, index: number, candidate?: number) {
    refresh(round + '-' + index);
    try {
      const updated = await run('refreshClue', {
        round,
        index,
        candidate,
        gameId: result?.gameId,
        completed: result?.completed,
      });
      if (updated) {
        if (result)
          finish({
            ...result,
            completed: updated,
            tokens: updated.spentTokens,
          });
        else set(updated);
      }
    } finally {
      refresh(undefined);
    }
  }
  const locked =
    !!d.draft.rounds.length || !!d.draft.pending || !!d.draft.candidates;
  useEffect(() => {
    if (!d.busy) set(d.draft);
  }, [d.busy, d.draft.awaitingApproval, d.draft.spentTokens]);
  function save(v: Draft) {
    setCancelled(false);
    set(v);
    run('draft', v);
  }
  async function generate(action: string, input = draft) {
    setCancelled(false);
    const result = await run(action, input);
    if (result?.awaitingApproval || result?.completed)
      document.querySelector('.sheet-body')?.scrollTo(0, 0);
    if (result?.cancelled) setCancelled(true);
    if (result?.completed) finish(result);
  }
  const clearDraft = (
    <button
      disabled={!!d.busy}
      onClick={() => confirm('Clear this draft?') && save(empty())}
    >
      Clear draft
    </button>
  );
  return (
    <section
      className={
        'creator ' + (!result && !locked && !d.generating ? 'draft' : '')
      }
    >
      {cancelled && (
        <p role="status">
          Generation cancelled. Your last saved draft is available.
        </p>
      )}
      {result && (
        <div className="row">
          <strong>Game saved · {result.tokens.toLocaleString()} tokens</strong>
          <button
            className="primary"
            disabled={!!d.busy || !!refreshing}
            onClick={() => {
              if (
                !d.saved ||
                confirm('Replace the saved session with a new game?')
              )
                run('play', result.gameId);
            }}
          >
            Start game
          </button>
        </div>
      )}
      {!result && !d.generating && !locked && (
        <>
          {!d.hasKey && (
            <p>
              Enter your Gemini key in Settings to generate. Prompts and
              supplied text are sent to Google.
            </p>
          )}
          <fieldset disabled={!!d.busy || locked}>
            {(['topics', 'difficulty', 'source', 'feedback'] as const).map(
              (k, i) => (
                <label key={k}>
                  {
                    [
                      'Topics / Prompt',
                      'Audience and difficulty',
                      'Source material (optional)',
                      'Generation instructions (optional)',
                    ][i]
                  }
                  <textarea
                    rows={k === 'topics' ? 4 : 2}
                    value={draft[k]}
                    onChange={(e) => save({ ...draft, [k]: e.target.value })}
                  />
                </label>
              ),
            )}
          </fieldset>
          <div className="samples">
            <div className="row">
              <h2 className="grow">Category preview</h2>{' '}
              <button
                disabled={!!d.busy || !draft.topics.trim() || !d.hasKey}
                onClick={() => generate('sample')}
              >
                {draft.sample ? 'Revise sample' : 'Preview categories'}
              </button>
            </div>
            {draft.sample?.map((c, i) => (
              <article key={i}>
                <b>{c.name}</b>
                <p>{c.clues[0].clue}</p>
                <em>{c.clues[0].answer}</em>
              </article>
            )) ?? (
              <p>
                {d.busy
                  ? 'Generating preview…'
                  : 'Preview a sample clue per category or generate the first round. You can revise it before continuing.'}
              </p>
            )}
          </div>
        </>
      )}
      {!result && !d.generating && draft.awaitingApproval && (
        <section className="approval">
          <div className="row">
            <h2 className="grow">Review {roundName}</h2>
            {draft.spentTokens != null && (
              <small>{draft.spentTokens.toLocaleString()} tokens</small>
            )}
            <button
              disabled={!!d.busy || !d.hasKey}
              onClick={() =>
                generate('generate', {
                  ...draft,
                  previousBoard: draft.rounds.at(-1),
                  rounds: draft.rounds.slice(0, -1),
                  notes: draft.notes.slice(0, draft.reviewStart ?? 0),
                  reviews: draft.reviews?.slice(0, -1),
                  awaitingApproval: false,
                })
              }
            >
              Regenerate {roundName}
            </button>
            <button
              className="primary"
              disabled={!!d.busy || !d.hasKey}
              onClick={() => generate('generate')}
            >
              Keep & continue
            </button>
          </div>
          <div className="row feedback-row">
            <label className="grow">
              Feedback
              <textarea
                disabled={!!d.busy}
                rows={1}
                placeholder="What should change?"
                value={draft.feedback}
                onChange={(e) => save({ ...draft, feedback: e.target.value })}
              />
            </label>
            {Object.entries(suggestions).map(([label, instruction]) => (
              <button
                disabled={!!d.busy}
                key={label}
                onClick={() => {
                  const prior = draft.feedback
                    .split('\n')
                    .filter(
                      (line) => !Object.values(suggestions).includes(line),
                    )
                    .join('\n');
                  save({
                    ...draft,
                    feedback: [prior, instruction].filter(Boolean).join('\n'),
                  });
                }}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="row">
            <small className="grow">
              Regenerate to change this board, or keep it and apply feedback to{' '}
              {second ? 'Final' : 'Double and Final'}.
            </small>
            {clearDraft}
          </div>
          {!d.hasKey && <p>Enter a Gemini key in Settings to continue.</p>}
        </section>
      )}
      {!result && !d.generating && !draft.awaitingApproval && (
        <div className="row draft-actions">
          <button
            className="primary"
            disabled={!!d.busy || !draft.topics.trim() || !d.hasKey}
            onClick={() => generate('generate')}
          >
            {locked ? 'Resume generation' : 'Generate first round'}
          </button>
          {!d.busy && (draft.pending || draft.candidates) && (
            <button onClick={() => generate('skip')}>
              Skip failed review with warning
            </button>
          )}
          {clearDraft}
        </div>
      )}
      {(result || d.generating || locked) && (
        <CreationBoard
          key={
            result
              ? 'saved'
              : draft.awaitingApproval
                ? 'approve' + draft.rounds.length
                : 'writing'
          }
          waiting={!!d.requestStarted}
          refreshing={refreshing}
          disabled={!!d.busy || !d.hasKey || !!refreshing}
          onRefresh={result || draft.awaitingApproval ? regenerate : undefined}
          draft={draft}
          preview={d.preview}
          complete={!!result}
        />
      )}
    </section>
  );
}
function Editor({ g, done }: { g: GameConfig; done: () => void }) {
  const [game, set] = useState(() => structuredClone(g)),
    [pending, wait] = useState(false);
  const [notes, setNotes] = useState<string[]>([]);
  useEffect(() => {
    window.scrollTo(0, 0);
    void run('report', g.id).then(setNotes);
  }, [g.id]);
  const cats = [...game.jeopardy.categories, ...game.doubleJeopardy.categories];
  return (
    <>
      <header className="sticky">
        <h2>Edit Game</h2>
        <input
          className="grow"
          aria-label="Game name"
          placeholder="Game name (defaults to topics)"
          maxLength={120}
          value={game.metadata?.name ?? ''}
          onChange={(e) =>
            set({
              ...game,
              metadata: { ...game.metadata!, name: e.target.value },
            })
          }
        />
        <select
          aria-label="Jump to category"
          value=""
          onChange={(e) =>
            document.getElementById('edit-' + e.target.value)?.scrollIntoView()
          }
        >
          <option disabled value="">
            Jump to category
          </option>
          {cats.map((c, i) => (
            <option key={i} value={i * 5}>
              {i < 6 ? 'First' : 'Double'} · {c.name}
            </option>
          ))}
          <option value="60">Final · {game.finalJeopardy.category}</option>
        </select>
        <button onClick={done}>Cancel</button>
        <button
          className="primary"
          disabled={pending}
          onClick={async () => {
            await run('save', game);
            done();
          }}
        >
          Save game
        </button>
      </header>
      <label>
        Topics / Prompt{' '}
        <textarea
          rows={2}

          aria-label="Topics"
          value={game.metadata!.topics}
          onChange={(e) =>
            set({
              ...game,
              metadata: { ...game.metadata!, topics: e.target.value },
            })
          }
        />
      </label>
      {notes.length > 0 && (
        <details>
          <summary>Review notes ({notes.length}) · Contains spoilers</summary>
          {notes.map((note, i) => (
            <p key={i}>{note}</p>
          ))}
        </details>
      )}
      {allPairs(game).map((p, i) => {
        const cat = cats[Math.floor(i / 5)],
          category = cat?.name ?? game.finalJeopardy.category;
        return (
          <section key={i} id={'edit-' + i} className="edit-clue">
            {i % 5 === 0 && (
              <label>
                {i === 60 ? 'Final' : i < 30 ? 'Round one' : 'Round two'}
                <input
                  value={category}
                  onChange={(e) => {
                    if (cat) cat.name = e.target.value;
                    else game.finalJeopardy.category = e.target.value;
                    set({ ...game });
                  }}
                />
              </label>
            )}
            <div className="row">
              <b>
                {i === 60
                  ? 'Final'
                  : money(((i % 5) + 1) * (i < 30 ? 200 : 400))}
              </b>
              <textarea
                className="grow"
                aria-label="Clue"
                value={p.clue}
                onChange={(e) => {
                  p.clue = e.target.value;
                  set({ ...game });
                }}
              />
              <input
                aria-label="Answer"
                value={p.answer}
                onChange={(e) => {
                  p.answer = e.target.value;
                  set({ ...game });
                }}
              />
              <button
                disabled={pending}
                onClick={async () => {
                  wait(true);
                  try {
                    Object.assign(
                      p,
                      await run('replace', { game, index: i, category }),
                    );
                    set({ ...game });
                  } finally {
                    wait(false);
                  }
                }}
              >
                Regenerate
              </button>
            </div>
          </section>
        );
      })}
    </>
  );
}
function Game({ s, d }: { s: State; d: Data }) {
  const [, tick] = useState(0),
    [rejoin, code] = useState('');
  useEffect(() => {
    const t = setInterval(() => tick((x) => x + 1), 60);
    return () => clearInterval(t);
  }, []);
  const now = performance.now() + d.now;
  useGameSound(s, tv && d.sound, d.unanswered);
  const visible = s.fill
    ? Math.max(0, Math.floor((now - s.fill.started) / 400)) * 5
    : Infinity;
  const hidden = (id: string) =>
    s.used.includes(id) ||
    (s.fill != null && s.fill.order.indexOf(id) >= visible);
  const cmd = (action: string, id = '', amount = 0) =>
    run('host', {
      action,
      id,
      amount,
      room: s.room,
      phase: s.phase,
      turn: s.turn,
      clue: s.clue?.id,
      step: s.step,
      round: s.round,
    });
  const btn = (action: string, text: string, id = '', style = 'primary') =>
    !tv && (
      <button className={style} onClick={() => cmd(action, id)}>
        {text}
      </button>
    );
  const player = (id: string) => s.players.find((p) => p.id === id);
  const left = Math.max(0, Math.ceil((s.end - now) / 1000)),
    open = s.phase === 'live' && now >= s.open && left > 0;
  const submitted =
    s.phase === 'write' && !tv
      ? s.finalists.filter((id) => player(id)?.response).length
      : 0;
  const next = player(s.finalists[0]),
    f = s.game.finalJeopardy;
  const queue = s.buzzes.filter(
    (b) => b.result === undefined && b.id !== s.turn,
  );
  const round = s.game[s.round],
    double = s.round === 'doubleJeopardy';
  const Layout = tv ? React.Fragment : 'div';
  const scores = (
    <div className={!tv && s.phase === 'lobby' ? 'scores joining' : 'scores'}>
      {!tv && (
        <h3>
          Players <span>{s.players.length} / 10</span>
        </h3>
      )}
      {[...s.players]
        .sort((a, b) => b.score - a.score)
        .map((p) => (
          <div key={p.id} className={p.id === s.turn ? 'chosen' : ''}>
            {tv ? (
              <>
                {p.id === s.control ? '★ ' : ''}
                {p.name}
              </>
            ) : (
              <span className="player-name">
                {p.name}
                {p.id === s.control && <small> Picks next</small>}
              </span>
            )}
            {(tv || s.phase !== 'lobby') && (
              <strong className={p.score < 0 ? 'negative' : ''}>
                {money(p.score)}
              </strong>
            )}
            {!tv && (
              <small>
                {d.stats.find((a) => a.id === p.id)?.rtt ?? 'Offline'}
                {d.stats.some((a) => a.id === p.id) ? ' ms' : ''}
              </small>
            )}
            {!tv &&
              s.phase !== 'lobby' &&
              !d.stats.some((a) => a.id === p.id) && (
                <button onClick={async () => code(await run('rejoin', p.id))}>
                  Reconnect
                </button>
              )}
            {!tv && s.phase === 'write' && s.finalists.includes(p.id) && (
              <span className={p.response ? 'received' : 'waiting'}>
                {p.response ? 'Submitted' : 'Writing'}
              </span>
            )}
            {s.phase === 'lobby' && btn('remove', 'Remove', p.id, '')}
            {!tv && ['board', 'reveal'].includes(s.phase) && (
              <details className="adjust">
                <summary aria-label={'Adjust score for ' + p.name}>
                  Adjust
                </summary>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    cmd(
                      'adjust',
                      p.id,
                      Number(new FormData(e.currentTarget).get('delta')),
                    );
                    e.currentTarget.reset();
                    e.currentTarget.closest('details')!.open = false;
                  }}
                >
                  <input
                    aria-label={'Adjust ' + p.name}
                    type="number"
                    name="delta"
                    placeholder="± points"
                  />
                  <button>Apply</button>
                </form>
              </details>
            )}
          </div>
        ))}
    </div>
  );
  if (tv && (s.phase === 'review' || s.phase === 'finished'))
    return (
      <div className="final-screen">
        <RoundHeading state={s} />
        <FinalReveals s={s} money={money} />
        {s.phase === 'finished' && scores}
      </div>
    );
  if (tv && s.clue)
    return (
      <>
        <RoundHeading state={s} />
        <PublicClue clue={s.clue} reveal={s.phase === 'reveal'} />
      </>
    );
  return (
    <>
      {tv && <RoundHeading state={s} />}
      {tv && s.phase === 'board' && scores}
      {!tv && !d.external && s.phase === 'lobby' && (
        <aside>
          Private controls · Share only the TV Display window. Mirroring the
          whole screen will reveal answers.
        </aside>
      )}
      <Layout {...(tv ? {} : { className: 'live-layout' })}>
        <Layout {...(tv ? {} : { className: 'play-area' })}>
          {s.phase === 'lobby' ? (
            <section className="row">
              <img width="310" src={d.qr} alt="Join code" />
              <div className="grow">
                {tv && <small>Players: {s.players.length} / 10</small>}
                <h1>Scan to join</h1>
                <p>Connect to the same Wi-Fi as the host.</p>
                {!tv && (
                  <>
                    <select
                      aria-label="Network"
                      value={new URL(d.url).hostname}
                      onChange={(e) => run('ip', e.target.value)}
                    >
                      {d.ips.map((ip) => (
                        <option key={ip}>{ip}</option>
                      ))}
                    </select>
                    <p>{d.url}</p>
                    {!d.ips.length && (
                      <aside>Connect to Wi-Fi before hosting.</aside>
                    )}
                    {s.players.length > 0 && btn('start', 'Start game')}
                  </>
                )}
              </div>
            </section>
          ) : s.phase === 'board' ? (
            <>
              {!tv && (
                <div className="row">
                  <h2 className="grow">
                    {double ? 'Double Jeopairdy' : 'Jeopairdy'}{' '}
                    <span>
                      {
                        round.categories
                          .flatMap((c) => c.clues)
                          .filter((q) => !s.used.includes(q.id)).length
                      }{' '}
                      remaining
                    </span>
                  </h2>
                  <button
                    onClick={() => {
                      if (
                        round.categories.every((c) =>
                          c.clues.every((x) => s.used.includes(x.id)),
                        ) ||
                        confirm('Skip all remaining clues?')
                      )
                        cmd(double ? 'final' : 'next');
                    }}
                  >
                    {double ? 'Start Final' : 'Next round'}
                  </button>
                  {!double && (
                    <button
                      onClick={() => confirm('Skip to Final?') && cmd('final')}
                    >
                      Skip to Final
                    </button>
                  )}
                </div>
              )}
              <div className="board">
                {round.categories.map((c) => (
                  <div key={c.id}>
                    <b>{c.name}</b>
                    {c.clues.map((q) => (
                      <button
                        key={q.id}
                        disabled={tv || hidden(q.id)}
                        onClick={() => cmd('select', q.id)}
                      >
                        {hidden(q.id) ? '' : money(q.value)}
                      </button>
                    ))}
                  </div>
                ))}
              </div>
            </>
          ) : s.clue ? (
            <section className="stage">
              <small>
                {s.clue.category}
                <span className="amount">{money(s.clue.value)}</span>
              </small>
              <h1>{s.clue.clue}</h1>
              <h2 className="answer">{s.clue.answer}</h2>
              <div className="ruling">
                {s.phase === 'read' && btn('unlock', 'Unlock buzzers')}
                {s.phase === 'check' && 'Checking connections…'}
                {s.phase === 'blocked' && (
                  <>
                    <p>
                      Not ready ·{' '}
                      {s.players
                        .filter((p) => !s.ready.includes(p.id))
                        .map((p) => p.name)
                        .join(', ')}
                    </p>
                    {btn('unlock', 'Retry')}
                    {btn('proceed', 'Proceed anyway', '', '')}
                  </>
                )}
                {s.phase === 'live' && (
                  <>
                    <h2 className={open ? 'signal' : ''}>
                      {open
                        ? '● BUZZERS OPEN · ' + left + 's'
                        : now < s.open
                          ? 'Get ready'
                          : 'Buzzers closed'}
                    </h2>
                    {s.turn && (
                      <>
                        <h2>{player(s.turn)?.name} answers</h2>
                        {btn('right', 'Correct', s.turn)}
                        {btn('wrong', 'Incorrect', s.turn, 'bad')}
                      </>
                    )}
                    {!!queue.length && s.turn && (
                      <p>
                        Up next ·{' '}
                        {queue.map((b) => player(b.id)?.name).join(' → ')}
                      </p>
                    )}
                  </>
                )}
                {s.phase === 'reveal' && btn('board', 'Back to board')}
              </div>
              {!tv && s.buzzes.length > 0 && (
                <details>
                  <summary>Timing diagnostics · estimates from opening</summary>
                  {s.buzzes.map((b, i) => (
                    <p key={b.id}>
                      {i + 1}. {player(b.id)?.name} · tap{' '}
                      {Math.round(b.time - s.open)} ms · received{' '}
                      {Math.round(b.received - s.open)} ms ·{' '}
                      {b.result === undefined
                        ? 'pending'
                        : b.result
                          ? 'correct'
                          : 'incorrect'}
                    </p>
                  ))}
                </details>
              )}
            </section>
          ) : (
            <section className="stage">
              <small>{f.category}</small>
              {s.phase === 'wagers' ? (
                <>
                  <h1>Place your wagers</h1>
                  <p>Positive scores only</p>
                  {!tv && (
                    <>
                      <p>
                        Waiting for{' '}
                        {s.finalists
                          .filter((id) => player(id)?.wager == null)
                          .map((id) => player(id)?.name)
                          .join(', ') || 'nobody'}
                      </p>
                      <form
                        className="final-time"
                        onSubmit={(e) => {
                          e.preventDefault();
                          const seconds = Number(
                            new FormData(e.currentTarget).get('seconds'),
                          );
                          if (
                            s.finalists.every(
                              (id) => player(id)?.wager != null,
                            ) ||
                            confirm('Use zero for missing wagers?')
                          )
                            cmd('show', '', seconds);
                        }}
                      >
                        <label>
                          Answer time (seconds)
                          <input
                            type="number"
                            name="seconds"
                            defaultValue={s.finalSeconds}
                            min={1}
                            max={3600}
                            step={1}
                            required
                          />
                        </label>
                        <button className="primary">Show final clue</button>
                      </form>
                      <p>Start the countdown after reading the clue.</p>
                    </>
                  )}
                </>
              ) : (
                <>
                  <h1>{f.clue}</h1>
                  {(!tv || s.phase === 'finished') && (
                    <h2 className="answer">{f.answer}</h2>
                  )}
                </>
              )}
              {s.phase === 'finalRead' &&
                btn(
                  'timer',
                  'Start ' +
                    s.finalSeconds +
                    (s.finalSeconds === 1 ? ' second' : ' seconds'),
                )}
              {s.phase === 'write' && (
                <>
                  <h2>{left}s remaining</h2>
                  {!tv && (
                    <p role="status">
                      {submitted} of {s.finalists.length} answers submitted
                    </p>
                  )}
                </>
              )}
              {s.phase === 'write' &&
                submitted > 0 &&
                submitted === s.finalists.length &&
                btn('startReveals', 'Lock answers & start reveals')}
              {s.phase === 'review' && next && (
                <>
                  <h2>
                    {next.name} {s.step >= 1 && (next.response || 'No answer')}{' '}
                    {s.step >= 2 && money(next.wager || 0)}
                  </h2>
                  {s.step < 2 ? (
                    btn(
                      'uncover',
                      s.step ? 'Reveal wager' : 'Reveal response',
                      next.id,
                    )
                  ) : (
                    <>
                      {btn('right', 'Correct', next.id)}
                      {btn('wrong', 'Incorrect', next.id, 'bad')}
                    </>
                  )}
                </>
              )}
              {s.phase === 'finished' && (
                <>
                  {s.history.map((r) => (
                    <p key={r.id}>
                      {player(r.id)?.name} · {r.response} ·{' '}
                      {r.right ? '+' : '−'}
                      {money(r.wager)}
                    </p>
                  ))}
                </>
              )}
            </section>
          )}
        </Layout>
        {(!tv || s.phase === 'lobby') && scores}
      </Layout>
      {!tv && rejoin && (
        <dialog open>
          <h3>Private reconnect code</h3>
          <p>Show only to the returning player.</p>
          <img src={rejoin} />
          <button onClick={() => code('')}>Close</button>
        </dialog>
      )}
    </>
  );
}
createRoot(document.getElementById('root')!).render(<App />);
