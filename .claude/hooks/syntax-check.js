// PostToolUse syntax check for edited .js files.
// src/*.js are ES modules while electron/*.js are CommonJS (package.json has
// no "type" field), so a file passes if EITHER parse succeeds.
const { spawnSync } = require('child_process');
const fs = require('fs');

let raw = '';
process.stdin.on('data', (c) => (raw += c));
process.stdin.on('end', () => {
  let file = '';
  try {
    const input = JSON.parse(raw);
    file =
      (input.tool_response && input.tool_response.filePath) ||
      (input.tool_input && input.tool_input.file_path) ||
      '';
  } catch (e) {
    process.exit(0);
  }
  if (!/\.(js|mjs|cjs)$/.test(file) || !fs.existsSync(file)) process.exit(0);

  const cjs = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
  if (cjs.status === 0) process.exit(0);

  const src = fs.readFileSync(file, 'utf8');
  const esm = spawnSync(process.execPath, ['--input-type=module', '--check'], {
    input: src,
    encoding: 'utf8'
  });
  if (esm.status === 0) process.exit(0);

  // Both parses failed — feed the error back to Claude (exit 2 blocks).
  process.stderr.write(
    `Syntax error in ${file}:\n${(esm.stderr || cjs.stderr || '').slice(0, 2000)}`
  );
  process.exit(2);
});
