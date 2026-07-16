// PreToolUse guard: edits to electron/lichess.js (OAuth + encrypted token
// storage) always require explicit user confirmation.
let raw = '';
process.stdin.on('data', (c) => (raw += c));
process.stdin.on('end', () => {
  try {
    const input = JSON.parse(raw);
    const file = (input.tool_input && input.tool_input.file_path) || '';
    const norm = file.replace(/\\/g, '/');
    if (/electron\/lichess\.js$/.test(norm)) {
      process.stdout.write(
        JSON.stringify({
          hookSpecificOutput: {
            hookEventName: 'PreToolUse',
            permissionDecision: 'ask',
            permissionDecisionReason:
              'electron/lichess.js handles OAuth tokens and safeStorage — please review this edit.'
          }
        })
      );
    }
  } catch (e) {
    /* malformed input — stay silent, do not block */
  }
  process.exit(0);
});
