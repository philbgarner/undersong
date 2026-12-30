# undersong

Adaptive music for web games: `src/` is the library, `studio/` a React + atomic-tui test bench with its own `package.json`.
`README.md` has the idea and the API, `docs/PLAN.md` what comes next.

Phil decides in chat. Don't commit unless he asks.

- **Never commit audio.** The repository is public and the music isn't ours. It is git-ignored; tests and the demo generate their own.
- **The library has no dependencies**, and never imports from `studio/`. No game code either: a game turns its own events into `send()`.
- `src/model/`, `src/effects/` and `src/synth/` are plain data and pure functions. Only `src/engine/engine.ts` touches Web Audio.
- Anything in `src/` that an editor needs (editing, validating) goes in the library, so that every UI uses the same.
- Relative imports end in `.ts`; the build rewrites them.
- Times are in seconds of the audio context. Never use timers for musical timing.

Checks: `npm test`, `npm run typecheck`, `npm run lint`, `npm run build:studio`, and `npm run check:audio` after any change to
`src/engine/`.
