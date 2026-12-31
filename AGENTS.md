- Read GAME_ARCHITECTURE.md to understand how the app works. Keep it updated as you make changes.

## Desktop work

- Read [desktop/README.md](desktop/README.md) for setup, build, verification and release steps. Run desktop commands from the repository root with `pnpm --dir desktop`. The root build targets the hosted app.
- Keep the Mac authoritative for game state, timing and scoring. Check the separate host, TV and phone projections when changing state. Keep unrevealed answers, credentials and reconnect secrets off public displays.
- Use disposable profiles for testing. Keep logs, local databases, credentials, generated bundles and release artifacts out of Git. Only commit game exports explicitly intended as samples.
- When changing the starter game, test a new library and check the sample-dependent smoke tests. Existing libraries intentionally keep their own games.
