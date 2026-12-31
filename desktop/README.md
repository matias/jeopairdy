# Jeopairdy Desktop

This workspace hosts a complete game from a Mac. No Firebase account or Gemini key is needed to play either included game, **Pop culture, news, geography, and animal facts** or **Around the table**. New libraries include both games.

## Build and run on macOS

Use Node 24 or later and the pnpm version in the root package manifest. From the repository root run

```sh
pnpm install --frozen-lockfile
pnpm --dir desktop build
pnpm --dir desktop start
```

The build type-checks the desktop workspace and bundles the Electron main process, preload bridge, host and TV display, and phone client into `desktop/dist`. Start rebuilds and launches Electron. Restart after source changes. No Firebase project, hosted web server or API key is needed for local play.

To try a fresh installation without touching your library, run the following after building.

```sh
pnpm --dir desktop exec electron . --isolated-test
```

A normal launch uses `~/Library/Application Support/Jeopairdy/games.sqlite`. The isolated flag selects a temporary profile. On first launch, `src/main.ts` seeds the library with the built-in example and [the bundled sample](sample_games/pop-culture-news-geography-animals.json). Updating that JSON requires a rebuild. No manual copy is needed. Existing libraries can use **Import JSON** to add a revised sample.

## Package a local Mac app

Run on macOS with the command-line tools installed.

```sh
pnpm --dir desktop package
open desktop/release/Jeopairdy.app
```

The package script builds for the current Mac architecture, creates the Mac icon from `assets/Jeopairdy.png`, and ad hoc signs and verifies the app. Set `JEOPAIRDY_RELEASE_DIR` to choose a different output directory relative to `desktop/`. Use the same variable when running packaged tests.

## Create a disk image

From the repository root, run `pnpm --dir desktop dmg`. This rebuilds the app, stages only the app and an Applications shortcut, creates a compressed read-only disk image with `hdiutil` and verifies its checksum. The default Apple Silicon output is `desktop/release/Jeopairdy-arm64.dmg`. For a versioned output directory, use `JEOPAIRDY_RELEASE_DIR=release/1.0.0 pnpm --dir desktop dmg`.

Open the DMG, drag Jeopairdy into Applications and eject the disk image. The app is built for the current architecture. Local builds use an ad hoc signature. Use the signed release workflow below for distribution.

## Sign and notarize a Mac release

Use a Mac with Xcode, a valid Developer ID Application certificate with its private key, and a Keychain profile for the same Apple team. If the profile is missing, run `xcrun notarytool store-credentials Jeopairdy` and follow the interactive prompts. Keep credentials in Keychain. Set `JEOPAIRDY_NOTARY_PROFILE` to use another profile. If multiple signing identities are installed, set `JEOPAIRDY_SIGN_IDENTITY` to the exact certificate name or fingerprint from `security find-identity -v -p codesigning`.

Set the version in `desktop/package.json`. From a clean checkout at the repository root, run

```sh
pnpm --dir desktop release:mac
```

This runs tests, builds the app, signs nested Electron code and the app with hardened runtime and secure timestamps, creates and signs the DMG, then **uploads the DMG to Apple**. It waits for acceptance, staples and validates the ticket, checks the signature, disk image and Gatekeeper assessment, and prints the SHA-256 digest. Distribute the final DMG from the printed versioned directory under `desktop/release/`. The ticket is stapled to the DMG. No GitHub release is published.

Use `pnpm --dir desktop release:mac --sign-only` to exercise signing without submitting. If the wait times out or stapling fails, use the printed resume command with the original DMG. The submission ID is also saved beside it in a `.submission.json` file.

```sh
pnpm --dir desktop release:mac --resume SUBMISSION_ID /absolute/path/to/Jeopairdy-arm64.dmg
```

For a rejection, inspect `xcrun notarytool log SUBMISSION_ID -p Jeopairdy`, correct the issue and build a new release. When upgrading Electron, check the nested binaries in `release.mjs` against the updated framework layout.

## Code guide

Read [GAME_ARCHITECTURE.md](../GAME_ARCHITECTURE.md) before changing the game. In `desktop/src`, `main.ts` handles Electron windows, host commands and persistence. `game.ts` owns the rules and `room.ts` serves the LAN clients. `display.tsx` renders the host and public display, while `phone.tsx` handles player input. Keep private host styling in `host.css`. Generation and review live in `generate.ts`, with incremental previews in `stream.ts` and `CreationBoard.tsx`.

## Cast to NVIDIA SHIELD

1. Connect the Mac and SHIELD to the same Wi-Fi. Load a game and choose **Open TV in Chrome** in the host window.
2. Click **Enable TV sound** in the new tab. The Mac app hands off game audio to that tab.
3. In Chrome, open **Cast** from the menu, choose **Cast tab** under Sources and pick the SHIELD. Keep the TV tab open and return to Electron to host. Sharing the whole screen can expose answers.
4. Stop casting in Chrome and close the tab to return sound to the native TV window if open. The host window stays silent. After a page refresh, click **Enable TV sound** again if prompted.

The TV page is local to the host Mac. Chrome mirrors the tab to the TV. Casting can delay the picture and audio. Buzzer timing on the Mac and phones is unchanged.

Run `node cast-smoke.mjs` from the desktop directory after packaging for an isolated Chrome test. This exercises the local TV page without a physical Cast device.

Run `node --import tsx host-check.mjs` from the desktop directory after building to check host layouts in Chrome. The script prints a temporary screenshot directory and uses synthetic game data.

## Hosting a game

1. Connect the Mac and phones to the same trusted Wi-Fi. Allow local network access and incoming connections when macOS asks. Guest networks with device isolation will block the phones.
2. In Library choose **Load Game**, then **Open TV display**. On one screen, this opens a separate resizable **Jeopairdy — TV Display** window. Choose **Show TV window** to bring it back. Share only that window if your casting software supports it. Mirroring the whole screen exposes private answers. With an extended display, the TV window opens full screen there. If you connect a second monitor later, choose **Move display**. If the QR code uses a VPN address, choose the Wi-Fi address from the lobby menu.
3. Players scan, enter unique names, and keep their browser foregrounded. Start with up to ten players. Both boards fill in shuffled groups of five values every 400 ms. Select a clue and read it aloud. Choose **Unlock buzzers**. If a phone is missing, retry or explicitly proceed.
4. The TV shows scores on the board. During a regular clue, the host keeps the countdown and queue private. The red button means go. The default window is 10 seconds. The first launch changes the former 20-second setting to 10 for new games. You can change it in Settings. A press before opening locks that phone out for 250 ms from its latest early press. Release and tap again after it expires. A held touch cannot win. The first turn is fixed after a brief network allowance. Everyone else can buzz once until the shared clock runs out, including while somebody answers.
5. Judge each spoken response. Incorrect subtracts the clue value and calls the next player, or waits if time remains. Correct ends the clue. Returning to the board is a separate action. On the board or after reveal, expand **Adjust** beside the player and apply a signed score correction.
6. Advance through both boards. Positive scores qualify for Final. While players wager, set **Answer time (seconds)** from 1 to 3,600 (default 60). Choose **Show final clue** to lock wagers. Missing wagers become zero after confirmation. Read the clue, then start the countdown. Finalists type on their phones and tap **Submit**. Look for **Saved** and resubmit revisions before time expires. The last accepted response counts. The host sees who submitted in the player list. Once all finalists submit, choose **Lock answers & start reveals** to finish early or leave the clock running for revisions. Reveal the response and then the wager for each player in ascending score order before ruling correct or incorrect. Each public response and wager stays on the TV through the final scores.
7. **Save & exit** leaves a resumable session. Choose **Resume session** above the Saved Games list, even after restarting the app. **End Session** discards the saved progress after confirmation and keeps the library game. **Load Game** starts over. If a phone does not reconnect, use **Reconnect** under its score and let only that player scan the private QR code. Starting a fresh game replaces the one saved session.

The build copies the four files listed in `src/cues.json` from `public/jeopardy` into the app. Native TV plays these bundled files directly. Chrome TV streams them over loopback. Playback works without a source checkout.

## Create your own game

Choose **Create Game** and then **Open Settings** if prompted. Follow the [Google AI Studio link](https://aistudio.google.com/api-keys) to create a key or paste an existing one. Save settings to return to creation. Generation and review use the Gemini API and can incur charges. The models are editable because access varies. Optional Google Search grounding can incur extra costs. Supplied source text is sent to Google. Never put secrets in source material.

After **Import JSON**, the game appears first in **Saved Games**. Choose **Edit** and enter a **Game name** to rename a game without changing its topics. Clear the name to display the prompt again. Expand a library entry to see its prompt and categories. **Edit** includes a category jump menu. The three-dot menu includes **Export**, **Delete** and **Reuse topics**. Original games stay unchanged. **Reuse topics** copies its topics and difficulty into a fresh, editable draft. It does not send anything to Gemini until you request a preview or generation.

**Create Game** always opens a fresh dialog. Closing it discards unfinished work. In Create, enter topics and audience, preview categories, provide feedback and revise the sample as desired. **Generate first round** writes and automatically reviews 30 clues, then waits for your decision. **Too easy** and **Too hard** insert editable instructions into Feedback. **Regenerate first round** sends the board and feedback for a new version, then waits again. **Keep & continue** advances to Double, which pauses for the same decision before Final. Regenerating Double leaves the first round intact. At either checkpoint or after saving, use the refresh arrow beside a review mark to replace and review just that clue and answer. The game is saved with the recommended Final clue. Choosing an alternate saves it exactly as displayed without further review. The Final refresh arrow requests five new candidates. Only the selected clue is kept when you leave Create. **Start game** opens the lobby. Keep Create open to resume a checkpoint. The host sees solutions as clues arrive. Keep that window private. A checkmark means the review passed, a warning means the issue remains, and skipped reviews are labeled. The status bar counts reported tokens across the draft’s generation and revisions. Sample previews are separate. Open the review summary for details. Use **Saved Games** to edit or play.

**Pause** lets the active call finish and waits before the next request. If that was the last call, the game saves normally. **Resume** continues the same run. **Cancel** stops immediately and keeps your inputs and completed stages. Gemini may still bill for requests already sent. Use **Resume generation** to restart from a saved stage, or **Clear draft** to start over.

New installations use gemini-helium for both generation (Medium) and review (Low). In **Settings**, set **Generation thinking** for writing, samples and replacements, and **Review thinking** for solving, auditing and selecting Final. Helium supports Minimal through Extra high, Hydrogen and Neon support Low through Extra high, and other model IDs use the API default. Higher levels can cost more and take longer. Change the audience and feedback to control difficulty.

**Avoid recent answers** is on by default. The writer receives up to 120 normalized answer names from the five most recent library entries, six first-round drafts and the board being revised. Exact matches enter the regular batch review. Aliases and similar facts can still slip through. Disable this for narrowly themed games where repeating answers is intentional. Saving with it off clears the rolling draft history. Existing library entries, active drafts and logs are retained.

The first launch replaces saved Neon IDs with Helium. A normal game uses 10–16 requests, excluding previews, host-requested revisions, manual changes and retries. Each first-round regeneration adds 3–5 calls. Clues target 15 words. Review flags clues over 20 words or 119 characters including spaces, with one batch of fixes per round and one recheck. Unresolved length warnings leave the full clue available for manual editing.

Within the dialog, resume an interrupted draft or skip a failed review with a warning. The library editor can change titles, categories, clues and responses or request individual replacements. Exported JSON includes the solutions. Import expects a GameConfig with two six-category boards, five complete pairs per category in ascending value order, and a complete Final.

## Verification

From the repository root, run the fast checks first. The layout check requires Chrome.

```sh
pnpm --dir desktop test
pnpm --dir desktop build
pnpm --dir desktop exec node --import tsx host-check.mjs
```

After packaging, run these checks sequentially in a graphical macOS session. They launch the built app with disposable data.

```sh
pnpm --dir desktop smoke
pnpm --dir desktop exec node generation-smoke.mjs
pnpm --dir desktop exec node cast-smoke.mjs
```

- Gameplay covers two simulated phones, a separate TV window, early taps, delayed turns, scoring, Final and session recovery.
- Generation uses mocked Gemini responses to exercise setup, streaming, checkpoints, repairs, Final choices and saving without spending tokens.
- Casting opens Chrome and checks the public page, sound, reconnects and redaction. It does not exercise a physical Cast receiver.

Run `pnpm build` separately for changes affecting the hosted app. See the [root README](../README.md) for its environment setup.

Physical checks still matter. Try 4–5 people, then 8 if available. Compare phones in Timing diagnostics, test screen sleep, TV removal and Wi-Fi reconnection. Observe close finishes and ask if the order felt right. Estimated input times cannot prove physical touch order. The browser clock and client input reports assume trusted players. HTTP and WebSockets are local and unencrypted. Use a private network, never expose the port to the internet.

## Local logs

Use **Settings → Open Logs** or **Open Logs** during generation. Logging is on by default. To opt out, uncheck **Save generation and game logs on this Mac** and save settings. Remove old files in Finder when no longer needed. Files stay on this Mac until deleted and are unencrypted. They can contain private source material, complete prompts and solutions, player names, wagers and responses. Do not share them without review.

Each generation attempt has its own JSON Lines file. Follow the previous run ID across previews and retries. Inspect stage checkpoints, model IDs, request bodies, returned text, token counts when available, timings, failures and final review notes. A saved game ID links a compiled game to the play event. Game logs append across resume. They include the initial board, clock measurements at readiness and buzz time, tap decisions, host commands, snapshots, turns and scores. Each tap uses milliseconds. Subtract open from time for the estimated press offset or from received for the network arrival offset.

From the repository root run the following with a specific file path from Finder.

```sh
pnpm --dir desktop replay "$HOME/Library/Application Support/Jeopairdy/Logs/generation-<id>.jsonl"
pnpm --dir desktop replay "$HOME/Library/Application Support/Jeopairdy/Logs/game-<id>.jsonl"
```

Current generation and preview logs, including first-round checkpoints, can exercise the current generation code with recorded model text, offline and without a key. This checks the request sequence and compares output with the original. Changes to prompts or redacted input can make comparison fail. Older completed game logs check the saved Ready checkpoint and notes. Other runs produce a timeline. Game playback is a textual timeline of recorded decisions, not an interactive simulation. Logging is asynchronous, so a crash can lose the last pending writes.
