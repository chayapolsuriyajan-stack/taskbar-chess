---
name: project-conventions
description: Taskbar Chess hard-won conventions and gotchas — Electron main-process networking, safeStorage timing, Lichess API constraints, premove system rules. Apply whenever editing electron/ or src/ files in this project.
user-invocable: false
---

# Taskbar Chess Project Conventions

Hard-won gotchas that have each caused real bugs. Apply these whenever
editing this codebase. (Longer discussion: HANDOFF.md at repo root.)

## Electron main process (electron/)

1. **No global `fetch`** in the main process. Always use `net.fetch` from
   `require('electron').net` in `lichess.js` and any new networking code.
   Bare `fetch` throws `TypeError: fetch is not a function`.
2. **`safeStorage` is unusable before `app.whenReady()`.** Never
   read/decrypt stored tokens in a module-load-time constructor. Defer to
   a lazy `_ensureToken()`-style call. Getting this wrong silently drops
   the saved login on every relaunch.
3. **ndjson streams**: consume via `response.body.getReader()` + manual
   buffer/`\n` splitting (see `_consumeNdjson()` in lichess.js).
   `for await (chunk of body)` is unreliable with `net.fetch` bodies.
4. All networking (Stockfish, Lichess OAuth/HTTP) lives in the **main
   process** — never move it to the renderer. The renderer only touches
   `window.chessAPI` (preload contextBridge); it must never see the token.

## Lichess API

5. **Board API seeks only accept Rapid/Classical**: roughly
   `time*60 + 40*increment >= 480s`. Don't add time-control presets
   faster than that — they get `400 Invalid time control`.

## Window behavior (electron/main.js)

6. Dragging the window clears `snapAnchor`; programmatic moves set
   `suppressMovedClear` so they don't. Preserve this when touching window
   position code.
7. The window auto-hides on blur, deliberately suppressed via
   `setAutoHide(false)` during OAuth round-trips and live Lichess games.
   Any new long-lived interaction that sends the user to another window
   needs the same suppression.

## Renderer / premove system (src/)

8. `src/*.js` are **ES modules**; `electron/*.js` are **CommonJS**
   (package.json has no `type` field). Don't mix syntaxes.
9. Premove queue rules (chess.com semantics): illegal first premove
   discards the **entire** queue; right-click clears the queue; premove
   state must never render (red tint) outside the opponent's turn —
   `render()` guards this, keep it that way.
10. `chess-engine.js#premoveBoard()` is display-only (legality ignored) —
    never use it for move validation.

## Testing

- No test suite. UI verification is done via a throwaway
  `src/_preview.html` harness that stubs `window.chessAPI` and is served
  over `http://localhost` (never `file://`), then deleted. See
  HANDOFF.md "Local testing approach".
