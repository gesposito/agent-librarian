import { mkdirSync, mkdtempSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

/** A fixed "today" so ages in the fixture never drift. */
export const NOW = new Date("2026-12-04T12:00:00Z");
export const PROJECT = "-fixture-repo";
const daysAgo = (n: number) => new Date(+NOW - n * 86_400_000);

export type Fixture = { home: string; claudeHome: string; dataDir: string; repo: string; memory: string; configPath: string };

function write(path: string, text: string, ageDays?: number) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
  if (ageDays !== undefined) utimesSync(path, daysAgo(ageDays), daysAgo(ageDays));
}

const note = (name: string, type: string, description: string, body: string, extra = "") =>
  `---\nname: ${name}\ndescription: ${description}\nmetadata: \n  node_type: memory\n  type: ${type}\n${extra}---\n\n${body}\n`;

/**
 * A made-up Claude home with one project. Every note exists to trip (or pass) one check; none of the
 * text comes from a real memory.
 */
export function makeFixture(): Fixture {
  const home = mkdtempSync(join(tmpdir(), "librarian-test-"));
  const claudeHome = join(home, ".claude");
  const dataDir = join(home, "data");
  const repo = join(home, "repo");
  const memory = join(claudeHome, "projects", PROJECT, "memory");
  const configPath = join(home, "config.json");

  write(join(repo, "src/here.ts"), "export const here = 1;\n");
  write(join(repo, "README.md"), "# fixture\n");
  write(configPath, JSON.stringify({ projects: { [PROJECT]: { repo } }, intents: [{ intent: "build-test", kind: "cli", match: "^acme(?:\\s|$)" }] }));

  write(
    join(memory, "MEMORY.md"),
    [
      "- Build: [cache key](reference_cache_key.md), [flaky test](reference_flaky_test.md), [old launch](project_launch.md)",
      "- Queue: see [index_queue.md](index_queue.md)",
      "- Style: [no force push](feedback_no_force_push.md)",
    ].join("\n") + "\n",
    1,
  );
  write(join(memory, "index_queue.md"), "# Queue notes\n\n- [retry limit](reference_retry_limit.md)\n- [retry limit, later](reference_retry_limit_v2.md)\n", 1);

  write(
    join(memory, "reference_cache_key.md"),
    note("cache-key", "reference", "How the build cache key is derived", "Verified 2026-11-20. The cache key hashes `src/here.ts` and the lockfile. See #1200 and ACME-42.", "  originSessionId: sess-a\n  modified: 2026-11-20T10:00:00.000Z\n"),
    14,
  );
  write(
    join(memory, "reference_flaky_test.md"),
    note("flaky-test", "reference", "The widget test fails when run alone", "The widget suite in `src/gone.ts` and `src/also-gone.ts` fails when run alone. Checked 2026-06-01."),
    186,
  );
  write(
    join(memory, "project_launch.md"),
    note("launch", "project", "Launch checklist for the widget release", "The rollout is in progress and #1300 is still open. Next step: flip the gate. Worktree at `.claude/worktrees/launch`.\n\nACME-77."),
    90,
  );
  write(join(memory, "feedback_no_force_push.md"), note("no-force-push", "feedback", "Never force push a shared branch", "Never force push a shared branch.\n\n**Why:** it dropped a colleague's commits on 2026-10-02.\n**How to apply:** use a new commit."), 60);
  write(join(memory, "reference_retry_limit.md"), note("retry-limit", "reference", "Queue retry limit", "The queue retries a job 3 times, set in ACME-90 by #1410 and #1411. Measured 2026-09-01."), 94);
  write(join(memory, "reference_retry_limit_v2.md"), note("retry-limit-later", "reference", "Queue retry limit after the incident", "The queue retries a job 5 times since #1410 and #1411 were reworked under ACME-90. The earlier note saying 3 is superseded. Measured 2026-11-25."), 9);
  write(join(memory, "project_orphan.md"), note("orphan", "project", "A note nothing links to", "Nothing links here. Decided on 2026-08-01 to skip the migration."), 120);
  const twin = "The importer reads the manifest, validates every row against the schema, writes rejected rows to the quarantine table, and retries the batch once before paging the owner about the importer failure.";
  write(join(memory, "reference_importer_a.md"), note("importer-a", "reference", "How the importer handles bad rows", twin + " Seen 2026-11-01."), 30);
  write(join(memory, "reference_importer_b.md"), note("importer-b", "reference", "Importer behaviour on bad rows", twin + " Seen 2026-11-02."), 29);
  write(join(memory, "reference_bare.md"), "No frontmatter here, and no claim that can be traced.\n", 20);
  // Linked from the index so the fixture has no stray orphans beyond the intended one.
  write(join(memory, "index_misc.md"), "# Misc\n\n- [importer a](reference_importer_a.md)\n- [importer b](reference_importer_b.md)\n- [bare](reference_bare.md)\n", 1);
  writeFileSync(join(memory, "MEMORY.md"), [
    "- Build: [cache key](reference_cache_key.md), [flaky test](reference_flaky_test.md), [old launch](project_launch.md)",
    "- Queue: see [index_queue.md](index_queue.md)",
    "- Style: [no force push](feedback_no_force_push.md)",
    "- Misc: see [index_misc.md](index_misc.md)",
  ].join("\n") + "\n");

  // One transcript: a prompt, a shell call that fails, a skill load, an MCP call, and a write to memory.
  const t = (h: number, m: number) => new Date(Date.UTC(2026, 10, 20, h, m)).toISOString();
  const lines = [
    { type: "ai-title", aiTitle: "Trace the cache key", sessionId: "sess-a" },
    { type: "user", timestamp: t(9, 0), cwd: repo, sessionId: "sess-a", message: { role: "user", content: "from now on always check the cache key before blaming the test" } },
    { type: "assistant", timestamp: t(9, 1), sessionId: "sess-a", message: { role: "assistant", content: [{ type: "tool_use", id: "t1", name: "Bash", input: { command: "cd repo && acme test --watch | head -5; TOKEN=secret gh pr view 1200" } }] } },
    { type: "user", timestamp: t(9, 2), sessionId: "sess-a", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "t1", is_error: true, content: "boom" }] } },
    { type: "assistant", timestamp: t(9, 3), sessionId: "sess-a", message: { role: "assistant", content: [{ type: "tool_use", id: "t2", name: "Skill", input: { skill: "unit-testing" } }, { type: "tool_use", id: "t3", name: "mcp__tracker__get_issue", input: { id: "ACME-42" } }] } },
    { type: "assistant", timestamp: t(9, 30), sessionId: "sess-a", message: { role: "assistant", content: [{ type: "tool_use", id: "t4", name: "Write", input: { file_path: join(memory, "reference_cache_key.md"), content: "x" } }] } },
    { type: "user", timestamp: t(11, 0), cwd: repo, sessionId: "sess-a", message: { role: "user", content: "no, never retry the importer more than once" } },
    { type: "api-request-blob", sessionId: "sess-a", message: { role: "assistant", content: [{ type: "tool_use", id: "dup", name: "Bash", input: { command: "ignored copy" } }] } },
  ];
  write(join(claudeHome, "projects", PROJECT, "sess-a.jsonl"), lines.map((l) => JSON.stringify(l)).join("\n") + "\n");
  write(
    join(claudeHome, "history.jsonl"),
    [
      { display: "from now on always check the cache key before blaming the test", timestamp: +new Date(t(9, 0)), project: repo, sessionId: "sess-a" },
      { display: "no, never retry the importer more than once", timestamp: +new Date(t(11, 0)), project: repo, sessionId: "sess-a" },
    ]
      .map((l) => JSON.stringify(l))
      .join("\n") + "\n",
  );
  write(join(repo, ".claude/skills/unit-testing/SKILL.md"), "---\nname: unit-testing\ndescription: How to write and run unit tests here\n---\n\nRun acme test.\n");
  write(join(repo, ".cursor/skills/unit-testing/SKILL.md"), "---\nname: unit-testing\ndescription: How to write and run unit tests here\n---\n\nRun acme test, an older wording.\n");
  write(join(repo, ".claude/skills/never-used/SKILL.md"), "---\nname: never-used\ndescription: Deploy the widget to the cloud\n---\n");
  return { home, claudeHome, dataDir, repo, memory, configPath };
}
