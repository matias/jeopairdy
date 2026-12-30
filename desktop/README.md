# Jeopairdy Desktop

This workspace hosts a complete game from a Mac. No Firebase account or Gemini key is needed to play the included **Around the table** game.

## Run on macOS

Use Node 24 or later and the pnpm version in the root package manifest. From the repository root run

```sh
pnpm install
pnpm --dir desktop start
```

To package a local build, run `pnpm --dir desktop package` and open `desktop/release/Jeopairdy.app`. The build uses the installed Electron runtime for the current Mac architecture. It is ad hoc signed for local use. It is not notarized for redistribution.

## Hosting a game

1. Connect the Mac and phones to the same trusted Wi-Fi. Allow local network access and incoming connections when macOS asks. Guest networks with device isolation will block the phones.
2. In Library choose **Load Game**, then **Open TV display**. On one screen, this opens a separate resizable **Jeopairdy — TV Display** window. Choose **Show TV window** to bring it back. Share only that window if your casting software supports it. Mirroring the whole screen exposes private answers. With an extended display, the TV window opens full screen there. If you connect a second monitor later, choose **Move display**. If the QR code uses a VPN address, choose the Wi-Fi address from the lobby menu.
3. Players scan, enter unique names, and keep their browser foregrounded. Start with up to ten players. Select a clue and read it aloud. Choose **Unlock buzzers**. If a phone is missing, retry or explicitly proceed.
4. The TV shows scores on the board. During a regular clue, the host keeps the countdown and queue private. The red button means go. A press before opening locks that phone out for 250 ms from its latest early press. Release and tap again after it expires. A held touch cannot win. The first turn is fixed after a brief network allowance. Everyone else can buzz once until the shared clock runs out, including while somebody answers.
5. Judge each spoken response. Incorrect subtracts the clue value and calls the next player, or waits if time remains. Correct ends the clue. Returning to the board is a separate action. Use the signed score adjustment field to correct a score.
6. Advance through both boards. Positive scores qualify for Final. Check wagers before showing the clue, then start the 60-second timer. Review responses and wagers in ascending score order.
7. **Save & exit** leaves a resumable session. Reopen the app and choose **Resume session**. If a phone does not reconnect, use **Reconnect** under its score and let only that player scan the private QR code. Starting a fresh game replaces the one saved session.

The original sound cues play from this checkout’s `public/jeopardy` folder. If you move the checkout, rebuild the app to refresh its audio paths.

## Create your own game

In Settings save a personal Gemini API key and test both model IDs. Generation and review use the Gemini API and can incur charges. The models are editable because access varies. Optional Google Search grounding can incur extra costs. Supplied source text is sent to Google. Never put secrets in source material.

After **Import JSON**, the game appears first in **Saved Games**. **Reuse topics** copies its topics and difficulty into a fresh, editable draft. It does not send anything to Gemini until you request a preview or generation.

In Create, enter topics and audience, preview categories, provide feedback and revise the sample as desired. Generate both boards and Final. Review notes are collapsed to avoid spoilers. Resume an interrupted draft or skip a failed review with a warning. The library editor can change titles, categories, clues and responses or request individual replacements. Exported JSON includes the solutions. Import expects a GameConfig with two six-category boards, five complete pairs per category in ascending value order, and a complete Final.

## Verification

```sh
pnpm --dir desktop test
pnpm --dir desktop package
pnpm --dir desktop smoke
pnpm build
```

The smoke test opens the packaged app with disposable data, a simulated external screen and two Electron browser windows. It exercises early taps, the countdown, late turns, scoring, Final and session recovery. Allow over a minute for the real Final timer. The hosted production build runs separately.

Physical checks still matter. Try 4–5 people, then 8 if available. Compare phones in Timing diagnostics, test screen sleep, TV removal and Wi-Fi reconnection. Observe close finishes and ask if the order felt right. Estimated input times cannot prove physical touch order. The browser clock and client input reports assume trusted players. HTTP and WebSockets are local and unencrypted. Use a private network, never expose the port to the internet.
