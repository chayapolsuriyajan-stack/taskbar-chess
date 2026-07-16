---
name: electron-dist-check
description: Packaging smoke-test for Taskbar Chess — run electron-builder, verify the installer builds and the packaged app's critical assets (Stockfish WASM, sprites) are included.
disable-model-invocation: true
---

# Electron Dist Check

Verify `npm run dist` (electron-builder) still produces a working package.
The config in package.json has NOT been re-verified since the Lichess and
premove features were added (per HANDOFF.md).

## Steps

1. **Pre-flight**: confirm working tree is clean or changes are committed
   (`git status`) — the build should reflect committed state.
2. **Build**: run `npm run dist`. Expect output in `dist/`. This takes a
   few minutes; run it in the background.
3. **Verify the file list**: package.json `build.files` includes
   `node_modules/**/*` with `!`-exclusions for the *unused* Stockfish
   binaries. Confirm the packaged app still contains the one variant the
   engine actually loads (check `electron/stockfish-engine.js` for which
   file it requires — currently the lite-single WASM) — a wrong exclusion
   silently breaks bot mode only at runtime.
4. **Verify assets**: `src/assets/sprites/icon.ico` must exist (referenced
   by `build.win.icon`) — build fails cryptically without it.
5. **Smoke-run the packaged exe** (`dist/win-unpacked/Taskbar Chess.exe`):
   - tray icon appears
   - board window opens from the tray click
   - a bot game starts and Stockfish replies (proves the WASM shipped)
   - Lichess login button appears (don't complete OAuth — just confirm
     the panel renders)
6. **Report**: list any missing files, build warnings, or runtime errors
   with exact output. If it fails at the Stockfish step, compare the
   engine's required path against the `build.files` exclusion list first.
