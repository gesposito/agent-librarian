#!/usr/bin/env bun
/**
 * Run by the harness before it writes a file (a PreToolUse hook on Write and Edit). When the file is a
 * memory note, the draft check runs on the new text and its advice is handed back as added context.
 *
 * It never blocks: the exit code is always 0, and on any error it prints nothing. `bin/install.ts` prints
 * the settings entry that registers it; `openspec/specs/contradiction-checks` says what it must do.
 */
const started = performance.now();
try {
  // Loaded inside the try: a broken install must not turn into a failed write either.
  const { loadConfig } = await import("../src/config.ts");
  const { hookOutput, logFiring, memoryWriteAdvice } = await import("../src/hook.ts");
  const cfg = loadConfig();
  const result = memoryWriteAdvice(cfg, JSON.parse(await Bun.stdin.text()));
  logFiring(cfg, result, performance.now() - started);
  const out = hookOutput(result);
  if (out) process.stdout.write(out + "\n");
} catch {
  // Advice that cannot be given is not given.
}
process.exit(0);
