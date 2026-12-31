import { thinkingLevel, type ThinkingSettings } from './thinking';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { randomUUID } from 'node:crypto';
import { Logs, silent } from './logs';
import { mkdtempSync } from 'node:fs';
import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  shell,
  safeStorage,
  screen,
} from 'electron';
import { join } from 'node:path';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import QRCode from 'qrcode';
import { Room, addresses, clock } from './room';
import { session, recover, type State } from './game';
import { Store } from './store';
import {
  normalize,
  compile,
  empty,
  example,
  type Draft,
  type Grid,
  allPairs,
} from './config';
import {
  generate,
  writeGrid,
  gemini,
  replace,
  refreshClue,
  avoidList,
  answerKeys,
  angles,
} from './generate';
import type { GameConfig } from '../../shared/types';
import sampleGame from '../sample_games/pop-culture-news-geography-animals.json';
app.setName('Jeopairdy');
app.setPath(
  'userData',
  process.argv.includes('--isolated-test')
    ? mkdtempSync(join(app.getPath('temp'), 'jeopairdy-test-'))
    : join(app.getPath('appData'), 'Jeopairdy'),
);
if (!app.requestSingleInstanceLock()) app.quit();
else
  app
    .whenReady()
    .then(start)
    .catch((e) => {
      dialog.showErrorBox('Startup failed', String(e));
      app.quit();
    });
async function start() {
  const db = new Store(join(app.getPath('userData'), 'games.sqlite'));
  const logs = new Logs(
    join(app.getPath('userData'), 'Logs'),
    app.getVersion(),
  );
  logs.enabled = db.get('logging', true);
  let library = db.get<GameConfig[] | null>('library', null) ?? [
    normalize(sampleGame as GameConfig),
    example(),
  ];
  db.put('library', library);
  let settings = db.get<
    ThinkingSettings & {
      model: string;
      review: string;
      seconds: number;
      search: boolean;
      avoidRepeats?: boolean;
    }
  >('settings', {
    seconds: 10,
    model: 'gemini-helium',
    generationThinking: 'MEDIUM',
    reviewThinking: 'LOW',
    review: 'gemini-helium',
    search: false,
  });
  if (!db.get('tenSecondDefault', false)) {
    if (settings.seconds === 20)
      db.put('settings', (settings = { ...settings, seconds: 10 }));
    db.put('tenSecondDefault', true);
  }
  if (!db.get('lowThinkingDefaults', false)) {
    for (const field of ['model', 'review'] as const)
      if (settings[field] === 'gemini-4-neon')
        settings[field] = 'gemini-helium';
    db.put('settings', settings);
    db.put('lowThinkingDefaults', true);
  }
  let control:
    | {
        id: string;
        state: 'running' | 'pausing' | 'paused' | 'cancelling';
        change: (action: string) => void;
      }
    | undefined;
  let requestStarted: number | undefined;
  let preview: Draft['pending'],
    tokens = 0,
    generating = false;
  let draft = db.get<Draft>('draft', empty()),
    busy = '',
    qr = '',
    url = '',
    saved = db.get<State | null>('live', null);
  function rememberBoard(board: Grid) {
    const answers = answerKeys(
      board.flatMap((c) => c.clues.map((p) => p.answer)),
    );
    const history = db.get<string[][]>('recentBoards', []);
    if (answers.length && answers.join('\n') !== history[0]?.join('\n'))
      db.put('recentBoards', [answers, ...history].slice(0, 6));
  }
  if (
    settings.avoidRepeats !== false &&
    draft.awaitingApproval &&
    draft.rounds[0]
  )
    rememberBoard(draft.rounds[0]);
  const room = new Room(__dirname, undefined, (persist) => {
    if (persist && room.state) {
      saved = room.state;
      db.put('live', saved);
    }
    push();
  });
  function key() {
    const encrypted = db.get('key', '');
    return encrypted
      ? safeStorage.decryptString(Buffer.from(encrypted, 'base64'))
      : '';
  }
  let tv: BrowserWindow | undefined;
  function external() {
    return (
      screen
        .getAllDisplays()
        .find((d) => !d.internal && d.id !== screen.getPrimaryDisplay().id) ||
      screen
        .getAllDisplays()
        .find((d) => d.id !== screen.getPrimaryDisplay().id)
    );
  }
  function create(tvMode: boolean) {
    const win = new BrowserWindow({
      title: tvMode ? 'Jeopairdy — TV Display' : 'Jeopairdy — Private Host',
      width: tvMode ? 1000 : 1240,
      height: tvMode ? 650 : 850,
      minWidth: 780,
      backgroundColor: '#101630',
      webPreferences: {
        preload: join(__dirname, 'preload.cjs'),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
      },
    });
    win.on('page-title-updated', (event) => event.preventDefault());
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', (e) => e.preventDefault());
    win.webContents.on('did-finish-load', () => push());
    void win.loadFile(join(__dirname, 'display.html'), {
      hash: tvMode ? 'tv' : 'host',
    });
    return win;
  }
  const host = create(false);
  function showTV() {
    const ext = external();
    if (!tv) {
      tv = create(true);
      tv.on('closed', () => {
        tv = undefined;
        push();
      });
    }
    if (tv.isMinimized()) tv.restore();
    if (!ext) {
      tv.show();
      tv.focus();
      return;
    }
    tv.setBounds(ext.bounds);
    tv.setSimpleFullScreen(true);
    host.focus();
  }
  function displayChange() {
    if (tv && !external()) {
      tv.destroy();
      host.hide();
      dialog
        .showMessageBox({
          message:
            'TV disconnected. Turn off mirroring before reopening private controls.',
          buttons: ['Show controls'],
        })
        .then(() => host.show());
    }
    push();
  }
  screen.on('display-added', displayChange);
  screen.on('display-removed', displayChange);
  function push() {
    if (host.isDestroyed()) return;
    const s = room.state;
    const common = { now: clock(), qr, url };
    host.webContents.send('snapshot', {
      ...common,
      s,
      settings,
      library: s ? [] : library,
      draft: s ? empty() : draft,
      busy,
      preview,
      requestStarted,
      tokens,
      generating,
      generationId: control?.id,
      generationState: control?.state,
      logging: logs.enabled,
      logError: logs.error,
      hasKey: !!db.get('key', ''),
      saved:
        !s && saved
          ? {
              topics:
                library.find((g) => g.id === saved?.game.id)?.metadata?.name ||
                saved.game.metadata?.topics ||
                saved.game.jeopardy.categories.map((c) => c.name).join(' · '),
              players: saved.players.length,
              phase: saved.phase,
              round: saved.round,
            }
          : undefined,
      stats: room.stats(),
      ips: addresses(),
      external: !!external(),
      tvOpen: !!tv,
      sound: false,
    });
    if (room.displays.size || (tv && !tv.isDestroyed())) {
      const view = s && structuredClone(s);
      if (view) {
        delete view.game.metadata;
        view.nonce = '';
        view.ready = [];
        view.buzzes = [];
        view.turn = '';
        view.open = view.settle = view.allowance = 0;
        if (view.phase !== 'write') view.end = 0;
        if (view.phase !== 'finished' && view.phase !== 'review')
          view.history = [];
        if (
          !['wagers', 'finalRead', 'write', 'review', 'finished'].includes(
            view.phase,
          )
        )
          view.game.finalJeopardy.category = '';
        if (view.clue) view.clue = { ...view.clue };
        for (const p of view.players) {
          p.secret = '';
          p.penalty = 0;
          if (
            view.phase !== 'review' ||
            p.id !== view.finalists[0] ||
            view.step < 1
          )
            delete p.response;
          if (
            view.phase !== 'review' ||
            p.id !== view.finalists[0] ||
            view.step < 2
          )
            delete p.wager;
        }
        for (const round of [view.game.jeopardy, view.game.doubleJeopardy])
          for (const cat of round.categories)
            for (const c of cat.clues) {
              c.clue = '';
              c.answer = '';
            }
        if (view.clue && view.phase !== 'reveal') view.clue.answer = '';
        if (!['finalRead', 'write', 'review', 'finished'].includes(view.phase))
          view.game.finalJeopardy.clue = '';
        if (view.phase !== 'finished') view.game.finalJeopardy.answer = '';
      }
      const snapshot = {
        now: common.now,
        unanswered: s?.buzzes.length === 0,
        qr: s?.phase === 'lobby' ? qr : '',
        s: view,
      };
      if (tv && !tv.isDestroyed())
        tv.webContents.send('snapshot', { ...snapshot, sound: !room.speaker });
      room.show(snapshot);
    }
  }
  async function link(ip = addresses()[0]) {
    url =
      'http://' +
      (ip || '127.0.0.1') +
      ':' +
      room.port +
      '/?' +
      room.state!.room;
    qr = await QRCode.toDataURL(url, { width: 400, margin: 2 });
  }
  function saveGame(game: GameConfig, id?: string) {
    if (id) game.id = id;
    library = [game, ...library.filter((g) => g.id !== game.id)];
    db.put('library', library);
  }
  ipcMain.handle('command', async (event, action, data) => {
    if (event.sender !== host.webContents) throw Error('Host only');
    if (
      ['pauseGeneration', 'resumeGeneration', 'cancelGeneration'].includes(
        action,
      )
    ) {
      if (control && control.id === data) control.change(action);
      return;
    }
    if (action === 'openKeyPage')
      return shell.openExternal('https://aistudio.google.com/api-keys');
    if (action === 'requestKey') {
      const { response } = await dialog.showMessageBox(host, {
        type: 'info',
        message: 'A Gemini API key is required to create games.',
        detail:
          'Open Settings to create a key in Google AI Studio or enter an existing key. You can play saved games without a key.',
        buttons: ['Open Settings', 'Cancel'],
        defaultId: 0,
        cancelId: 1,
      });
      return response === 0;
    }
    if (action === 'report') return db.get('report:' + data, []);
    if (action === 'logs') {
      await mkdir(logs.directory, { recursive: true, mode: 0o700 });
      await logs.flush();
      const problem = await shell.openPath(logs.directory);
      if (problem) throw Error(problem);
      return;
    }
    if (action === 'endSession' && saved && !room.state) {
      db.put('live', null);
      saved = null;
    } else if (action === 'play' || action === 'resume') {
      if (!room.port) {
        try {
          await room.start(db.get('port', 0));
        } catch (e) {
          if ((e as NodeJS.ErrnoException).code !== 'EADDRINUSE') throw e;
          await room.start();
        }
        db.put('port', room.port);
      }
      room.disconnect();
      if (action === 'resume' && saved)
        room.state = recover(structuredClone(saved), clock());
      else {
        const game = library.find((g) => g.id === data);
        if (!game) throw Error('Game not found');
        room.state = session(structuredClone(game), settings.seconds);
      }
      room.record = logs.open('game', room.state.room);
      room.record(action, {
        game: room.state.game,
        seconds: room.state.seconds,
      });
      await link();
      room.publish();
    } else if (action === 'rejoin') {
      const player = room.state?.players.find((p) => p.id === data);
      if (player)
        return QRCode.toDataURL(url + '#' + player.secret, {
          width: 360,
          margin: 2,
        });
    } else if (action === 'ip') {
      await link(data);
    } else if (action === 'chromeTV' && room.state) {
      const address = 'http://127.0.0.1:' + room.port + '/tv';
      try {
        await promisify(execFile)('/usr/bin/open', [
          '-a',
          'Google Chrome',
          address,
        ]);
      } catch {
        throw Error(
          'Could not open Google Chrome. Open this address in Chrome on this Mac: ' +
            address,
        );
      }
    } else if (action === 'tv') {
      showTV();
    } else if (action === 'home') {
      if (room.state?.phase === 'finished') {
        saved = null;
        db.put('live', null);
      }
      room.record('exit', { phase: room.state?.phase });
      room.record = silent;
      room.state = undefined;
      room.disconnect();
      tv?.close();
    } else if (action === 'host' && room.state) {
      const s = room.state;
      if (
        s.room === data.room &&
        s.phase === data.phase &&
        s.clue?.id === data.clue &&
        s.turn === data.turn &&
        s.step === data.step &&
        s.round === data.round
      )
        room.command(data.action, data.id, data.amount);
      else
        room.record('host.stale', {
          action: data.action,
          id: data.id,
          phase: data.phase,
          turn: data.turn,
        });
    } else if (action === 'settings') {
      if (
        !Number.isInteger(data.seconds) ||
        data.seconds < 1 ||
        data.seconds > 120
      )
        throw Error('Use 1–120 seconds.');
      const generationThinking = thinkingLevel(
        data.model,
        data.generationThinking,
      );
      const reviewThinking = thinkingLevel(data.review, data.reviewThinking);
      if (data.key && !data.key.trim())
        throw Error('Enter a valid Gemini API key.');
      if (data.forget) db.put('key', '');
      else if (data.key) {
        if (!safeStorage.isEncryptionAvailable())
          throw Error('Keychain unavailable');
        db.put(
          'key',
          safeStorage.encryptString(data.key.trim()).toString('base64'),
        );
      }
      settings = {
        seconds: data.seconds,
        generationThinking,
        reviewThinking,
        avoidRepeats: data.avoidRepeats !== false,
        model: data.model.trim(),
        review: data.review.trim(),
        search: data.search,
      };
      if (!settings.avoidRepeats) db.put('recentBoards', []);
      logs.enabled = data.logging !== false;
      db.put('logging', logs.enabled);
      db.put('settings', settings);
    } else if (action === 'delete') {
      library = library.filter((g) => g.id !== data);
      db.put('library', library);
      db.put('report:' + data, []);
    } else if (action === 'save') {
      const game = normalize(data);
      game.createdAt =
        library.find((g) => g.id === data.id)?.createdAt ?? game.createdAt;
      saveGame(game, data.id);
    } else if (action === 'import') {
      const pick = await dialog.showOpenDialog(host, {
        filters: [{ name: 'Game', extensions: ['json'] }],
      });
      if (!pick.canceled)
        saveGame(
          normalize(JSON.parse(await readFile(pick.filePaths[0], 'utf8'))),
        );
    } else if (action === 'export') {
      const pick = await dialog.showSaveDialog(host, {
        defaultPath: 'Jeopairdy.json',
      });
      if (pick.filePath)
        await writeFile(
          pick.filePath,
          JSON.stringify(
            library.find((g) => g.id === data),
            null,
            2,
          ),
        );
    } else if (action === 'draft' && !busy) {
      if (!data.topics || data.topics !== draft.topics)
        db.put('previousRun', '');
      draft = data;
      db.put('draft', draft);
    } else if (
      ['sample', 'generate', 'skip', 'test', 'replace', 'refreshClue'].includes(
        action,
      ) &&
      !busy
    ) {
      const apiKey = key();
      const id = randomUUID();
      const record = logs.open('generation', id, apiKey);
      const continuing =
        action === 'generate' || action === 'skip' || action === 'sample';
      const previous = continuing ? db.get('previousRun', '') : undefined;
      if (continuing) db.put('previousRun', id);
      const rollback =
        action === 'generate' && data.previousBoard && draft.awaitingApproval
          ? draft
          : undefined;
      generating = action === 'generate' || action === 'skip';
      if (generating) data.reviewFirst = data.reviewSecond = true;
      if (continuing || action === 'replace') {
        const history = db.get<string[][]>('recentBoards', []);
        const last =
          data.previousBoard?.flatMap((c: Grid[number]) =>
            c.clues.map((p) => p.answer),
          ) ?? [];
        const recent =
          settings.avoidRepeats === false
            ? []
            : avoidList([
                last,
                ...history,
                ...library
                  .slice(0, 5)
                  .map((g) => allPairs(g).map((p) => p.answer)),
              ]);
        const priorAngle = db.get('lastAngle', '');
        const choices = angles.filter((x) => x !== priorAngle);
        const angle = choices[Math.floor(Math.random() * choices.length)];
        db.put('lastAngle', angle);
        data.variety = { avoid: recent, angle };
      }
      tokens = generating ? (data.spentTokens ?? 0) : 0;
      record('start', {
        pipeline: 4,
        action,
        previous,
        settings,
        input: action === 'test' ? undefined : data,
      });
      let stage = '';
      const abort = new AbortController();
      let release: (() => void) | undefined;
      if (generating)
        control = {
          id,
          state: 'running',
          change(action) {
            if (this.state === 'cancelling') return;
            if (action === 'cancelGeneration') {
              this.state = 'cancelling';
              abort.abort();
            } else if (action === 'pauseGeneration' && this.state === 'running')
              this.state = 'pausing';
            else if (action === 'resumeGeneration') this.state = 'running';
            else return;
            record(action, { step: busy });
            if (this.state !== 'pausing') release?.();
            push();
          },
        };
      const request = gemini(
        apiKey,
        settings.model,
        settings.review,
        (event, detail) => {
          record(event, detail);
          if (event === 'model.response') {
            requestStarted = undefined;
            tokens +=
              Number(
                (detail?.usage as { totalTokenCount?: number })
                  ?.totalTokenCount,
              ) || 0;
            push();
          }
          if (event === 'model.request') {
            requestStarted = Date.now();
            busy =
              stage +
              ' · ' +
              detail?.model +
              (detail?.level
                ? ' · ' + String(detail.level).toLowerCase()
                : '') +
              ' · request ' +
              detail?.call;
            push();
          }
        },
        abort.signal,
        settings,
      );
      const ask: typeof request = async (...args) => {
        if (control?.state === 'pausing') {
          control.state = 'paused';
          record('paused', { step: busy });
          await new Promise<void>((resolve) => {
            release = resolve;
            push();
          });
          release = undefined;
        }
        abort.signal.throwIfAborted();
        const response = await request(...args);
        abort.signal.throwIfAborted();
        return response;
      };
      const checkpoint = (step: string) => {
        if (step)
          record('stage', { step, draft: continuing ? draft : undefined });
        requestStarted = undefined;
        preview = undefined;
        stage = step;
        busy = step;
        if (generating) draft.spentTokens = tokens;
        db.put('draft', draft);
        push();
      };
      try {
        if (action === 'test') {
          checkpoint('Testing models');
          await ask('Return {"ok":true}');
          await ask('Return {"ok":true}', true);
        } else if (action === 'refreshClue') {
          const saved = library.find((g) => g.id === data.gameId);
          if (data.gameId ? !saved : !draft.awaitingApproval)
            throw Error('Game is no longer available.');
          const input: Draft = saved ? data.completed : draft;
          tokens = input.spentTokens ?? 0;
          const updated = await refreshClue(
            input,
            data.round,
            data.index,
            ask,
            checkpoint,
            settings.search,
            data.candidate,
          );
          updated.spentTokens = tokens;
          if (saved) {
            saveGame(
              { ...compile(updated), createdAt: saved.createdAt },
              saved.id,
            );
            db.put('report:' + saved.id, updated.notes);
          } else draft = updated;
          record('refreshed', { updated });
          return updated;
        } else if (action === 'replace') {
          checkpoint('Regenerating clue');
          const g: GameConfig = data.game,
            p = allPairs(g)[data.index];
          const revised = await replace(
            { ...empty(), ...g.metadata, variety: data.variety },
            {
              ...p,
              index: data.index,
              category: data.category,
              level: data.index === 60 ? 5 : (data.index % 5) + 1,
            },
            'Host requests a different clue',
            allPairs(g),
            ask,
          );
          record('replacement', { revised });
          return revised;
        } else {
          draft = data;
          if (action === 'sample') {
            checkpoint('Exploring categories');
            draft.sample = await writeGrid(draft, ask, true);
            record('sample', { sample: draft.sample });
          } else {
            checkpoint('Preparing');
            await generate(
              draft,
              ask,
              checkpoint,
              settings.search,
              action === 'skip',
              (grid) => {
                preview = grid;
                push();
              },
            );
            if (draft.awaitingApproval) {
              if (settings.avoidRepeats !== false)
                rememberBoard(draft.rounds[0]);
              record('approval', { draft });
              return { awaitingApproval: true };
            }
            const game = compile(draft);
            record('compiled', { game, notes: draft.notes });
            saveGame(game);
            db.put('report:' + game.id, draft.notes);
            db.put('previousRun', '');
            const completed = draft;
            draft = empty();
            return {
              gameId: game.id,
              completed,
              tokens,
              notes: db.get('report:' + game.id, []),
            };
          }
        }
      } catch (e) {
        if (rollback) draft = { ...rollback, spentTokens: tokens };
        if (abort.signal.aborted) {
          record('cancelled', { step: busy, draft });
          return { cancelled: true };
        }
        record('failure', { step: busy, message: String(e) });
        throw e;
      } finally {
        record('end', { step: busy });
        control = undefined;
        generating = false;
        checkpoint('');
      }
    }
    push();
  });
  host.on('closed', () => {
    room.record('quit', { phase: room.state?.phase });
    if (room.port) room.stop();
    db.db.close();
    void logs.flush().then(() => app.quit());
  });
}
