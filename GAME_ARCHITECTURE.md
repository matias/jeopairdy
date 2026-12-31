# Jeopairdy Game Architecture

## Desktop edition

See [the Mac setup and playtest guide](desktop/README.md). The original hosted app remains at the repository root. The separate `desktop/` pnpm workspace builds an Electron app with esbuild. It shares `shared/types.ts` game content types with the web app. Electron owns live game state rather than exposing the Firestore client or a host role over the network.

| Component                           | Responsibility                                                                                                                                     |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `desktop/src/main.ts`, `preload.ts` | Host-only IPC, external TV lifecycle, QR addresses, dialogs, encrypted key, local game library and generation orchestration                        |
| `display.tsx`                       | Private host and public TV React views. The TV receives a projection with unrevealed solutions, private submissions and reconnect secrets removed. |
| `room.ts`, `phone.tsx`              | Local HTTP assets, WebSockets, player-specific projections, reconnect tokens, clock measurements and phone input                                   |
| `game.ts`                           | Authoritative transitions, scoring, opening, acceptance, turn selection and Final                                                                  |
| `config.ts`, `generate.ts`          | GameConfig validation, sample board, Gemini prompts, independent reviews, bounded repair and manual regeneration                                   |
| `store.ts`                          | SQLite snapshots in Electron userData under Jeopairdy/games.sqlite                                                                                 |

The public TV window opens independently of monitor count. On a single screen it is a resizable window with a distinct title for window sharing. With an extended screen the host can move the same window there in full screen. **Open TV in Chrome** opens the same public React view at `http://127.0.0.1:PORT/tv` for Chrome tab casting. The local server restricts the display assets, audio and separate /tv WebSocket to loopback. Browser displays reconnect and receive the same redacted snapshots as the Electron TV. Their only accepted message selects audio output. They never enter the player protocol.

The desktop display reuses the hosted JeopardyTitle component. The build embeds Gyparody, Swiss 911, Korinna and Univers from `public/fonts` for offline rendering. The TV shows score cards above the board. For regular clues, `presentation.tsx` shows the round heading, category, value and fitted clue text, adding the solution only at reveal. Timing and queue details remain on the host. The phone uses a stationary, nonselectable pointer-down button.

At the start of each regular round, the Mac shuffles all clue IDs once and records the start time. Both host and TV show category headers immediately and reveal five values every 400 ms in that order. Selecting a clue ends the effect. The TV plays the existing local lobby, board fill, timeout and Final cues through `lib/audio.ts`. Enabling sound in Chrome routes playback to that tab. Closing it returns playback to the Electron TV window if open. The private host never plays game audio. The desktop build copies the files listed in `desktop/src/cues.json` from `public/jeopardy` into `dist/audio`. The TV resolves audio relative to its display URL. Electron reads the packaged files and Chrome uses the loopback-only allowlist in room.ts.

During creation, `stream.ts` parses Gemini SSE for host-only previews in `CreationBoard.tsx`. The host receives partial categories and complete pairs until the entire response validates. Only validated boards enter the draft. Review runs automatically during generation. The three tabs show review outcomes per clue, and the summary follows the host into Saved Games without a per-game review action. Edit Game loads saved notes by game ID in a collapsed section above the clues. Viewing notes makes no model requests. Both regular rounds pause at a saved approval checkpoint after review. Regenerating Double retains the first board, marks and notes. The host sees elapsed time per request and pulsing empty cells while waiting. Single-clue refreshes on regular boards at approval or after completion run on a copy with a single-item review against the rest of the game. Successful changes update the draft or the same saved game and report. The host can regenerate against the actual previous board or keep it and continue. Completion opens Final with the recommended choice saved and four alternatives. Selecting another candidate saves the displayed category, clue and answer verbatim under the same game ID without a model call. Only the recommended candidate receives automatic review. Returning to it restores its review notes. Refresh replaces all five candidates after successful generation and review. Only the chosen Final enters the library. Start game opens the normal lobby. Feedback goes to the writer, audits, batch revisions and Final selection. Blind solving receives only the clues and categories with indices and levels. Token totals accumulate across the draft’s generation stages, excluding sample previews. Pipeline 4 keeps the previous run ID links. Offline replay of pipeline 3 retains its original length guidance.

Generation controls are host-only and scoped to a run ID. Pause waits at the next model request boundary. Resume releases the same in-memory run. Cancel aborts the active fetch or releases the paused wait and preserves the last validated draft. Cancelled logs replay as timelines.

### Time and turns

The server compares monotonic times. It estimates each phone’s clock offset from the lowest round-trip sample among recent probes. The phone timestamps a pointer-down event before waiting for a reply. The host waits up to 1.2 seconds for readiness confirmations. If some are missing, it offers Retry or Proceed Anyway. Once committed, the common opening is at least 300 ms in the future. Every pre-open tap resets that player's 250 ms penalty. Holding or tapping during a post-open penalty does not queue input. The phone requests one optional 50 ms vibration per opening nonce when its buzzer becomes eligible, after any penalty expires. Vibration support has no effect on input or host timing.

The Mac orders eligible presses by estimated touch time with random exact ties. A first contender starts a bounded 55–180 ms collection interval based on recent network delays. A selected turn cannot be displaced. The acceptance period defaults to 10 seconds, configurable between games. The interval includes opening and excludes closing. At zero only in-flight earlier taps within the allowance can still qualify. Incorrect deducts once and advances or waits on the original clock. Reveal requires a correct ruling, exhaustion of all players, or expiry with no pending turns. Final has a separate answer clock. During wagers the host chooses 1–3,600 whole seconds (default 60). Showing the clue commits the duration to the session and locks wagers. Starting the timer opens phone submissions until the Mac deadline. Only the last accepted response counts. The host sees submission status by player while writing. Once every finalist has submitted, the host may lock responses early and enter review. The Mac verifies completeness before closing submissions. The first reveal still requires a separate action. TV review combines already judged history with remaining finalists in stable reveal order. Only the current player’s uncovered fields and earlier public results are visible. Up to five columns per row keep the responses visible alongside the ending scores. Timing assumes honest devices and estimates rather than proves physical order.

### Recovery and generation

On first launch only, the main bundle seeds a missing library with the pop culture sample from sample_games and Around the table. Existing libraries, including empty ones, are preserved. Both games play without Gemini. SQLite stores the reusable library, draft, review reports, settings and one live session separately. Reopening preserves completed turns and scores. The host library shows the saved session above the game list with its topics, phase, player count and Resume session action. End Session requires confirmation and clears only the inactive live session from memory and SQLite. For safety an interrupted readiness check or empty live window returns to reading. A window with accepted buzzes closes to new presses and preserves the queue. An interrupted Final timer returns to the pre-timer state with saved answers. The server remembers the port when possible. A private reconnect QR can restore identity on a different origin.

The Mac packaging script builds the standard and Retina icon set from desktop/assets/Jeopairdy.png and sets CFBundleIconFile before signing. The dmg script stages the app and Applications shortcut in a temporary folder, then creates and verifies a compressed disk image. For distribution, desktop/release.mjs signs nested Electron components before the app and DMG, submits the DMG with a Keychain profile, and validates the stapled ticket and Gatekeeper assessment. Local builds remain ad hoc signed. The Mac window title is “Jeopairdy — Host view” and only the host toolbar labels the logo “Host View”. The private host layout uses `host.css` scoped to `.host`. `HostTools.tsx` displays optional metadata.name in the library with a fallback to topics. The original prompt and categories remain expandable and renaming leaves generation inputs unchanged. Create Game occupies 90% of the host viewport in both dimensions throughout generation. Only its body scrolls, keeping the header and model activity visible. Round controls and category headings stick above the clues. The approval feedback field starts on one line and expands while the feedback row has focus. Live play places the player roster, connection timings and score adjustments alongside the board or clue. The TV renders without the host layout wrappers.

Saved Games displays the imported metadata prompt and difficulty. The saved game list scrolls independently with the toolbar, saved session and column headings fixed above it. The library stays behind modal Create Game and Settings dialogs. Create Game resets the SQLite draft before opening. Reuse topics explicitly seeds only topics and difficulty. Checkpoints support retries within the open dialog. Closing it discards the draft after confirmation for generated content. Settings applies changes including key removal only on Save. Cancel or Escape discards edits. The original game remains unchanged.

Create Game and Reuse topics offer a native Open Settings prompt when the key is missing. Settings opens the fixed AI Studio API keys URL in the system browser and returns to creation after saving a key. Generation runs only on the Mac. Electron safeStorage encrypts the Gemini key using macOS Keychain protection. The library does not require network access. Each completed stage is saved before moving on. Review uses fresh Gemini requests for blind solving and auditing alongside text overlap checks. New installations use gemini-helium with Medium thinking for generation and Low for review. The host selects independent thinking levels for writing and reviewing via `thinking.ts`. Custom model IDs use their API defaults. The main process records the effective levels and selects a different creative angle for each generation attempt. When Avoid recent answers is on, it builds a frequency-ranked list of up to 120 normalized solutions from five library games, six recent first-round drafts and the board being revised. The writer receives these keys and the local reviewer flags exact normalized matches for bounded repair. Blind solves never receive the list. The angle and list are captured in the generation input for offline replay. Writers target 15 words. Local review flags clue text exceeding 20 whitespace-delimited words or 119 Unicode code points including spaces and punctuation. This is a text budget, independent of display wrapping. One batch rewrites flagged items per round, followed by one audit of just those revisions. A saved checking state resumes the last audit without rewriting. A full run takes 10–16 calls excluding previews, retries, round regenerations and manual edits. Warnings can be accepted, but incomplete games fail validation. Model IDs and optional grounding are configurable. Only the phone bundle and player protocol are available to other devices on the LAN.

### Local diagnostics

The main process writes ordered JSONL files under the Electron userData Logs directory. Generation traces capture inputs, checkpoints, requests, visible response text, model versions, usage, failures and the compiled game ID. The game log uses the room ID across restarts and includes the initial config, host actions, joins, reconnects, timing decisions and state revisions. The renderer never serves logs to phones. The files are owner-only, unencrypted, and retained until removed. Settings controls future logging. Never log raw socket envelopes, credentials, reconnect secrets or HTTP headers.

The writer snapshots before mutations and queues disk appends separately from buzzer decisions. The offline replay command verifies completed generation traces using recorded responses and prints game timelines. See [desktop logging instructions](desktop/README.md#local-logs).

## Hosted web edition

### Overview

Jeopairdy is a Jeopardy!-style trivia game built with Next.js (React) frontend and Firebase Firestore for real-time synchronization. The game supports multiple players competing in real-time with a host controlling the game flow.

## Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                    Page Components                          │
│  (host/player/game pages - use IGameClient interface)       │
└─────────────────────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────┐
│              createGameClient() Factory                     │
│  (lib/game-client-factory.ts)                               │
└─────────────────────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────┐
│                   FirestoreClient                           │
│  (lib/firestore-client.ts - real-time sync via Firestore)   │
└─────────────────────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────┐
│                  Firebase Firestore                         │
│  (Cloud-hosted real-time database)                          │
└─────────────────────────────────────────────────────────────┘
```

### Key Files

- **`lib/game-client-interface.ts`** - Common interface (`IGameClient`) for the game client
- **`lib/game-client-factory.ts`** - Factory that creates the FirestoreClient
- **`lib/firestore-client.ts`** - Firestore client implementation
- **`lib/firebase.ts`** - Firebase initialization and authentication
- **`firestore.rules`** - Security rules for Firestore

### Environment Variables

Add these to your `.env.local` file (local dev) or `.dev.vars` (Wrangler preview/deploy):

```env
# Firebase configuration (get from Firebase Console)
NEXT_PUBLIC_FIREBASE_API_KEY=your-api-key
NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=your-project.firebaseapp.com
NEXT_PUBLIC_FIREBASE_PROJECT_ID=your-project-id
NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET=your-project.appspot.com
NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID=123456789
NEXT_PUBLIC_FIREBASE_APP_ID=your-app-id

# Optional: Restrict who can host games
NEXT_PUBLIC_HOST_ALLOWLIST=host1@example.com,host2@example.com

# AI API key (required for game creation)
GEMINI_API_KEY=your-gemini-key

# Optional: Slack notifications
SLACK_WEBHOOK_URL=
```

### Hosting

The app deploys to **Cloudflare Workers** via [OpenNext](https://opennext.js.org/cloudflare) at `https://jeopairdy.good-fairy.workers.dev`.

- `pnpm run deploy` — build and deploy
- `pnpm run preview` — local Worker preview
- `pnpm run dev` — standard Next.js dev server

Set production secrets with `pnpm wrangler secret put GEMINI_API_KEY` (and other vars as needed). Add the workers.dev hostname to Firebase Auth authorized domains for Google host sign-in.

### Firebase Setup

1. Create a Firebase project at https://console.firebase.google.com
2. Enable **Firestore Database** in production mode
3. Enable **Anonymous Authentication** under Authentication > Sign-in method
4. Enable **Google Sign-In** under Authentication > Sign-in method (for host authentication)
5. Add a Web App and copy the config values to `.env.local`
6. Deploy security rules: `firebase deploy --only firestore:rules`

### Firestore Data Model

```
games/
└── {roomId}/
    ├── metadata/
    │   └── info          # hostId, createdAt
    ├── config/
    │   └── current       # GameConfig (categories, clues, etc.)
    ├── state/
    │   └── current       # GameState (status, currentPlayer, etc.)
    ├── players/
    │   └── {playerId}/   # Player data (name, score, wagers, etc.)
    └── buzzes/
        └── {buzzId}/     # Buzz records with serverTimestamp

savedGames/
└── {gameId}/             # Saved game configs for reuse
    ├── ...gameConfig
    ├── savedAt
    └── savedBy           # User who saved the game
```

## Core Components

### Client-Side Pages

- **`app/host/[roomId]/page.tsx`** - Host control interface
- **`app/player/[roomId]/page.tsx`** - Player interface with buzzer
- **`app/game/[roomId]/page.tsx`** - Public game display (viewer mode)
- **`app/join/page.tsx`** - Player join page
- **`app/create-game/page.tsx`** - Game creation interface
- **`app/load-game/page.tsx`** - Load saved game

#### Interactive Game Creation Flow

The create-game page orchestrates an iterative chat-driven workflow with Gemini 3.7 Flash:

1. **Parameter entry:** Host supplies topics, difficulty, and optional source text.
2. **Sample iteration:** Client-side calls to `/api/generate` request sparse sample categories using prompt builders in `lib/prompts.ts`. The host can review rendered categories/clues plus the model's commentary, then submit feedback for additional iterations.
3. **Finalization:** When satisfied, the host requests full rounds. The client sequentially generates Jeopardy, Double Jeopardy (excluding prior answers), and Final Jeopardy JSON payloads, then converts them into a `GameConfig`. Each round generation has a 5-minute timeout; if a stage fails or hangs, the host can use "Retry [stage]" to redo that stage without losing completed rounds.
4. **Deployment:** The completed config is saved to Firestore and loaded into the game room.

Only the final `GameConfig` touches Firestore; iterative samples remain client-side for rapid experimentation.

##### Conversation state

- `/api/generate` creates and manages Gemini chat sessions keyed by a conversation ID. The first sample request spins up a chat with the system instructions from `lib/prompts.ts`; every subsequent regeneration, round build, or Final Jeopardy request sends only the incremental user message while reusing that conversation ID when the server isolate is still warm.
- The client always resends `instructions` on each request so a cold start or Worker restart can recover by creating a new chat session.
- Because the model retains state within a warm session, feedback supplied during the sample loop directly influences the final Jeopardy rounds without manually restating previous prompts.

##### Firebase on Cloudflare Workers

Firebase SDK uses protobufjs, which calls `new Function()` at module load time and crashes on Workers (`EvalError: Code generation from strings disallowed`). Client-side Firebase code in `lib/firebase.ts`, `lib/firestore-client.ts`, and `lib/game-client-factory.ts` uses lazy `require()` inside functions so Firebase is only loaded in the browser when game/auth methods run, not during Worker SSR.

### Shared Types

- **`shared/types.ts`** - TypeScript types for game state and messages

## Game State Structure

### GameStatus Enum

The game progresses through these states:

1. **`waiting`** - Room created, no game loaded
2. **`ready`** - Game loaded, waiting to start
3. **`selecting`** - Host selecting clues from board
4. **`clueRevealed`** - Clue displayed, buzzer locked (host reads clue)
5. **`buzzing`** - Buzzer unlocked (host clicked "Unlock Buzzers"), players can buzz
6. **`answering`** - Player selected (after tie resolution), waiting for answer
7. **`judging`** - Host can judge answer (after revealing answer to players)
8. **`finalJeopardyWagering`** - Final Jeopardy: players placing wagers
9. **`finalJeopardyClueReading`** - Final Jeopardy: host reading clue (before timer)
10. **`finalJeopardyAnswering`** - Final Jeopardy: players writing answers (60s countdown)
11. **`finalJeopardyJudging`** - Final Jeopardy: host judging players sequentially
12. **`finished`** - Game complete

### GameState Object

```typescript
interface GameState {
  roomId: string;
  config: GameConfig | null; // Game questions/categories
  status: GameStatus;
  currentRound: 'jeopardy' | 'doubleJeopardy' | 'finalJeopardy';
  selectedClue: { categoryId: string; clueId: string } | null;
  players: Map<string, Player>;

  // Buzzer management
  buzzerOrder: string[]; // Raw chronological order of all buzzes
  resolvedBuzzerOrder?: string[]; // Order with tie resolution (currentPlayer first)
  displayBuzzerOrder?: string[]; // Static display order (never changes after tie resolution)
  currentPlayer: string | null; // Player currently answering
  judgedPlayers?: string[]; // Players who have been judged for current clue
  buzzerUnlockTime?: number; // Timestamp when buzzers were unlocked

  // Final Jeopardy state
  finalJeopardyInitialScores?: Map<string, number> | Record<string, number>;
  finalJeopardyJudgingOrder?: string[]; // Player IDs sorted by initial score (ascending)
  finalJeopardyClueShown?: boolean;
  finalJeopardyCountdownStart?: number;
  finalJeopardyCountdownEnd?: number; // Timestamp when countdown expires
  finalJeopardyJudgingPlayerIndex?: number;
  finalJeopardyRevealedWager?: boolean;
  finalJeopardyRevealedAnswer?: boolean;

  // Game control
  lastCorrectPlayer?: string | null; // Player with board control
  notPickedInTies?: string[]; // Fairness tracking for tie resolution
  hostId: string;
}
```

## Game Flow

### Regular Rounds (Jeopardy & Double Jeopardy)

1. **Host selects clue** → `selectClue(categoryId, clueId)`
   - Status: `clueRevealed`
   - Buzzer locked
   - Clue displayed on all screens

2. **Host reads clue, then unlocks buzzers** → `unlockBuzzers()`
   - Status: `buzzing`
   - Players can buzz in
   - 20-second timer starts
   - Firestore tracks all buzzes with server timestamps

3. **Tie resolution** (250ms window)
   - All buzzes within 250ms are considered "tied"
   - Host client selects one player using fairness algorithm
   - `currentPlayer` set, `displayBuzzerOrder` created (static)
   - Status: `answering`

4. **Host judges** (can happen immediately, no need to reveal answer first)
   - Host sees judging controls for `currentPlayer`
   - Can mark Correct/Incorrect
   - If incorrect and other players buzzed, next player becomes `currentPlayer`
   - If correct or no more players, host returns to board

5. **Return to board** → `returnToBoard()`
   - Status: `selecting`
   - Clears buzzer state, resets for next clue

### Buzzer Logic Details

**Tie Resolution:**

- 250ms window: all buzzes within 250ms of first buzz are "tied"
- Fairness algorithm: prioritizes players who haven't been picked in previous ties
- `displayBuzzerOrder`: set once when tie resolved, never changes (for UI consistency)
- `resolvedBuzzerOrder`: updated as judging progresses (for logic)

**Late Buzzes:**

- Buzzes after 250ms window are "late" but still shown in UI
- Added to `displayBuzzerOrder` when they arrive
- Can answer if earlier players are judged incorrect

**Judging Multiple Players:**

- When first player judged incorrect, client finds next unjudged player in `displayBuzzerOrder`
- Sets that player as `currentPlayer`
- Host can judge them, repeat until all judged or someone correct

### Final Jeopardy Flow

1. **Initialize Final Jeopardy** → `startFinalJeopardy()`
   - Captures snapshot of player scores → `finalJeopardyInitialScores`
   - Creates judging order (ascending by score) → `finalJeopardyJudgingOrder`
   - Status: `finalJeopardyWagering`
   - Only players with score > 0 can participate

2. **Players wager** → `submitWager(wager)`
   - Client validates: 0 ≤ wager ≤ player.score
   - No auto-advance (host manually shows clue)

3. **Host shows clue** → `showFinalJeopardyClue()`
   - Requires all eligible players to have wagered
   - Status: `finalJeopardyClueReading`
   - Clue displayed, no timer yet
   - Host reads clue aloud

4. **Host starts timer** → `startFinalJeopardyTimer()`
   - Status: `finalJeopardyAnswering`
   - Starts 60-second countdown
   - Sets `finalJeopardyCountdownEnd` timestamp

5. **Players answer** → `submitFinalAnswer(answer)`
   - Client checks if countdown expired
   - Rejects submissions after `finalJeopardyCountdownEnd`
   - No auto-advance (host manually starts judging)

6. **Host starts judging** → `startFinalJeopardyJudging()`
   - Status: `finalJeopardyJudging`
   - Sets `finalJeopardyJudgingPlayerIndex = 0` (lowest score first)

7. **Sequential judging** (for each player in order):
   - `revealFinalJeopardyWager()` - Shows player's wager on game display
   - `revealFinalJeopardyAnswer()` - Shows player's answer on game display
   - `judgeFinalJeopardyAnswer(playerId, correct)` - Applies wager, moves to next player
   - When last player judged, status: `finished`

## Host Controls

### Main Game Controls

- **Select Clue** - Click on game board clue
- **Unlock Buzzers** - Allow players to buzz in (after reading clue)
- **Reveal Answer** - Show answer to players (optional, doesn't block judging)
- **Judge Answer** - Mark current player Correct/Incorrect
- **Back to Board** - Return to clue selection
- **Next Round** - Advance from Jeopardy → Double Jeopardy
- **Start Final Jeopardy** - Advance from Double Jeopardy → Final Jeopardy
- **Manual Score Adjustment** - Adjust any player's score manually

### Final Jeopardy Controls

- **Show Clue** - Reveal clue (requires all eligible players wagered)
- **Start Timer** - Begin 60-second countdown (after reading clue)
- **Start Judging** - Begin sequential judging process
- **Reveal Wager** - Show current player's wager on game display
- **Reveal Answer** - Show current player's answer on game display
- **Correct/Incorrect** - Judge current player, auto-advance to next

## FirestoreClient Implementation

### Key Methods

- `connect()` - Authenticate with Firebase (anonymous auth)
- `joinRoom(roomId, playerName, role)` - Join as host/player/viewer
- `selectClue(categoryId, clueId)` - Select and reveal clue
- `unlockBuzzers()` - Manually unlock buzzers for players
- `buzz()` - Player buzzes in (writes to buzzes subcollection)
- `judgeAnswer(playerId, correct)` - Judge player, move to next if incorrect
- `returnToBoard()` - Reset to clue selection
- `nextRound()` - Advance round
- `startFinalJeopardy()` - Start Final Jeopardy
- `showFinalJeopardyClue()` - Show clue (no timer)
- `startFinalJeopardyTimer()` - Start 60-second countdown
- `startFinalJeopardyJudging()` - Begin judging
- `judgeFinalJeopardyAnswer(playerId, correct)` - Judge and advance

### Real-time Subscriptions

The FirestoreClient uses `onSnapshot()` listeners for real-time updates:

- **metadata** - Host info, room creation time
- **config** - Game configuration (categories, clues)
- **state** - Current game state (status, current player, etc.)
- **players** - Player collection (scores, wagers, answers)
- **buzzes** - Buzz records for tie resolution

### Buzzer Processing (Host Client)

The host's FirestoreClient processes buzzes:

1. Listens to `buzzes` subcollection ordered by `serverTimestamp`
2. When new buzzes arrive, waits 300ms (tie window + buffer)
3. Applies tie resolution algorithm
4. Updates game state with selected player

## Key Technical Details

### Buzzer Timing

- **Server timestamp**: Firestore `serverTimestamp()` for accurate ordering
- **Tie window**: 250ms from first server timestamp
- **Selection**: Uses server timestamps for accuracy (accounts for network latency)

### Tie Fairness

The tie resolution algorithm ensures fair treatment of players who frequently tie:

1. **Track passed-over players**: `notPickedInTies` array stores player IDs who were in a tie but not selected
2. **Priority selection**: When a tie occurs, players in `notPickedInTies` get priority
3. **Update tracking**: After selection:
   - Remove selected player from `notPickedInTies`
   - Add other tied players (who weren't selected) to `notPickedInTies`

**Algorithm in `selectFromTie()`:**

```javascript
// Priority: players who haven't been picked in previous ties
const priorityPlayers = tiedPlayerIds.filter((id) =>
  notPickedInTies.includes(id),
);

// Select from priority list if available, otherwise first by timestamp
const selectedPlayerId =
  priorityPlayers.length > 0 ? priorityPlayers[0] : tiedPlayerIds[0];

// Update tracking list
notPickedInTies = notPickedInTies.filter((id) => id !== selectedPlayerId);
tiedPlayerIds.forEach((id) => {
  if (id !== selectedPlayerId && !notPickedInTies.includes(id)) {
    notPickedInTies.push(id);
  }
});
```

This ensures fair rotation among players who frequently tie, rather than always favoring the same player.

### Display Order vs Logic Order

- **`displayBuzzerOrder`**: Static, set once when tie resolved, used for UI
- **`resolvedBuzzerOrder`**: Dynamic, updated as judging progresses, used for finding next player
- UI always shows `displayBuzzerOrder` to avoid confusion from reordering

### Countdown Timer

- **Server-authoritative**: Firestore stores `finalJeopardyCountdownEnd` timestamp
- **Client calculation**: Clients calculate remaining time: `countdownEnd - Date.now()`
- **Locking**: Client rejects submissions after countdown expires
- **Display**: Updates every 100ms on client

### Final Jeopardy Judging Order

- **Fixed at start**: `finalJeopardyJudgingOrder` set when Final Jeopardy initializes
- **Based on initial scores**: Ascending order (lowest score first)
- **Never changes**: Order remains fixed even as scores change during judging
- **Sequential**: Host reveals wager → reveals answer → judges → next player

## File Structure

```
jeopairdy/
├── app/                         # Next.js pages
│   ├── api/                    # API routes
│   │   ├── generate/          # AI generation endpoint
│   │   └── slack/             # Slack notifications
│   ├── host/[roomId]/          # Host control page
│   ├── player/[roomId]/        # Player page
│   ├── game/[roomId]/          # Game display page
│   ├── join/                   # Join page
│   ├── create/                 # Create room page
│   ├── create-game/            # Game creation
│   └── load-game/              # Load saved game
├── components/                  # React components
│   ├── Buzzer/                 # Player buzzer component
│   ├── ClueDisplay/            # Clue/question display
│   ├── GameBoard/              # Jeopardy board
│   └── Scoreboard/             # Player scores
├── lib/                         # Client utilities
│   ├── game-client-interface.ts # IGameClient interface
│   ├── game-client-factory.ts   # Factory for creating client
│   ├── firestore-client.ts      # Firebase/Firestore client
│   ├── firebase.ts              # Firebase initialization
│   ├── host-allowlist.ts        # Host access control
│   ├── prompts.ts               # AI prompt builders
│   └── slack.ts                 # Slack notifications
├── shared/                      # Shared types
│   └── types.ts                 # TypeScript definitions
└── firestore.rules              # Firebase security rules
```

## Important Patterns

### State Updates

- All state changes happen via Firestore writes
- Firestore `onSnapshot()` broadcasts changes to all clients
- Clients update local state from snapshots
- No client-side state mutations (except UI-only state like form inputs)

### Role-Based Access

- **Host**: Can control game flow, judge answers, adjust scores (requires Google sign-in)
- **Player**: Can buzz, submit wagers/answers (anonymous auth)
- **Viewer**: Read-only, sees game display (anonymous auth)

### Security Rules

Firestore security rules enforce:

- Only authenticated users can read/write game data
- Only the host can modify game state and config
- Players can only modify their own player document
- Players can only create buzz records, not modify or delete

### Reconnection

- Players can reconnect with stored `playerId` from localStorage
- Firestore listeners automatically resume on reconnection
- Player state persists in Firestore

## Common Operations

### Adding a New Game Action

1. Add message type to interface if needed
2. Add method to `IGameClient` interface in `lib/game-client-interface.ts`
3. Implement method in `FirestoreClient` class in `lib/firestore-client.ts`
4. Update Firestore writes/reads as needed
5. Update security rules if needed
6. Update UI components to call new method via `IGameClient`

### Modifying Game Flow

- Check `lib/firestore-client.ts` for state transition logic
- Update status checks in relevant methods
- Ensure Firestore writes update state correctly
- Update client UI to handle new states

### Debugging

- Game state visible in Firebase Console
- Console logs in FirestoreClient for event tracing
- Browser console shows Firestore operations
- "Dump Game Config" button exports current config
