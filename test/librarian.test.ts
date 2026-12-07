import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, unlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { makeFixture, NOW, PROJECT, type Fixture } from "./fixture.ts";

// The fixture's folders must be in the environment before any module reads it.
const fx: Fixture = makeFixture();
process.env.AGENT_LIBRARIAN_HOME = fx.home;
process.env.AGENT_LIBRARIAN_CLAUDE_HOME = fx.claudeHome;
process.env.AGENT_LIBRARIAN_DATA = fx.dataDir;
process.env.AGENT_LIBRARIAN_CONFIG = fx.configPath;

const api = await import("../src/api.ts");
const { parseFrontmatter } = await import("../src/frontmatter.ts");
const { extractRefs, extractLinks } = await import("../src/memory.ts");
const { cliHeads, DIGEST_VERSION, digestTranscript, shellMemoryWrites, toolKeys } = await import("../src/transcripts.ts");
const { removeIndexEntries, readFlags, readLedger, withDescription, archivedNotes, effectiveWeights } = await import("../src/librarian.ts");
const { buildRepoIndex, checkCodeRefs, classifyPaths, extractCodeRefs, listedOptions, ON_TRIAL, quotedOptions, similarPairs } = await import("../src/checks.ts");
const { intentOf } = await import("../src/catalog.ts");
const { resolveProjectPath } = await import("../src/config.ts");
const { inventory } = await import("../src/sources.ts");
const { openStore } = await import("../src/store.ts");
const { precisionTable, writeReports } = await import("../src/report.ts");
const { stableRuntime } = await import("../src/util.ts");

const cfg = api.loadConfig();
const findings = (check: string) => api.findingsFor(cfg, { project: PROJECT, check });
const files = (check: string) => findings(check).map((f) => f.file).sort();

/** Write a note as if it had last been edited the day before the fixture's "now". */
const writeAged = (path: string, text: string) => {
  writeFileSync(path, text);
  const t = new Date(+NOW - 86_400_000);
  utimesSync(path, t, t);
};

beforeAll(async () => {
  await api.scan(cfg, { now: NOW });
});
afterAll(() => rmSync(fx.home, { recursive: true, force: true }));

describe("frontmatter", () => {
  test("reads nested metadata even when the key has trailing space or a carriage return", () => {
    const fm = parseFrontmatter("---\nname: a\nmetadata: \r\n  type: project\r\n  originSessionId: s1\n---\nbody\n");
    expect(fm.has).toBe(true);
    expect(fm.data.metadata).toEqual({ type: "project", originSessionId: "s1" });
    expect(fm.body).toBe("body\n");
  });
  test("reads quoted values and folded blocks", () => {
    const fm = parseFrontmatter('---\nname: "a: b"\ndescription: >\n  line one\n  line two\ntype: reference\n---\nx');
    expect(fm.data).toMatchObject({ name: "a: b", description: "line one line two", type: "reference" });
  });
  test("a file with no frontmatter is all body", () => {
    expect(parseFrontmatter("just text")).toMatchObject({ has: false, body: "just text", bodyOffset: 0 });
  });
});

describe("references and links", () => {
  test("extracts pull requests, tickets, commits, paths and dates, and skips look-alikes", () => {
    const r = extractRefs("Fixed in #1234 (see /pull/99) for ACME-7, build `223f5b06c`, file `src/a/b.ts:12`, on 2026-10-13. Not tickets: UTF-8, SHA-256. Not a PR: #12.");
    expect(r.prs).toEqual([1234, 99]);
    expect(r.tickets).toEqual(["ACME-7"]);
    expect(r.shas).toEqual(["223f5b06c"]);
    expect(r.paths).toEqual(["src/a/b.ts"]);
    expect(r.dates).toEqual(["2026-10-13"]);
  });
  test("extracts markdown and wiki links", () => {
    expect(extractLinks("[x](a.md), [y](b.md#h), [[some-note]], [web](https://e.com/x.md)")).toEqual({ mdLinks: ["a.md", "b.md"], wikiLinks: ["some-note"] });
  });
});

describe("transcript reduction", () => {
  test("keeps command names and one subcommand, never arguments", () => {
    const heads = cliHeads("cd repo && acme test --watch | head -5; TOKEN=secret gh pr view 1200");
    expect(heads.sort()).toEqual(["acme", "acme test", "gh", "gh pr", "head"]);
    expect(heads.join(" ")).not.toContain("secret");
  });
  test("ignores heredoc bodies and quoted text", () => {
    expect(cliHeads("python3 - <<'EOF'\nimport os; rm = 1\nEOF\necho \"git push; rm -rf x\"")).toEqual(["python3"]);
  });
  test("maps tool calls to catalog keys", () => {
    expect(toolKeys("mcp__tracker__get_issue", {})).toEqual(["mcp:tracker", "mcp:tracker/get_issue"]);
    expect(toolKeys("Skill", { skill: "unit-testing" })).toEqual(["tool:Skill", "skill:unit-testing"]);
    expect(toolKeys("Agent", { subagent_type: "Explore" })).toEqual(["tool:Agent", "agent:Explore"]);
  });
  test("a shell command counts as a memory write only when it names a note as the target of a write", () => {
    const M = "/home/u/.claude/projects/-repo/memory";
    const written = (command: string) => shellMemoryWrites(command).map((w) => `${w.memProject}/${w.file}`);
    // A heredoc, an append, a copy, an edit in place, a write call in an inline script.
    expect(written(`cat > ${M}/reference_a.md <<'EOF'\nbody\nEOF`)).toEqual(["-repo/reference_a.md"]);
    expect(written(`echo "- [a](reference_a.md)" >> ~/.claude/projects/-repo/memory/MEMORY.md`)).toEqual(["-repo/MEMORY.md"]);
    expect(written(`cp /tmp/draft.md "${M}/reference_c.md"`)).toEqual(["-repo/reference_c.md"]);
    expect(written(`sed -i '' 's/old/new/' ${M}/reference_d.md`)).toEqual(["-repo/reference_d.md"]);
    expect(written(`bun -e 'require("fs").writeFileSync("${M}/reference_f.md", "x")'`)).toEqual(["-repo/reference_f.md"]);
    // A bare file name after `cd` into the folder, and a shell variable set to it.
    expect(written(`cd ${M} && python3 - <<'EOF'\nopen("reference_b.md","w").write(new)\nEOF`)).toEqual(["-repo/reference_b.md"]);
    expect(written(`M=${M}; cat > "$M/reference_h.md" <<'EOF'\nbody\nEOF\nmv "$M/x.tmp" "\${M}/MEMORY.md"`)).toEqual(["-repo/reference_h.md", "-repo/MEMORY.md"]);
    // Reading a note, copying it away, writing somewhere else: none of these is a write to memory.
    for (const read of [
      `cat ${M}/reference_a.md`,
      `grep -n retry ${M}/*.md | head -5 > /tmp/out.txt`,
      `cd ${M} && grep -n -i paste MEMORY.md 2>/dev/null; wc -c reference_a.md`,
      `cp ${M}/reference_a.md /tmp/backup.md`,
      `sed -n 1,10p ${M}/reference_a.md`,
      `cd ${M} && ls -la > /tmp/listing.md`,
      `python3 -c 'print(open("${M}/reference_a.md").read())'`,
      `M=${M}; cat "$M/reference_h.md" > /tmp/copy.md; N=/tmp; echo x > "$N/reference_i.md"`,
    ]) expect(written(read)).toEqual([]);
    // A note named only inside the script's own variable is not seen: the guess errs toward silence.
    expect(written(`cd ${M} && python3 - <<'EOF'\np="reference_g.md"; open(p,"w").write(s)\nEOF`)).toEqual([]);
  });
  test("a note written through the shell is in the digest, with the shell as the operation", async () => {
    const dir = mkdtempSync(join(tmpdir(), "librarian-shell-"));
    try {
      const call = (id: string, command: string, min: number) => ({ type: "assistant", timestamp: `2026-12-03T10:0${min}:00.000Z`, sessionId: "s", message: { role: "assistant", content: [{ type: "tool_use", id, name: "Bash", input: { command } }] } });
      const lines = [
        { type: "user", timestamp: "2026-12-03T10:00:00.000Z", sessionId: "s", message: { role: "user", content: "save that" } },
        call("t1", "cat /home/u/.claude/projects/-repo/memory/reference_a.md", 1),
        call("t2", "cat > /home/u/.claude/projects/-repo/memory/reference_a.md <<'EOF'\nbody\nEOF", 2),
      ];
      writeFileSync(join(dir, "s.jsonl"), lines.map((l) => JSON.stringify(l)).join("\n") + "\n");
      const d = await digestTranscript(join(dir, "s.jsonl"), "s");
      expect(d.v).toBe(DIGEST_VERSION);
      expect(d.memoryWrites).toEqual([{ memProject: "-repo", file: "reference_a.md", ts: "2026-12-03T10:02:00.000Z", op: "Bash" }]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("project path resolution", () => {
  test("rebuilds a path from Claude's lossy folder name", () => {
    const key = fx.repo.replace(/[/.]/g, "-");
    expect(resolveProjectPath(key)).toBe(fx.repo);
  });
});

describe("audit checks on the fixture", () => {
  test("types and provenance are read from every note", () => {
    const s = api.status(cfg, NOW).projects.find((p) => p.project === PROJECT)!;
    expect(s.notes).toBe(10);
    // The note without frontmatter still gets a type, from its filename.
    expect(s.byType).toEqual({ reference: 7, project: 2, feedback: 1 });
    expect(files("structure.no-frontmatter")).toEqual(["reference_bare.md"]);
    // The bare note has no origin, no evidence and no date: nothing to trace.
    expect(s.grades.D).toBe(1);
  });
  test("provenance joins frontmatter, transcript and prompt history", () => {
    const n = api.noteInfo(cfg, "reference_cache_key.md", { project: PROJECT, now: NOW })!;
    expect(n.provenance.grade).toBe("A");
    expect(n.provenance.origin).toMatchObject({ session: "sess-a", confidence: "recorded" });
    expect(n.provenance.sessionTitle).toBe("Trace the cache key");
    expect(n.provenance.trigger?.text).toContain("always check the cache key");
    expect(n.provenance.writes).toHaveLength(1);
    expect(n.provenance.lastDated).toBe("2026-11-20");
  });
  test("a path that left the repo is stale; a path that exists is not", () => {
    expect(files("stale.missing-path")).toEqual(["reference_flaky_test.md"]);
    expect(findings("stale.missing-path")[0]!.severity).toBe("high");
  });
  test("in a git repo only a path history knew counts as code that left; a path the note calls deleted is skipped", () => {
    const root = mkdtempSync(join(tmpdir(), "librarian-git-"));
    const git = (...args: string[]) => Bun.spawnSync(["git", "-C", root, "-c", "user.name=t", "-c", "user.email=t@example.invalid", "-c", "commit.gpgsign=false", ...args], { stdout: "ignore", stderr: "ignore" });
    try {
      git("init", "-q");
      mkdirSync(join(root, "src"), { recursive: true });
      writeFileSync(join(root, "src/kept.ts"), "1\n");
      writeFileSync(join(root, "src/gone.ts"), "1\n");
      writeFileSync(join(root, "src/removed.ts"), "1\n");
      git("add", "-A");
      git("commit", "-qm", "add");
      git("rm", "-q", "src/gone.ts", "src/removed.ts");
      git("commit", "-qm", "remove");
      const repo = buildRepoIndex(root);
      const body = "The handler is in `src/gone.ts`.\nA scratch file `src/never.ts` sat next to it.\n`src/removed.ts` was deleted in the cleanup.\n";
      const r = classifyPaths(["src/kept.ts", "src/gone.ts", "src/never.ts", "src/removed.ts"], repo, body);
      expect(r.missingCode).toEqual(["src/gone.ts"]);
      expect(r.missingLocal).toEqual(["src/never.ts"]);
      expect(r.checked).toBe(4);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
  test("a path in a neighbouring repo the note names, a path the note says moved, and the new place of a moved file", async () => {
    const base = mkdtempSync(join(tmpdir(), "librarian-move-"));
    const root = join(base, "app");
    const git = (...args: string[]) => Bun.spawnSync(["git", "-C", root, "-c", "user.name=t", "-c", "user.email=t@example.invalid", "-c", "commit.gpgsign=false", ...args], { stdout: "ignore", stderr: "ignore" });
    try {
      for (const f of ["src/lib/overlap.ts", "src/lib/old.ts", "src/scripts/report.ts", "src/index.ts"]) {
        mkdirSync(join(root, f, ".."), { recursive: true });
        writeFileSync(join(root, f), "1\n");
      }
      git("init", "-q");
      git("add", "-A");
      git("commit", "-qm", "add");
      mkdirSync(join(root, "src/core"));
      git("mv", "src/lib/overlap.ts", "src/core/overlap.ts");
      git("rm", "-q", "src/lib/old.ts", "src/scripts/report.ts");
      git("commit", "-qm", "move");
      // The scripts went to a neighbouring folder, which the note names.
      mkdirSync(join(base, "tools/src/scripts"), { recursive: true });
      writeFileSync(join(base, "tools/src/scripts/report.ts"), "1\n");
      const repo = buildRepoIndex(root);
      const body = "Scripts live in `../tools` now.\nRun `src/scripts/report.ts` weekly.\nThe matcher is `src/lib/overlap.ts`.\nSeeded under `src/lib/old.ts`, moved to `src/core/` later.\n";
      const r = classifyPaths(["../tools", "src/scripts/report.ts", "src/lib/overlap.ts", "src/lib/old.ts"], repo, body);
      expect(r).toMatchObject({ missingCode: ["src/lib/overlap.ts"], missingLocal: [], movedTo: { "src/lib/overlap.ts": "src/core/overlap.ts" } });
      // Named in plain words, without backticks, counts too.
      expect(classifyPaths(["src/scripts/report.ts"], repo, "Since the move in ../tools, not here: run `src/scripts/report.ts` weekly.\n").missingCode).toEqual([]);
      // A note that does not name the other folder is still told the script left.
      expect(classifyPaths(["src/scripts/report.ts"], repo, "Run `src/scripts/report.ts` weekly.\n")).toMatchObject({ missingCode: ["src/scripts/report.ts"], movedTo: {} });

      // One moved path is a line to correct: the finding says where the file is and does not rank high.
      const project = "-fixture-moved";
      const memory = join(fx.claudeHome, "projects", project, "memory");
      mkdirSync(memory, { recursive: true });
      writeAged(join(memory, "reference_matcher.md"), "---\nname: matcher\ndescription: Where the matcher is\nmetadata:\n  type: reference\n---\n\nThe matcher is `src/lib/overlap.ts`. Checked 2026-12-01.\n");
      writeAged(join(memory, "MEMORY.md"), "- [matcher](reference_matcher.md)\n");
      await api.scan({ ...cfg, projects: { ...cfg.projects, [project]: { repo: root } } }, { projects: [project], now: NOW, transcripts: false });
      const [f] = api.findingsFor(cfg, { project, check: "stale.missing-path" });
      expect(f).toMatchObject({ severity: "warn", file: "reference_matcher.md" });
      expect(f!.detail).toContain("src/lib/overlap.ts (a file of that name is at src/core/overlap.ts)");
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });
  test("a removed worktree marks finished work, separately from moved code", () => {
    expect(files("stale.worktree-gone")).toEqual(["project_launch.md"]);
    const r = classifyPaths([".claude/worktrees/launch", "src/here.ts", "/api/v2/users"], { root: fx.repo, topLevel: new Set([".claude", "src"]), ignored: () => new Set(), findWord: () => [] });
    expect(r).toMatchObject({ checked: 2, goneWorktrees: [".claude/worktrees/launch"], missingCode: [], movedTo: {} });
  });
  test("old notes that speak in the present tense are flagged, by type-specific age", () => {
    expect(files("stale.volatile-language")).toEqual(["project_launch.md"]);
    expect(files("stale.age")).toEqual(["project_launch.md", "project_orphan.md", "reference_flaky_test.md"]);
  });
  test("a note nothing links to is an orphan", () => {
    expect(files("structure.orphan")).toEqual(["project_orphan.md"]);
  });
  test("near-identical notes are duplicates", () => {
    expect(files("duplicate.near")).toEqual(["reference_importer_a.md", "reference_importer_b.md"]);
    expect(similarPairs(["alpha beta gamma delta", "alpha beta gamma delta", "unrelated words entirely here"], 0.9)).toHaveLength(1);
  });
  test("two notes on one subject that do not cite each other are nominated for a contradiction read", () => {
    const c = findings("contradiction.candidate");
    expect(c.map((f) => f.file).sort()).toEqual(["reference_retry_limit.md", "reference_retry_limit_v2.md"]);
    expect(c.find((f) => f.file === "reference_retry_limit.md")!.detail).toContain("may supersede");
    expect(files("contradiction.self-correction")).toEqual(["reference_retry_limit_v2.md"]);
  });
  test("the review queue ranks the most suspect first and protects notes touched this week", () => {
    const q = api.queue(cfg, { project: PROJECT, top: 20, now: NOW });
    expect(q[0]!).toMatchObject({ file: "reference_flaky_test.md", action: "verify-against-code" });
    expect(q.find((i) => i.file === "project_launch.md")!.action).toBe("distill-or-archive");
    // Touched nine days ago, so still queued; a note touched this week would be held at "keep".
    expect(q.find((i) => i.file === "index_queue.md")).toBeUndefined();
    expect(q.find((i) => i.file === "reference_importer_a.md")!.action).toBe("merge");
  });
});

describe("recall and the pre-write check", () => {
  test("a hit carries its age, grade and cautions", () => {
    const hits = api.recall(cfg, "widget test fails alone", { project: PROJECT, now: NOW });
    expect(hits[0]!.file).toBe("reference_flaky_test.md");
    expect(hits[0]!.ageDays).toBe(186);
    expect(hits[0]!.cautions.join(" ")).toContain("stale.missing-path");
  });
  test("a draft about a subject already on file is pointed at the existing note", () => {
    const res = api.checkDraft(cfg, "The queue now retries a job 7 times after #1410.", { project: PROJECT, now: NOW });
    expect(res.related.map((r) => r.file)).toContain("reference_retry_limit.md");
    expect(res.verdict).toBe("update-existing");
    expect(res.related.find((r) => r.file === "reference_retry_limit.md")).toMatchObject({ grade: "B", flags: [], ageDays: 94 });
    expect(res.advice).toContain("do not write a second version");
  });
  test("a draft about something new is cleared to be written", () => {
    expect(api.checkDraft(cfg, "Zebra crossings xylophone quartz.", { project: PROJECT, now: NOW })).toMatchObject({ verdict: "clear", related: [], advice: expect.stringContaining("Nothing on file") });
  });
  test("past prompts are searchable, and standing rules with no note after them are surfaced", () => {
    expect(api.recallPrompts(cfg, "importer retry")[0]!.session).toBe("sess-a");
    const unsaved = api.unsavedLessons(cfg, { now: NOW, sinceDays: 60 });
    // The 09:00 rule was followed by a memory write within the hour; the 11:00 one was not.
    expect(unsaved.map((u) => u.text)).toEqual(["no, never retry the importer more than once"]);
  });
});

describe("the write-time hook", () => {
  const kit = join(import.meta.dir, "..");
  const at = (file: string) => join(fx.memory, file);
  const draft = (name: string, description: string, body: string) => `---\nname: ${name}\ndescription: ${description}\nmetadata:\n  type: reference\n---\n\n${body}\n`;
  const write = (file: string, content: string) => ({ hook_event_name: "PreToolUse", tool_name: "Write", tool_input: { file_path: at(file), content } });
  const edit = (file: string, old_string: string, new_string: string) => ({ hook_event_name: "PreToolUse", tool_name: "Edit", tool_input: { file_path: at(file), old_string, new_string } });
  const secondRetryNote = write("reference_queue_retries.md", draft("queue-retry", "Queue retry limit", "The queue now retries a job 7 times after #1410."));

  test("a new note on a new subject is clear, and nothing is said", () => {
    const r = api.memoryWriteAdvice(cfg, write("reference_zebra.md", draft("zebra", "Zebra crossings", "Zebra crossings xylophone quartz.")), NOW);
    expect(r).toMatchObject({ verdict: "clear", project: PROJECT, file: "reference_zebra.md", notes: [] });
    expect(r.context).toBeUndefined();
  });
  test("a second note on a subject already on file names the note to update, with its age and grade", () => {
    const r = api.memoryWriteAdvice(cfg, secondRetryNote, NOW);
    expect(r.verdict).toBe("update-existing");
    expect(r.notes).toContain("reference_retry_limit.md");
    expect(r.context).toContain("- reference_retry_limit.md (94 days old, grade B): Queue retry limit");
    expect(r.context).toContain("The write was not blocked.");
    expect(r.context).toContain("put what is new into the older note and remove the one just written");
  });
  test("a note that shares a reference and little else is one to read first", () => {
    const r = api.memoryWriteAdvice(cfg, write("reference_deploy_timeouts.md", draft("deploy-timeouts", "Deploy script timeouts", "ACME-42 also raised the deploy script timeouts to ninety seconds.")), NOW);
    expect(r).toMatchObject({ verdict: "read-first", notes: ["reference_cache_key.md"] });
    expect(r.context).toContain("reference_cache_key.md (14 days old, grade A)");
    expect(r.context).toContain("Read them.");
  });
  test("a rewrite is checked against the other notes, never against itself", () => {
    const r = api.memoryWriteAdvice(cfg, edit("reference_retry_limit.md", "3 times", "4 times"), NOW);
    expect(r.verdict).toBe("update-existing");
    expect(r.notes).toEqual(["reference_retry_limit_v2.md"]);
    expect(r.context).toContain("is also on file");
    expect(api.checkDraft(cfg, readFileSync(at("reference_retry_limit.md"), "utf8"), { project: PROJECT, now: NOW }).related.map((x) => x.file)).toContain("reference_retry_limit.md");
  });
  test("indexes, files outside a memory folder, flag-only edits and edits that do not apply are skipped", () => {
    expect(api.memoryWriteAdvice(cfg, write("MEMORY.md", "- [x](x.md)\n"), NOW)).toMatchObject({ verdict: "skipped", why: "an index, not a note" });
    expect(api.memoryWriteAdvice(cfg, write("index_queue.md", "- [x](x.md)\n"), NOW).verdict).toBe("skipped");
    const outside = api.memoryWriteAdvice(cfg, { tool_name: "Write", tool_input: { file_path: join(fx.repo, "src/here.ts"), content: "The queue retries a job 7 times after #1410." } }, NOW);
    expect(outside).toMatchObject({ verdict: "skipped", why: "outside the memory folders" });
    expect(outside.project).toBeUndefined();
    expect(api.memoryWriteAdvice(cfg, { tool_name: "Bash", tool_input: { command: "ls" } } as never, NOW).verdict).toBe("skipped");
    const flagged = api.memoryWriteAdvice(cfg, edit("reference_retry_limit.md", "The queue retries", "> [librarian:stale 2026-12-04] the count changed\n\nThe queue retries"), NOW);
    expect(flagged).toMatchObject({ verdict: "skipped", why: "only flag lines changed" });
    expect(api.memoryWriteAdvice(cfg, edit("reference_retry_limit.md", "text that is not there", "x"), NOW).verdict).toBe("skipped");
  });
  test("with no index the write goes ahead and the agent is told to scan", () => {
    const empty = mkdtempSync(join(tmpdir(), "librarian-empty-"));
    try {
      const r = api.memoryWriteAdvice({ ...cfg, dataDir: empty }, secondRetryNote, NOW);
      expect(r.verdict).toBe("no-index");
      expect(r.context).toContain("Run `librarian scan`");
    } finally {
      rmSync(empty, { recursive: true, force: true });
    }
  });
  test("the script answers in the harness's format, always exits 0, and logs the firing without the note's text", () => {
    const run = (stdin: string) => Bun.spawnSync([process.execPath, "run", join(kit, "bin/hook-memory-write.ts")], { stdin: Buffer.from(stdin), stdout: "pipe", stderr: "pipe", env: { ...process.env } });
    const ok = run(JSON.stringify(secondRetryNote));
    expect(ok.exitCode).toBe(0);
    const out = JSON.parse(ok.stdout.toString());
    expect(Object.keys(out)).toEqual(["hookSpecificOutput"]);
    expect(Object.keys(out.hookSpecificOutput)).toEqual(["hookEventName", "additionalContext"]);
    expect(out.hookSpecificOutput.hookEventName).toBe("PreToolUse");
    expect(out.hookSpecificOutput.additionalContext).toContain("reference_retry_limit.md");
    // The note was not written by the hook: it advises, the harness writes.
    expect(existsSync(at("reference_queue_retries.md"))).toBe(false);

    for (const bad of ["not json", "", JSON.stringify({ tool_name: "Write" }), JSON.stringify({ tool_name: "Write", tool_input: { file_path: 7 } })]) {
      const res = run(bad);
      expect(res.exitCode).toBe(0);
      expect(res.stdout.toString()).toBe("");
    }
    const log = api.readHookLog(cfg);
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({ project: PROJECT, file: "reference_queue_retries.md", tool: "Write", verdict: "update-existing" });
    expect(log[0]!.notes).toContain("reference_retry_limit.md");
    expect(typeof log[0]!.ms).toBe("number");
    expect(readFileSync(join(fx.dataDir, "hook.jsonl"), "utf8")).not.toContain("7 times");
  });
  test("the settings entry limits the hook to memory notes and names this machine's paths", () => {
    const h = api.hookConfig(cfg, { bun: "/opt/bun/bin/bun", kit: "/kit" }).PreToolUse[0]!;
    expect(h.matcher).toBe("Write|Edit");
    expect(h.hooks).toEqual([
      { type: "command", if: "Write(~/.claude/projects/*/memory/*.md)", command: "/opt/bun/bin/bun run /kit/bin/hook-memory-write.ts", timeout: 10 },
      { type: "command", if: "Edit(~/.claude/projects/*/memory/*.md)", command: "/opt/bun/bin/bun run /kit/bin/hook-memory-write.ts", timeout: 10 },
    ]);
    expect(api.hookConfig({ ...cfg, claudeHome: "/srv/agent home" }, { bun: "/b", kit: "/k" }).PreToolUse[0]!.hooks[0]!.if).toBe("Write(//srv/agent home/projects/*/memory/*.md)");
  });
});

describe("index editing", () => {
  const index = "- Build: [cache key](reference_cache_key.md), [flaky `test` (old)](reference_flaky_test.md), [launch](project_launch.md)\n- Queue: see [index_queue.md](index_queue.md)\n- Only: [solo](solo.md)\n- [listed](listed.md) — a described entry\n";
  test("removes an entry from the middle of a dense line and keeps the rest", () => {
    const r = removeIndexEntries(index, "reference_flaky_test.md");
    expect(r.removed).toEqual(["[flaky `test` (old)](reference_flaky_test.md)"]);
    expect(r.text).toContain("- Build: [cache key](reference_cache_key.md), [launch](project_launch.md)");
  });
  test("removes first and last entries without leaving stray commas", () => {
    expect(removeIndexEntries(index, "reference_cache_key.md").text).toContain("- Build: [flaky `test` (old)](reference_flaky_test.md), [launch](project_launch.md)");
    expect(removeIndexEntries(index, "project_launch.md").text).toContain("(reference_flaky_test.md)\n");
  });
  test("drops a line that the removal leaves empty, and whole list items", () => {
    expect(removeIndexEntries(index, "solo.md").text).not.toContain("Only:");
    expect(removeIndexEntries(index, "listed.md").text).not.toContain("described entry");
  });
  test("leaves a file with no such entry untouched", () => {
    expect(removeIndexEntries(index, "nope.md")).toEqual({ text: index, removed: [] });
  });
});

describe("decisions are logged, reversible and need a reason", () => {
  test("a decision without a reason is refused", () => {
    expect(() => api.decide(cfg, { project: PROJECT, file: "project_orphan.md", action: "archive", reason: " ", by: "test" })).toThrow("needs a reason");
  });
  test("archive moves the note out, unlinks it, backs up first, and restore brings it back", () => {
    api.decide(cfg, { project: PROJECT, file: "project_launch.md", action: "archive", reason: "release shipped", evidence: "#1300 merged", by: "test", now: NOW });
    const dry = api.applyDecisions(cfg, PROJECT, { dryRun: true, now: NOW });
    expect(dry.applied).toHaveLength(1);
    expect(existsSync(join(fx.memory, "project_launch.md"))).toBe(true);

    const res = api.applyDecisions(cfg, PROJECT, { now: NOW });
    expect(res.backup && existsSync(res.backup)).toBe(true);
    expect(existsSync(join(fx.memory, "project_launch.md"))).toBe(false);
    expect(existsSync(res.applied[0]!.archivedTo!)).toBe(true);
    expect(readFileSync(join(fx.memory, "MEMORY.md"), "utf8")).toContain("- Build: [cache key](reference_cache_key.md), [flaky test](reference_flaky_test.md)\n");
    expect(api.pendingDecisions(cfg, PROJECT)).toHaveLength(0);

    const back = api.restoreNote(cfg, PROJECT, "project_launch.md", NOW);
    expect(existsSync(back.restoredTo)).toBe(true);
    expect(back.formerIndexEntries["MEMORY.md"]).toEqual(["[old launch](project_launch.md)"]);
    expect(readLedger(cfg).map((e) => e.event)).toEqual(["decide", "apply", "restore"]);
  });
  test("distill needs lessons or a target; merge needs a target that exists", () => {
    const base = { project: PROJECT, reason: "work is over", by: "test" };
    expect(() => api.decide(cfg, { ...base, file: "project_orphan.md", action: "distill" })).toThrow("needs the lessons");
    expect(() => api.decide(cfg, { ...base, file: "project_orphan.md", action: "distill", lessons: [{ text: "x", alreadyIn: "reference_cache_key.md" }] })).toThrow("needs the lessons");
    expect(() => api.decide(cfg, { ...base, file: "project_orphan.md", action: "merge" })).toThrow("needs the other note");
    expect(() => api.decide(cfg, { ...base, file: "project_orphan.md", action: "merge", other: "nope.md" })).toThrow("No such note");
  });
  test("distill rewrites the note in place with its lessons, keeps its links, and restore swaps the full text back", () => {
    const path = join(fx.memory, "project_big_log.md");
    writeAged(path, `---\nname: big-log\ndescription: Running log of the importer work\nmetadata:\n  type: project\n---\n\n${"Day by day: tried a thing, reverted it, tried another.\n".repeat(40)}`);
    const before = readFileSync(path, "utf8");
    const index = readFileSync(join(fx.memory, "MEMORY.md"), "utf8");
    api.decide(cfg, {
      project: PROJECT, file: "project_big_log.md", action: "distill", reason: "The work shipped.", evidence: "#1300 merged", by: "test", now: NOW,
      description: 'Lessons from the importer work: "retry once"',
      lessons: [{ text: "The importer retries once." }, { text: "Check the cache key first.", alreadyIn: "reference_cache_key.md" }],
    });
    expect(api.applyDecisions(cfg, PROJECT, { dryRun: true, now: NOW }).applied[0]).toMatchObject({ wrote: "project_big_log.md", indexes: {} });
    expect(readFileSync(path, "utf8")).toBe(before);

    const res = api.applyDecisions(cfg, PROJECT, { now: NOW });
    const after = readFileSync(path, "utf8");
    expect(after.startsWith("---\nname: big-log\n")).toBe(true);
    expect(parseFrontmatter(after).data.description).toBe('Lessons from the importer work: "retry once"');
    expect((parseFrontmatter(after).data.metadata as Record<string, string>).type).toBe("project");
    expect(after).toContain("> Distilled 2026-12-04 from a ");
    expect(after).toContain("> Checked against: #1300 merged");
    expect(after).toContain("\n- The importer retries once.\n");
    expect(after).toContain("- [reference_cache_key.md](reference_cache_key.md): Check the cache key first.");
    expect(after.length).toBeLessThan(before.length);
    expect(readFileSync(res.applied[0]!.archivedTo!, "utf8")).toBe(before);
    expect(readFileSync(join(fx.memory, "MEMORY.md"), "utf8")).toBe(index);
    expect(api.pendingDecisions(cfg, PROJECT)).toHaveLength(0);

    const back = api.restoreNote(cfg, PROJECT, "project_big_log.md", NOW);
    expect(readFileSync(path, "utf8")).toBe(before);
    expect(readFileSync(back.replaced!, "utf8")).toBe(after);
  });
  test("merge appends what is unique to the surviving note, archives the other and unlinks it", () => {
    // Two notes point at the note about to be merged away: one by wiki link to its name, one by markdown link.
    writeAged(join(fx.memory, "reference_points_by_name.md"), "---\nname: points-by-name\ndescription: x\nmetadata:\n  type: reference\n---\n\nSee [[cache-key-copy]] and [[cache-key-copy|the copy]].\n");
    writeAged(join(fx.memory, "reference_points_by_file.md"), "---\nname: points-by-file\ndescription: x\nmetadata:\n  type: reference\n---\n\nSee [the copy](reference_cache_key_copy.md#how) and [[reference_cache_key_copy]].\n");
    const linkAge = statSync(join(fx.memory, "reference_points_by_name.md")).mtimeMs;
    writeAged(join(fx.memory, "reference_cache_key_copy.md"), "---\nname: cache-key-copy\ndescription: The build cache key, again\nmetadata:\n  type: reference\n---\n\nThe cache key hashes the source and the lockfile.\n");
    api.decide(cfg, { project: PROJECT, file: "reference_cache_key_copy.md", action: "merge", other: "reference_cache_key.md", reason: "same subject", by: "test", now: NOW, lessons: [{ text: "The key also includes the lockfile hash." }] });
    api.decide(cfg, { project: PROJECT, file: "project_orphan.md", action: "archive", reason: "not this run", by: "test", now: NOW });
    const res = api.applyDecisions(cfg, PROJECT, { now: NOW, only: ["reference_cache_key_copy.md"] });
    expect(res.applied).toHaveLength(1);
    expect(res.applied[0]).toMatchObject({ wrote: "reference_cache_key.md", relinked: { "reference_points_by_name.md": 2, "reference_points_by_file.md": 2 } });
    expect(readFileSync(join(fx.memory, "reference_points_by_name.md"), "utf8")).toContain("See [[reference_cache_key]] and [[reference_cache_key|the copy]].");
    expect(readFileSync(join(fx.memory, "reference_points_by_file.md"), "utf8")).toContain("See [the copy](reference_cache_key.md#how) and [[reference_cache_key]].");
    expect(statSync(join(fx.memory, "reference_points_by_name.md")).mtimeMs).toBe(linkAge);
    expect(existsSync(join(fx.memory, "reference_cache_key_copy.md"))).toBe(false);
    expect(readFileSync(join(fx.memory, "reference_cache_key.md"), "utf8")).toEndWith("## Carried over from reference_cache_key_copy.md (2026-12-04)\n\n- The key also includes the lockfile hash.\n");
    // The archive decision on the other note is still waiting, and a newer decision replaces it.
    expect(api.pendingDecisions(cfg, PROJECT).map((d) => d.file)).toEqual(["project_orphan.md"]);
    api.decide(cfg, { project: PROJECT, file: "project_orphan.md", action: "keep", reason: "read it again: still useful", by: "test", now: NOW });
    expect(api.pendingDecisions(cfg, PROJECT)).toHaveLength(0);
    api.restoreNote(cfg, PROJECT, "reference_cache_key_copy.md", NOW);
    expect(existsSync(join(fx.memory, "reference_cache_key_copy.md"))).toBe(true);
  });
  test("a description written as a block, or missing, is left alone", () => {
    expect(withDescription("---\nname: a\ndescription: >\n  folded text\n---\n", "new")).toContain("description: >\n  folded text");
    expect(withDescription("---\nname: a\n---\n", "new")).toBe("---\nname: a\n---\n");
    expect(withDescription('---\ndescription: "old: one"\nmetadata:\n  type: project\n---\n', "new $1 one")).toBe('---\ndescription: "new $1 one"\nmetadata:\n  type: project\n---\n');
  });
  test("links to an archived note are reported, left alone, and marked by the next scan", async () => {
    writeAged(join(fx.memory, "project_done.md"), "---\nname: done-work\ndescription: x\nmetadata:\n  type: project\n---\n\nShipped.\n");
    writeAged(join(fx.memory, "reference_cites_done.md"), "---\nname: cites-done\ndescription: x\nmetadata:\n  type: reference\n---\n\nBackground in [[done-work]].\n");
    const before = readFileSync(join(fx.memory, "reference_cites_done.md"), "utf8");
    api.decide(cfg, { project: PROJECT, file: "project_done.md", action: "archive", other: "reference_cache_key.md", reason: "shipped", by: "test", now: NOW });
    const res = api.applyDecisions(cfg, PROJECT, { now: NOW, only: ["project_done.md"] });
    expect(res.applied[0]!.linkedFrom).toEqual(["reference_cites_done.md"]);
    expect(readFileSync(join(fx.memory, "reference_cites_done.md"), "utf8")).toBe(before);
    expect(archivedNotes(cfg, PROJECT).get("project_done.md")).toMatchObject({ date: "2026-12-04", into: "reference_cache_key.md", name: "done-work" });

    await api.scan(cfg, { now: NOW, transcripts: false });
    const marked = api.findingsFor(cfg, { project: PROJECT, check: "structure.link-to-archived" });
    expect(marked.map((f) => f.file)).toContain("reference_cites_done.md");
    expect(marked.find((f) => f.file === "reference_cites_done.md")!.detail).toContain("project_done.md, which was archived on 2026-12-04; what lasts of it is in reference_cache_key.md: point the link there (`librarian relink project_done.md reference_cache_key.md`)");

    // A reader can then say where the links should go. A live note's links are never redirected.
    expect(api.relinkNotes(cfg, PROJECT, "project_done.md", "reference_cache_key.md", { dryRun: true })).toEqual({ "reference_cites_done.md": 1 });
    expect(readFileSync(join(fx.memory, "reference_cites_done.md"), "utf8")).toBe(before);
    expect(() => api.relinkNotes(cfg, PROJECT, "reference_cache_key.md", "reference_cites_done.md")).toThrow("still in memory");

    api.restoreNote(cfg, PROJECT, "project_done.md", NOW);
    await api.scan(cfg, { now: NOW, transcripts: false });
    expect(api.findingsFor(cfg, { project: PROJECT, check: "structure.link-to-archived" }).map((f) => f.file)).not.toContain("reference_cites_done.md");
  });
  test("a note edited after it was ruled on is left alone", () => {
    const path = join(fx.memory, "project_edited_since.md");
    writeFileSync(path, "---\nname: edited-since\ndescription: x\nmetadata:\n  type: project\n---\n\nFirst version.\n");
    api.decide(cfg, { project: PROJECT, file: "project_edited_since.md", action: "archive", reason: "work is over", by: "test", now: new Date(Date.now() - 60_000) });
    writeFileSync(path, readFileSync(path, "utf8") + "A session added this line after the ruling.\n");
    const res = api.applyDecisions(cfg, PROJECT);
    expect(res.applied[0]!.skipped).toContain("after it was ruled on");
    expect(readFileSync(path, "utf8")).toContain("A session added this line");
    // The skip is recorded, so the stale ruling does not stay pending.
    expect(api.pendingDecisions(cfg, PROJECT)).toHaveLength(0);
  });
  test("a flag is a visible line under the frontmatter, added once, removable", () => {
    const age = statSync(join(fx.memory, "reference_retry_limit.md")).mtimeMs;
    const first = api.flagNote(cfg, PROJECT, "reference_retry_limit.md", "contradiction", "disagrees with reference_retry_limit_v2.md on the retry count", NOW);
    expect(first.added).toBe(true);
    // A flag is a remark about the note, not an edit of it: the note is as old as it was.
    expect(statSync(join(fx.memory, "reference_retry_limit.md")).mtimeMs).toBe(age);
    expect(api.flagNote(cfg, PROJECT, "reference_retry_limit.md", "contradiction", "disagrees with reference_retry_limit_v2.md on the retry count", NOW).added).toBe(false);
    const text = readFileSync(join(fx.memory, "reference_retry_limit.md"), "utf8");
    expect(text.startsWith("---\nname: retry-limit")).toBe(true);
    expect(readFlags(parseFrontmatter(text).body)).toEqual([{ kind: "contradiction", date: "2026-12-04", text: "disagrees with reference_retry_limit_v2.md on the retry count" }]);
    expect(api.unflagNote(cfg, PROJECT, "reference_retry_limit.md", undefined, NOW)).toBe(1);
    expect(readFileSync(join(fx.memory, "reference_retry_limit.md"), "utf8")).not.toContain("librarian:");
  });
  test("one flag can be removed by a part of its text, and the others stay", () => {
    const file = "reference_retry_limit.md";
    const before = readFileSync(join(fx.memory, file), "utf8");
    for (const claim of ["The limit is no longer 3.", "`src/queue.ts` moved to `src/core/queue.ts`.", "ACME-90 is closed."]) api.flagNote(cfg, PROJECT, file, "stale", claim, NOW);
    // The reader fixed the path in the note: that one warning has done its work.
    expect(api.unflagNote(cfg, PROJECT, file, "stale", NOW, "moved to `src/core/queue.ts`")).toBe(1);
    expect(readFlags(parseFrontmatter(readFileSync(join(fx.memory, file), "utf8")).body).map((f) => f.text).sort()).toEqual(["ACME-90 is closed.", "The limit is no longer 3."]);
    expect(api.unflagNote(cfg, PROJECT, file, undefined, NOW, "no such claim")).toBe(0);
    expect(readLedger(cfg).flatMap((e) => (e.event === "unflag" ? [e.detail] : [])).at(-1)).toMatchObject({ kind: "stale", removed: 1, text: "moved to `src/core/queue.ts`" });
    expect(api.unflagNote(cfg, PROJECT, file, "stale", NOW)).toBe(2);
    expect(readFileSync(join(fx.memory, file), "utf8")).toBe(before);
  });
});

describe("weights follow what readers ruled", () => {
  const DAY = 86_400_000;
  /** A data folder holding only a hand-made decision log. */
  const withLog = (lines: Array<Record<string, unknown>>) => {
    const dataDir = mkdtempSync(join(tmpdir(), "librarian-log-"));
    writeFileSync(join(dataDir, "decisions.jsonl"), lines.map((l) => JSON.stringify(l)).join("\n") + "\n");
    return { ...cfg, dataDir };
  };
  let n = 0;
  const ruled = (action: string, checks: string[] | undefined, extra: Record<string, unknown> = {}) => {
    n++;
    return { event: "decide", id: `d${n}`, ts: new Date(+NOW + n * 1000).toISOString(), project: PROJECT, file: `note_${n}.md`, action, reason: "r", by: "test", checks, ...extra };
  };

  test("a decision records the checks that had fired on the note", () => {
    const e = api.decide(cfg, { project: PROJECT, file: "reference_flaky_test.md", action: "keep", reason: "the paths moved, the claim holds", by: "test", now: NOW });
    expect(e.checks).toEqual(["stale.age", "stale.missing-path"]);
    expect(api.checkPrecision(cfg).find((p) => p.check === "stale.missing-path")).toMatchObject({ acted: 0, measured: false, weight: 3 });
  });

  test("precision is the share of nominated notes ruled anything other than keep, with the verdicts that followed", () => {
    const log = withLog([
      ...Array.from({ length: 15 }, () => ruled("keep", ["stale.age"])),
      ...Array.from({ length: 3 }, () => ruled("refresh", ["stale.age", "stale.volatile-language"])),
      ...Array.from({ length: 2 }, () => ruled("distill", ["stale.age", "stale.work-landed"])),
      ...Array.from({ length: 5 }, () => ruled("archive", ["stale.missing-path"])),
      ruled("keep", undefined),
    ]);
    try {
      const table = api.checkPrecision(log);
      expect(table[0]).toMatchObject({ check: "stale.age", decisions: 20, acted: 5, precision: 0.25, verdicts: { keep: 15, refresh: 3, distill: 2 }, fixedWeight: 2, measured: true });
      // Half the fixed weight of 2, half of 25% on the 0-to-3 scale.
      expect(table[0]!.weight).toBe(1.4);
      // Five decisions are too few: the fixed weight stands.
      expect(table.find((p) => p.check === "stale.missing-path")).toMatchObject({ decisions: 5, precision: 1, measured: false, weight: 3 });
      expect(effectiveWeights(log)).toMatchObject({ "stale.age": 1.4, "stale.missing-path": 3, "duplicate.near": 3 });
    } finally {
      rmSync(log.dataDir, { recursive: true, force: true });
    }
  });

  test("a verdict can name the checks that were false alarms, and those count against the check", () => {
    const log = withLog([
      ...Array.from({ length: 3 }, () => ruled("distill", ["stale.age", "stale.missing-path"], { falseAlarms: ["stale.missing-path"] })),
      ruled("keep", ["stale.missing-path"]),
    ]);
    try {
      // The reader acted on all three notes, and said each time that the path finding was not why.
      const table = api.checkPrecision(log);
      expect(table.find((p) => p.check === "stale.missing-path")).toMatchObject({ decisions: 4, acted: 0, falseAlarms: 3, precision: 0, verdicts: { distill: 3, keep: 1 } });
      expect(table.find((p) => p.check === "stale.age")).toMatchObject({ decisions: 3, acted: 3, falseAlarms: 0, precision: 1 });
      expect(precisionTable(table)).toContain("| check | notes ruled on | reader acted | share | false alarms | verdicts | weight |");
      // Only a check that had a finding on the note can be a false alarm there.
      const e = api.decide(log, { project: PROJECT, file: "reference_flaky_test.md", action: "refresh", reason: "the claim holds, the paths are in the other repo", checks: ["stale.age", "stale.missing-path"], falseAlarms: ["stale.missing-path", "stale.no-such-check", "stale.missing-path"], by: "test", now: NOW });
      expect(e.falseAlarms).toEqual(["stale.missing-path"]);
      expect(api.decide(log, { project: PROJECT, file: "reference_flaky_test.md", action: "keep", reason: "still true", checks: ["stale.age"], by: "test", now: NOW }).falseAlarms).toBeUndefined();
    } finally {
      rmSync(log.dataDir, { recursive: true, force: true });
    }
  });

  test("a check readers always overrule keeps a small weight, and one they always follow gains", () => {
    const log = withLog([
      ...Array.from({ length: 20 }, () => ruled("keep", ["structure.name-collision", "stale.unknown-new-check"])),
      ...Array.from({ length: 20 }, () => ruled("merge", ["contradiction.candidate"], { other: "x.md" })),
    ]);
    try {
      const w = effectiveWeights(log);
      expect(w["structure.name-collision"]).toBe(0.5);
      expect(w["contradiction.candidate"]).toBe(2.5);
      // A check with no fixed weight is reported and stays out of the score.
      expect(api.checkPrecision(log).find((p) => p.check === "stale.unknown-new-check")).toMatchObject({ decisions: 20, measured: false, weight: 0 });
      expect(w["stale.unknown-new-check"]).toBeUndefined();
    } finally {
      rmSync(log.dataDir, { recursive: true, force: true });
    }
  });

  test("a ruling replaced before apply counts once; one that was applied and ruled on again counts twice", () => {
    const first = ruled("distill", ["stale.age"], { file: "again.md", lessons: [{ text: "x" }] });
    const second = ruled("distill", ["stale.age"], { file: "again.md", lessons: [{ text: "x" }], description: "d" });
    const applied = ruled("archive", ["stale.age"], { file: "twice.md" });
    const later = ruled("keep", ["stale.age"], { file: "twice.md" });
    const log = withLog([first, second, applied, { event: "apply", id: "a1", ts: NOW.toISOString(), project: PROJECT, file: "twice.md", decision: applied.id, detail: {} }, later]);
    try {
      expect(api.checkPrecision(log)[0]).toMatchObject({ check: "stale.age", decisions: 3, acted: 2, verdicts: { distill: 1, archive: 1, keep: 1 } });
    } finally {
      rmSync(log.dataDir, { recursive: true, force: true });
    }
  });

  test("older decisions take their checks from the report of their day, and the log is only appended to", () => {
    const early = ruled("keep", undefined, { ts: new Date(+NOW - 5 * DAY).toISOString(), file: "early.md" });
    const listed = ruled("distill", undefined, { ts: NOW.toISOString(), file: "listed.md", lessons: [{ text: "x" }] });
    const unlisted = ruled("keep", undefined, { ts: NOW.toISOString(), file: "unlisted.md" });
    const log = withLog([early, listed, unlisted]);
    try {
      const day = join(log.dataDir, "reports", "2026-12-03");
      mkdirSync(day, { recursive: true });
      writeFileSync(join(day, "queue.jsonl"), JSON.stringify({ project: PROJECT, file: "listed.md", score: 5, findings: [{ check: "stale.work-landed" }, { check: "stale.age" }, { check: "stale.age" }] }) + "\n");
      const before = readFileSync(join(log.dataDir, "decisions.jsonl"), "utf8");
      expect(api.backfillChecks(log, { dryRun: true }).recorded).toHaveLength(2);
      expect(readFileSync(join(log.dataDir, "decisions.jsonl"), "utf8")).toBe(before);

      const res = api.backfillChecks(log, { now: NOW });
      expect(res.recorded.map((r) => [r.file, r.checks, r.source])).toEqual([["listed.md", ["stale.age", "stale.work-landed"], "reports/2026-12-03/queue.jsonl"], ["unlisted.md", [], "reports/2026-12-03/queue.jsonl"]]);
      expect(res.unresolved.map((u) => u.file)).toEqual(["early.md"]);
      expect(readFileSync(join(log.dataDir, "decisions.jsonl"), "utf8").startsWith(before)).toBe(true);
      expect(api.checkPrecision(log).map((p) => [p.check, p.decisions, p.acted])).toEqual([["stale.age", 1, 1], ["stale.work-landed", 1, 1]]);
      // A second run finds nothing left to do.
      expect(api.backfillChecks(log).recorded).toEqual([]);
    } finally {
      rmSync(log.dataDir, { recursive: true, force: true });
    }
  });

  test("a scan scores with the measured weights", async () => {
    const log = withLog(Array.from({ length: 20 }, (_, i) => ruled(i < 15 ? "keep" : "refresh", ["stale.age"])));
    try {
      await api.scan(log, { now: NOW });
      const scored = api.queue(log, { project: PROJECT, top: 50, now: NOW });
      // stale.age at 1.4 instead of 2, the missing path at 3 plus 2 for being all of the note's paths.
      expect(scored.find((i) => i.file === "reference_flaky_test.md")!.score).toBe(6.4);
      // Under the fixed weights that note scores 7. A note the measured check did not fire on is unchanged.
      expect(scored.find((i) => i.file === "reference_importer_a.md")!.score).toBe(4);
    } finally {
      rmSync(log.dataDir, { recursive: true, force: true });
    }
  });
});

describe("tool catalog", () => {
  test("usage from transcripts is joined to what is installed", () => {
    const skill = api.tools(cfg, { kind: "skill" }).find((e) => e.name === "unit-testing")!;
    expect(skill.usage).toMatchObject({ calls: 1, sessions: 1 });
    // Two copies with different text inside one repo: a session can see both.
    expect(skill.status).toContain("diverged");
    expect(api.tools(cfg, { status: "unused", kind: "skill" }).map((e) => e.name)).toEqual(["never-used"]);
  });
  test("a failed call is counted against every command in it, and request copies are not counted twice", () => {
    const bash = api.tools(cfg, { kind: "builtin" }).find((e) => e.name === "Bash")!;
    expect(bash.usage).toMatchObject({ calls: 1, errors: 1 });
  });
  test("servers seen only in use are listed as observed", () => {
    expect(api.tools(cfg, { kind: "mcp-server" }).map((e) => `${e.name}:${e.scope}`)).toEqual(["tracker:observed"]);
  });
  test("intent rules: machine rules win, kinds are respected, unknown stays uncategorized", () => {
    expect(intentOf(cfg, "cli", "acme")).toBe("build-test");
    expect(intentOf(cfg, "cli", "grep")).toBe("shell-utility");
    expect(intentOf(cfg, "skill", "grep-patterns", "Search code structurally with ast-grep")).toBe("understand-code");
    expect(intentOf(cfg, "mcp-server", "claude_ai_Linear".replace(/^claude_ai_/, ""), "get_issue")).toBe("comms-tracking");
    expect(intentOf(cfg, "cli", "zzz")).toBe("uncategorized");
  });
  test("finding a tool by task returns the installed skill", () => {
    expect(api.tools(cfg, { query: "deploy widget cloud", k: 3 })[0]!.name).toBe("never-used");
  });
});

describe("source inventory", () => {
  test("lists each layer that exists", () => {
    const layers = new Set(inventory(cfg).map((s) => s.layer));
    expect([...layers].sort()).toEqual(["event-log", "injected", "notes", "pages", "procedures"]);
  });
  test("a machine-local folder is listed as scratch only when the config names it", () => {
    mkdirSync(join(fx.repo, ".scratch/tmp"), { recursive: true });
    writeFileSync(join(fx.repo, ".scratch/run.log"), "x\n");
    writeFileSync(join(fx.repo, ".scratch/tmp/a.txt"), "x\n");
    expect(inventory(cfg).some((s) => s.layer === "scratch")).toBe(false);
    const scratch = inventory({ ...cfg, localDirs: [".scratch"] }).filter((s) => s.layer === "scratch");
    expect(scratch.map((s) => s.what).sort()).toEqual(["logs: repo", "temp files: repo"]);
  });
});

describe("scans keep the evidence", () => {
  const DAY = 86_400_000;
  const transcript = (name: string) => join(fx.claudeHome, "projects", PROJECT, `${name}.jsonl`);
  const prompt = (session: string, text: string) => JSON.stringify({ type: "user", timestamp: "2026-12-03T10:00:00.000Z", sessionId: session, message: { role: "user", content: text } }) + "\n";

  test("a deleted transcript keeps its digest, and every scan is written to the scan log", async () => {
    writeFileSync(transcript("sess-b"), prompt("sess-b", "what does the importer do"));
    const first = await api.scan(cfg, { now: NOW });
    expect(first.transcripts).toMatchObject({ digested: 1, added: 1, gone: 0 });
    unlinkSync(transcript("sess-b"));
    const second = await api.scan(cfg, { now: NOW });
    expect(second.transcripts).toMatchObject({ digested: 0, added: 0, gone: 1 });
    const w = api.status(cfg, NOW).window!;
    expect(w.deleted).toBe(1);
    expect(w.sessions).toBe(2);
    const log = api.readScanLog(cfg).slice(-2);
    expect(log.map((e) => [e.scheduled, e.transcripts!.added, e.transcripts!.gone])).toEqual([[false, 1, 0], [false, 0, 1]]);
    expect(log[1]!.ts).toBe(NOW.toISOString());
  });

  test("a digest made by an older reduction is rebuilt while its transcript is still on disk", async () => {
    const db = openStore(cfg);
    db.run("UPDATE digests SET json = json_remove(json, '$.v')");
    db.close();
    const res = await api.scan(cfg, { now: NOW });
    // Every transcript on disk is read again; the one that was deleted keeps the digest it has.
    expect(res.transcripts.digested).toBe(res.transcripts.files);
    expect(res.transcripts.added).toBe(0);
    expect((await api.scan(cfg, { now: NOW })).transcripts.digested).toBe(0);
  });

  test("a late scan warns and says how long the oldest undigested transcript has left", () => {
    const recent = api.scanHealth(cfg, new Date(+NOW + 3 * DAY));
    expect(recent).toMatchObject({ ageDays: 3, retentionDays: 30, undigested: 0, late: false });
    expect(recent.warning).toBeUndefined();
    // A session from two days after the last scan, looked at eighteen days later.
    writeFileSync(transcript("sess-c"), prompt("sess-c", "one more question"));
    utimesSync(transcript("sess-c"), new Date(+NOW + 2 * DAY), new Date(+NOW + 2 * DAY));
    const later = new Date(+NOW + 20 * DAY);
    const h = api.scanHealth(cfg, later);
    expect(h).toMatchObject({ ageDays: 20, undigested: 1, late: true, daysLeft: 12, firstLoss: "2027-01-05" });
    expect(h.warning).toContain("The last scan was 20 days ago, more than half the 30-day transcript retention");
    expect(h.warning).toContain("1 transcript(s) are not digested; the oldest is due to be deleted in 12 day(s), on 2027-01-05");
    expect(api.status(cfg, later).scan.warning).toBe(h.warning);
    // A shorter retention period in the harness settings moves the date.
    writeFileSync(join(fx.claudeHome, "settings.json"), JSON.stringify({ cleanupPeriodDays: 20 }));
    expect(api.scanHealth(cfg, later)).toMatchObject({ retentionDays: 20, daysLeft: 2 });
    unlinkSync(join(fx.claudeHome, "settings.json"));
    unlinkSync(transcript("sess-c"));
  });

  test("two scans never run at once: a manual one is refused, a scheduled one steps aside, a dead one's lock is taken", async () => {
    const lock = join(fx.dataDir, "scan.lock");
    writeFileSync(lock, JSON.stringify({ pid: process.pid, started: new Date().toISOString() }));
    const before = api.status(cfg, NOW).lastScan;
    await expect(api.scan(cfg, { now: new Date(+NOW + DAY), transcripts: false })).rejects.toThrow("Another scan is running");
    const stepped = await api.scan(cfg, { now: new Date(+NOW + DAY), scheduled: true });
    expect(stepped.skipped).toContain("Another scan is running");
    expect(api.status(cfg, NOW).lastScan).toBe(before);
    expect(api.readScanLog(cfg).pop()).toMatchObject({ scheduled: true, skipped: "another scan was running" });
    expect(existsSync(lock)).toBe(true);

    // The process that wrote this lock has exited: the lock is left over, not held.
    writeFileSync(lock, JSON.stringify({ pid: Bun.spawnSync(["true"]).pid, started: new Date().toISOString() }));
    const ran = await api.scan(cfg, { now: NOW, scheduled: true });
    expect(ran.skipped).toBeUndefined();
    expect(existsSync(lock)).toBe(false);
    expect(api.readScanLog(cfg).pop()).toMatchObject({ scheduled: true, lookup: false });
    expect(api.scanHealth(cfg, NOW).lastScheduled).toBe(NOW.toISOString());
    await expect(api.scan(cfg, { scheduled: true, gh: true })).rejects.toThrow("stays offline");
  });

  test("a scan without the lookup reuses the pull-request states it remembers", async () => {
    const project = "-fixture-landed";
    const repo = join(fx.home, "landed");
    const memory = join(fx.claudeHome, "projects", project, "memory");
    mkdirSync(memory, { recursive: true });
    mkdirSync(repo, { recursive: true });
    for (const args of [["init", "-q"], ["remote", "add", "origin", "git@example.invalid:acme/widgets.git"]]) Bun.spawnSync(["git", "-C", repo, ...args], { stdout: "ignore", stderr: "ignore" });
    const projectNote = (name: string, body: string) => writeAged(join(memory, `project_${name}.md`), `---\nname: ${name}\ndescription: x\nmetadata:\n  type: project\n---\n\n${body}\n`);
    projectNote("shipped", "Done in #2001 and #2002.");
    projectNote("half", "Needs #2001 and #2003.");
    projectNote("waiting", "Follows #2001; #2004 comes next.");
    writeAged(join(memory, "MEMORY.md"), "- [shipped](project_shipped.md), [half](project_half.md), [waiting](project_waiting.md)\n");
    const there = { ...cfg, projects: { ...cfg.projects, [project]: { repo } } };
    const landed = () => api.findingsFor(cfg, { project, check: "stale.work-landed" }).map((f) => f.file);

    // No lookup was ever made: nothing to go on, nothing claimed.
    await api.scan(there, { projects: [project], now: NOW, transcripts: false });
    expect(landed()).toEqual([]);
    expect(api.status(cfg, NOW).prStatesAsOf).toBeUndefined();

    // What an earlier lookup would have left behind: two merged or closed, one open, and #2003 never asked about.
    const db = openStore(cfg);
    for (const [n, state] of [[2001, "MERGED"], [2002, "CLOSED"], [2004, "OPEN"]] as const) db.run("INSERT INTO pr_states(repo, number, state, merged_at, fetched) VALUES (?,?,?,?,?)", ["acme/widgets", n, state, null, "2026-12-01T08:00:00.000Z"]);
    db.close();
    await api.scan(there, { projects: [project], now: NOW, transcripts: false });
    expect(landed()).toEqual(["project_shipped.md"]);
    expect(api.status(cfg, NOW)).toMatchObject({ prStatesChecked: false, prStatesAsOf: "2026-12-01T08:00:00.000Z" });
  });

  test("the schedule entry is a launchd agent on macOS and one crontab line elsewhere, with the paths filled in", () => {
    const opts = { bun: "/opt/bun/bin/bun", cli: "/kit/src/cli.ts", at: "07:05", env: { PATH: "/usr/bin:/bin:/no/such/folder", AGENT_LIBRARIAN_DATA: fx.dataDir, SECRET_TOKEN: "x" } };
    const mac = api.scheduleEntry(cfg, { ...opts, platform: "darwin" });
    expect(mac.format).toBe("launchd");
    for (const part of ["<string>agent-librarian.scan</string>", "<string>/opt/bun/bin/bun</string>", "<string>/kit/src/cli.ts</string>", "<string>scan</string>", "<string>--scheduled</string>", "<integer>7</integer>", "<integer>5</integer>", `<string>${fx.dataDir}</string>`, "<string>/usr/bin:/bin</string>"]) expect(mac.entry).toContain(part);
    // Only the kit's own variables travel with the job, and nothing in the entry asks for the network.
    expect(mac.entry).not.toContain("SECRET_TOKEN");
    expect(mac.entry).not.toContain("--gh");
    if (existsSync("/usr/bin/plutil")) {
      const file = join(fx.home, "entry.plist");
      writeFileSync(file, mac.entry);
      expect(Bun.spawnSync(["/usr/bin/plutil", "-lint", file]).exitCode).toBe(0);
    }
    const cron = api.scheduleEntry(cfg, { ...opts, platform: "linux" });
    expect(cron.format).toBe("cron");
    expect(cron.entry).toBe(`5 7 * * * PATH=/usr/bin:/bin AGENT_LIBRARIAN_DATA=${fx.dataDir} /opt/bun/bin/bun run /kit/src/cli.ts scan --scheduled >> ${fx.dataDir}/scan-schedule.log 2>&1`);
    expect(() => api.scheduleEntry(cfg, { at: "25:00" })).toThrow("Cannot read the time");
    // A runtime path given by the caller is taken as it is.
    expect(mac.runtimePinned).toBe(false);
  });

  test("the runtime is named by a path without a version number when one leads to the same file", () => {
    const root = mkdtempSync(join(tmpdir(), "librarian-runtime-"));
    const make = (path: string) => {
      mkdirSync(join(path, ".."), { recursive: true });
      writeFileSync(path, "#!/bin/sh\n");
      return path;
    };
    try {
      // A version manager's layout: one folder per version, and a link beside them that follows the newest.
      const pinned = make(join(root, "installs/rt/1.4.5/bin/rt"));
      expect(stableRuntime(pinned, null)).toEqual({ path: pinned, pinned: true });
      symlinkSync(join(root, "installs/rt/1.4.5"), join(root, "installs/rt/latest"));
      expect(stableRuntime(pinned, null)).toEqual({ path: join(root, "installs/rt/latest/bin/rt"), pinned: false });

      // A link that leads to another version is not the same file.
      const older = make(join(root, "installs/rt/1.3.0/bin/rt"));
      expect(stableRuntime(older, null)).toEqual({ path: older, pinned: true });

      // A package manager's layout: the versioned file, and a link to it in a folder on the PATH.
      const cellar = make(join(root, "cellar/rt/v2.0.1-beta.3/bin/rt"));
      mkdirSync(join(root, "bin"));
      symlinkSync(cellar, join(root, "bin/rt"));
      expect(stableRuntime(cellar, join(root, "bin/rt"))).toEqual({ path: join(root, "bin/rt"), pinned: false });
      expect(stableRuntime(cellar, older)).toEqual({ path: cellar, pinned: true });
      expect(stableRuntime(cellar, join(root, "bin/missing"))).toEqual({ path: cellar, pinned: true });

      // A path with no version in it is already stable, whether or not the file exists.
      expect(stableRuntime(join(root, "bin/rt"), null)).toEqual({ path: join(root, "bin/rt"), pinned: false });
      expect(stableRuntime("/opt/rt/bin/rt", null)).toEqual({ path: "/opt/rt/bin/rt", pinned: false });

      // The entry and the hook say which of the two they got.
      const sched = api.scheduleEntry(cfg, { cli: "/kit/src/cli.ts", platform: "linux", env: { PATH: "/usr/bin" } });
      expect(sched.runtimePinned).toBe(stableRuntime().pinned);
      expect(sched.entry).toContain(`${stableRuntime().path} run /kit/src/cli.ts scan --scheduled`);
      expect(api.hookConfig(cfg, { kit: "/kit" }).PreToolUse[0]!.hooks[0]!.command).toBe(`${stableRuntime().path} run /kit/bin/hook-memory-write.ts`);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe("sessions keep working during a scan", () => {
  test("while a project is being rebuilt, a reader still sees the notes of the last scan", async () => {
    const before = api.status(cfg, NOW).projects.find((p) => p.project === PROJECT)!.notes;
    expect(before).toBeGreaterThan(5);
    const seen: Array<{ notes: number; searchable: number; findings: number }> = [];
    // The fixture's repo has no remote, so asking for the lookup calls nothing; its log line comes
    // after the project's notes were read and before its new rows are written.
    await api.scan(cfg, {
      projects: [PROJECT],
      transcripts: false,
      gh: true,
      now: NOW,
      log: (m) => {
        if (!m.startsWith("Looking up")) return;
        const reader = openStore(cfg, { readonly: true });
        const count = (table: string) => (reader.query(`SELECT COUNT(*) n FROM ${table} WHERE project = ?`).get(PROJECT) as { n: number }).n;
        seen.push({ notes: (reader.query("SELECT COUNT(*) n FROM notes WHERE project = ? AND kind = 'note'").get(PROJECT) as { n: number }).n, searchable: count("notes_fts"), findings: count("findings") });
        reader.close();
      },
    });
    expect(seen).toHaveLength(1);
    expect(seen[0]!.notes).toBe(before);
    expect(seen[0]!.searchable).toBe(before);
    expect(seen[0]!.findings).toBeGreaterThan(0);
    await api.scan(cfg, { projects: [PROJECT], transcripts: false, now: NOW });
  });
});

describe("the reflection pass proposes and never writes", () => {
  const RULE = "no, never retry the importer more than once";
  const transcript = (name: string) => join(fx.claudeHome, "projects", PROJECT, `${name}.jsonl`);
  /** A session that asked one thing, then read `reads` files and edited `edits`. */
  const session = (name: string, ask: string, reads: number, edits: number) => {
    const at = (m: number) => new Date(Date.UTC(2026, 11, 2, 10, m)).toISOString();
    const call = (tool: string, i: number) => ({ type: "assistant", timestamp: at(1 + (i % 50)), sessionId: name, message: { role: "assistant", content: [{ type: "tool_use", id: `${tool}${i}`, name: tool, input: { file_path: join(fx.repo, "src/here.ts"), old_string: "a", new_string: "b" } }] } });
    const lines = [
      { type: "ai-title", aiTitle: `Dig: ${name}`, sessionId: name },
      { type: "user", timestamp: at(0), cwd: fx.repo, sessionId: name, message: { role: "user", content: ask } },
      ...Array.from({ length: reads }, (_, i) => call("Read", i)),
      ...Array.from({ length: edits }, (_, i) => call("Edit", i)),
    ];
    writeFileSync(transcript(name), lines.map((l) => JSON.stringify(l)).join("\n") + "\n");
  };
  const memory = () => Object.fromEntries(readdirSync(fx.memory).filter((n) => n.endsWith(".md")).map((n) => [n, readFileSync(join(fx.memory, n), "utf8")]));
  const candidates = () => api.reflectCandidates(cfg, { now: NOW, sinceDays: 60 });
  const bySession = (s: string) => candidates().find((c) => c.session === s);
  const staged = (id: string) => join(fx.dataDir, "proposals", `${id}.md`);
  const ledger = (event: "accept" | "reject") => readLedger(cfg).flatMap((e) => (e.event === event ? [e] : []));

  test("a correction nobody wrote down is a candidate, with its session, its date and the prompts around it", () => {
    const c = candidates().filter((x) => x.kind !== "investigation");
    // The 09:00 rule was followed by a memory write; only the 11:00 one is left.
    expect(c.map((x) => x.text)).toEqual([RULE]);
    expect(c[0]).toMatchObject({ session: "sess-a", project: PROJECT, ts: "2026-11-20T11:00:00.000Z", title: "Trace the cache key", transcript: transcript("sess-a") });
    expect(c[0]!.context.map((p) => [p.text, Boolean(p.here)])).toEqual([["from now on always check the cache key before blaming the test", false], [RULE, true]]);
  });

  test("a session that read much, changed little and wrote no note is a candidate; one that changed a lot is not", async () => {
    session("sess-dig", "why does the widget suite take nine minutes", 45, 1);
    session("sess-dig-2", "where is the quarantine table written", 60, 0);
    session("sess-dig-3", "what calls the manifest reader", 44, 2);
    session("sess-build", "add the retry counter to the importer", 45, 20);
    session("sess-short", "what does this flag do", 5, 0);
    await api.scan(cfg, { now: NOW });
    const found = candidates().filter((c) => c.kind === "investigation");
    expect(found.map((c) => c.session).sort()).toEqual(["sess-dig", "sess-dig-2", "sess-dig-3"]);
    expect(bySession("sess-dig")).toMatchObject({ text: "why does the widget suite take nine minutes", title: "Dig: sess-dig", calls: { looked: 45, changed: 1 }, project: PROJECT });
    // sess-a read little and wrote a note: its rule is a candidate, the session itself is not.
    expect(found.some((c) => c.session === "sess-a")).toBe(false);
  });

  test("a proposal is staged in the data folder with its provenance, and the memory folder is left as it was", () => {
    const before = memory();
    const c = bySession("sess-a")!;
    const p = api.propose(cfg, { candidate: c.id, name: "importer-retry-once", description: "Retry the importer at most once", type: "feedback", body: "Zero second attempts for the nightly ingest.\n\n**Why:** a second attempt pages the owner twice.", by: "reader-1" }, { now: NOW });
    expect(p).toMatchObject({ candidate: c.id, project: PROJECT, file: "feedback_importer_retry_once.md", session: "sess-a", sourcePrompt: RULE, promptAt: "2026-11-20T11:00:00.000Z", proposedAt: NOW.toISOString(), by: "reader-1", path: staged(p.id) });
    const fm = parseFrontmatter(readFileSync(staged(p.id), "utf8"));
    expect(fm.data).toMatchObject({ name: "importer-retry-once", metadata: { type: "feedback", originSessionId: "sess-a" }, proposal: { candidate: c.id, sourcePrompt: RULE, by: "reader-1", verdict: p.verdict } });
    expect(fm.body).toContain("Zero second attempts");
    expect(memory()).toEqual(before);
    // A candidate with a proposal waiting is not listed again, and the status says one is waiting.
    expect(bySession("sess-a")).toBeUndefined();
    expect(api.listProposals(cfg).map((x) => x.id)).toEqual([p.id]);
    expect(api.status(cfg, NOW).proposalsWaiting).toBe(1);
    expect(() => api.propose(cfg, { candidate: "nope", name: "n", description: "d", type: "feedback", body: "b" })).toThrow("No such candidate");
    expect(() => api.propose(cfg, { candidate: bySession("sess-dig")!.id, name: "n", description: "d", type: "feedback", body: "b", file: "MEMORY.md" })).toThrow("Not a usable note file name");
  });

  test("a proposal on a subject a note already holds is staged as an update to that note", () => {
    const held = readFileSync(join(fx.memory, "feedback_no_force_push.md"), "utf8");
    const p = api.propose(cfg, { candidate: bySession("sess-dig")!.id, name: "force-push", description: "Never force push a shared branch", type: "feedback", body: parseFrontmatter(held).body }, { now: NOW });
    expect(p).toMatchObject({ verdict: "update-existing", updates: "feedback_no_force_push.md", related: ["feedback_no_force_push.md"] });
    expect(api.listProposals(cfg).find((x) => x.id === p.id)).toMatchObject({ updates: "feedback_no_force_push.md", verdict: "update-existing" });
  });

  test("accepting writes the note and its index line, or adds to the note it updates; both back up first and are logged", () => {
    const [fresh, update] = ["feedback_importer_retry_once.md", "feedback_force_push.md"].map((f) => api.listProposals(cfg).find((p) => p.file === f)!);
    const index = readFileSync(join(fx.memory, "MEMORY.md"), "utf8");

    const a = api.acceptProposal(cfg, fresh.id.slice(0, 8), { now: NOW });
    expect(a).toMatchObject({ wrote: fresh.file, updated: undefined, indexLine: "- [importer-retry-once](feedback_importer_retry_once.md) — Retry the importer at most once" });
    expect(existsSync(a.backup!)).toBe(true);
    const note = parseFrontmatter(readFileSync(join(fx.memory, fresh.file), "utf8"));
    expect(note.data).toMatchObject({ name: "importer-retry-once", description: "Retry the importer at most once", metadata: { type: "feedback", originSessionId: "sess-a" } });
    expect(note.data.proposal).toBeUndefined();
    expect(note.body).toContain(`> From session sess-a, 2026-11-20: "${RULE}"`);
    expect(readFileSync(join(fx.memory, "MEMORY.md"), "utf8")).toBe(`${index}${a.indexLine}\n`);

    const held = readFileSync(join(fx.memory, "feedback_no_force_push.md"), "utf8");
    const b = api.acceptProposal(cfg, update.id, { now: NOW });
    expect(b).toMatchObject({ wrote: undefined, updated: "feedback_no_force_push.md", indexLine: undefined });
    const now = readFileSync(join(fx.memory, "feedback_no_force_push.md"), "utf8");
    expect(now.startsWith(held.trimEnd())).toBe(true);
    expect(now).toContain("## Added 2026-12-04\n\n> From session sess-dig, 2026-12-02");
    expect(existsSync(join(fx.memory, "feedback_force_push.md"))).toBe(false);

    expect(ledger("accept").map((e) => [e.file, e.detail.session, e.detail.sourcePrompt, e.detail.by])).toEqual([
      [fresh.file, "sess-a", RULE, "reader-1"],
      ["feedback_no_force_push.md", "sess-dig", "why does the widget suite take nine minutes", "reader"],
    ]);
    expect(api.listProposals(cfg)).toEqual([]);
    expect(existsSync(join(fx.dataDir, "proposals/accepted", `${fresh.id}.md`))).toBe(true);
    // Accepted candidates stay out of the next pass.
    expect(candidates().map((c) => c.session).sort()).toEqual(["sess-dig-2", "sess-dig-3"]);
  });

  test("a proposal whose file exists in memory is refused unless it is told where to go", () => {
    const p = api.propose(cfg, { candidate: bySession("sess-dig-3")!.id, name: "manifest reader", description: "Zebra xylophone quartz", type: "reference", body: "Quartz zebra xylophone.", file: "reference_bare.md" }, { now: NOW });
    expect(p.verdict).toBe("clear");
    expect(() => api.acceptProposal(cfg, p.id, { now: NOW })).toThrow("exists in memory already");
    expect(() => api.acceptProposal(cfg, p.id, { into: "no_such.md", now: NOW })).toThrow("No such note");
    expect(api.listProposals(cfg).map((x) => x.id)).toEqual([p.id]);
  });

  test("rejecting needs a reason, is logged, and the candidate is not listed again", () => {
    const p = api.listProposals(cfg)[0]!;
    expect(() => api.rejectProposal(cfg, p.id, " ")).toThrow("Rejecting needs a reason");
    expect(api.rejectProposal(cfg, p.id, "applied to that task only", { now: NOW })).toMatchObject({ candidate: p.candidate, proposal: p.id });
    expect(existsSync(join(fx.dataDir, "proposals/rejected", `${p.id}.md`))).toBe(true);
    // A candidate nobody wrote a proposal for can be dropped the same way.
    const c = bySession("sess-dig-2")!;
    api.rejectProposal(cfg, c.id, "a question, not a finding", { by: "reader-1", now: NOW });
    expect(ledger("reject").map((e) => [e.detail.candidate, e.detail.reason, e.detail.by])).toEqual([[p.candidate, "applied to that task only", "librarian"], [c.id, "a question, not a finding", "reader-1"]]);
    expect(candidates()).toEqual([]);
    expect(api.status(cfg, NOW).proposalsWaiting).toBe(0);
    expect(() => api.rejectProposal(cfg, "nope", "r")).toThrow("No proposal or candidate matches");
  });

  test("a note written by accepting a proposal keeps the proposal's prompt as its trigger", async () => {
    // The session went on after the rule was given, and the note was written long after both.
    appendFileSync(join(fx.claudeHome, "history.jsonl"), JSON.stringify({ display: "thanks, now rename the helper", timestamp: +new Date("2026-11-21T08:00:00.000Z"), project: fx.repo, sessionId: "sess-a" }) + "\n");
    await api.scan(cfg, { now: NOW });
    const n = api.noteInfo(cfg, "feedback_importer_retry_once.md", { project: PROJECT, now: NOW })!;
    expect(n.provenance.trigger).toEqual({ ts: "2026-11-20T11:00:00.000Z", text: RULE });
    // A note a session wrote itself still takes the last ask before its write.
    expect(api.noteInfo(cfg, "reference_cache_key.md", { project: PROJECT, now: NOW })!.provenance.trigger!.text).toBe("from now on always check the cache key before blaming the test");
  });

  test("an investigation that ended on a correction is one candidate, not two", async () => {
    const ask = "no, that is the wrong table: where are the rejected rows written";
    session("sess-dig-4", ask, 50, 0);
    appendFileSync(join(fx.claudeHome, "history.jsonl"), JSON.stringify({ display: ask, timestamp: Date.UTC(2026, 11, 2, 10, 0), project: fx.repo, sessionId: "sess-dig-4" }) + "\n");
    await api.scan(cfg, { now: NOW });
    const mine = candidates().filter((c) => c.session === "sess-dig-4");
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ kind: "investigation", also: ["correction"], calls: { looked: 50, changed: 0 } });
    // Without the investigation the prompt would stand as a correction of its own.
    expect(api.unsavedLessons(cfg, { now: NOW, sinceDays: 60 }).some((u) => u.session === "sess-dig-4" && u.kind === "correction")).toBe(true);
    api.rejectProposal(cfg, mine[0]!.id, "a question, not a finding", { now: NOW });
    expect(candidates()).toEqual([]);
  });
});

describe("claims other sources can contradict: symbols, tool options, tickets", () => {
  const at = (file: string) => join(fx.memory, file);
  const note = (name: string, type: string, body: string) => `---\nname: ${name}\ndescription: ${name} for the checks on trial\nmetadata:\n  type: ${type}\n---\n\n${body}\n`;
  const of = (check: string, file: string) => findings(check).find((f) => f.file === file);
  const help = join(fx.home, "acme-help.txt");
  const tracker = join(fx.home, "tracker.sh");
  const calls = () => (existsSync(`${tracker}.calls`) ? readFileSync(`${tracker}.calls`, "utf8").trim().split("\n") : []);
  const machine = { ...cfg, toolHelp: { acme: `cat ${help}` }, ticketCommand: `sh ${tracker} {id}` };

  beforeAll(() => {
    writeFileSync(join(fx.repo, "src/queue.ts"), Array.from({ length: 30 }, (_, i) => `export const line${i + 1} = ${i + 1};`).join("\n") + "\n");
    writeFileSync(join(fx.repo, "src/limits.ts"), "export const retryLimit = 5;\n");
    writeFileSync(help, "Usage: acme test [options]\n  --watch          rerun on change\n  --new-name <n>   name the run\n  --[no-]color     colour the output\n  --shard=<i/n>    run one shard\n");
    writeFileSync(tracker, `echo "$1" >> "$0.calls"\ncase "$1" in\n  ACME-77) echo "Done";;\n  ACME-90) echo "In Progress"; echo "assigned";;\n  *) exit 1;;\nesac\n`);
    writeAged(at("reference_symbols.md"), note("symbols", "reference", [
      "`retryLimit` is in `src/queue.ts`, read by the worker.",
      "The gate is read at `src/queue.ts:41`, and `src/queue.ts:12` sets the default.",
      "`here` in `src/here.ts` still holds.",
      "`oldHelper` in `src/queue.ts` was removed in the cleanup.",
      "`Queue.vanished()` lives in `src/queue.ts`.",
    ].join("\n")));
    writeAged(at("reference_tool.md"), note("tool", "reference", [
      "Run `acme test --watch --old-name nightly | tee --append out.log` to see it.",
      "Pass `--shard` to acme for big suites, and `--no-color` in CI.",
      "`other --strange` belongs to another tool.",
      "For acme, `--renamed-flag` was renamed last spring.",
      "```",
      "acme test --dry-run",
      "```",
    ].join("\n")));
    writeAged(at("project_blocked.md"), note("blocked", "project", "The rollout is blocked on ACME-77.\nACME-90 is still open.\nACME-42 was mentioned once.\nACME-77 again, with no claim."));
  });

  test("names and line numbers are read out of a note, and what the note calls renamed is skipped", () => {
    const refs = extractCodeRefs("`Queue.retryLimit()` in `src/queue.ts:12`.\n`src/limits.ts` exports `maxJobs`.\n`config.json` in `src/app/` and `ab` in `src/x.ts` are not symbols.\nSee `src/queue.ts:41-60` and `src/my-queue.ts:7:60`.\n`gone` in `src/x.ts` was renamed.");
    expect(refs.symbols).toEqual([{ symbol: "retryLimit", path: "src/queue.ts" }, { symbol: "maxJobs", path: "src/limits.ts" }]);
    expect(refs.lines).toEqual([{ path: "src/queue.ts", line: 12 }, { path: "src/queue.ts", line: 60 }, { path: "src/my-queue.ts", line: 7 }]);
  });

  test("a name that left its file is moved when the code has it elsewhere, gone otherwise; a line past the end is gone", async () => {
    await api.scan(cfg, { now: NOW });
    const moved = of("stale.symbol-moved", "reference_symbols.md")!;
    expect(moved.detail).toBe("`retryLimit` is no longer in src/queue.ts and now occurs in src/limits.ts");
    const gone = of("stale.symbol-gone", "reference_symbols.md")!;
    expect(gone.detail).toBe("`vanished` is no longer in src/queue.ts, nor anywhere else in the code; cites line 41 of src/queue.ts, which now has 30 lines");
    // No other note of the fixture names a symbol that left.
    expect(files("stale.symbol-moved")).toEqual(["reference_symbols.md"]);
    expect(files("stale.symbol-gone")).toEqual(["reference_symbols.md"]);
  });

  test("in a git repo a path written from inside a module is resolved, and only tracked code counts as elsewhere", () => {
    const root = mkdtempSync(join(tmpdir(), "librarian-git-"));
    const git = (...args: string[]) => Bun.spawnSync(["git", "-C", root, "-c", "user.name=t", "-c", "user.email=t@example.invalid", "-c", "commit.gpgsign=false", ...args], { stdout: "ignore", stderr: "ignore" });
    try {
      git("init", "-q");
      mkdirSync(join(root, "packages/core/src"), { recursive: true });
      writeFileSync(join(root, "packages/core/src/queue.ts"), "export const kept = 1;\n");
      writeFileSync(join(root, "packages/core/src/limits.ts"), "export const retryLimit = 5;\n");
      git("add", "-A");
      git("commit", "-qm", "add");
      writeFileSync(join(root, "scratch.ts"), "const draftOnly = 1;\n");
      const r = checkCodeRefs(extractCodeRefs("`kept` in `src/queue.ts`. `retryLimit` in `src/queue.ts`. `draftOnly` in `core/src/queue.ts`. `x12` in `src/missing.ts`."), buildRepoIndex(root));
      expect(r).toEqual({ checked: 3, moved: [{ symbol: "retryLimit", path: "src/queue.ts", now: ["packages/core/src/limits.ts"] }], gone: [{ symbol: "draftOnly", path: "core/src/queue.ts" }], pastEnd: [] });
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("an option a note quotes for a configured tool is checked against the tool's help", async () => {
    expect([...listedOptions(readFileSync(help, "utf8"))].sort()).toEqual(["--color", "--new-name", "--no-color", "--shard", "--watch"]);
    expect(quotedOptions("Run `acme test --watch -v --old-name=x | tee --append log`. Use `--shard` with acme. `--lonely` names no tool.", ["acme"])).toEqual([{ tool: "acme", option: "--watch" }, { tool: "acme", option: "--old-name" }, { tool: "acme", option: "--shard" }]);
    // Without the config key nothing is run and nothing is said.
    expect(files("stale.tool-option")).toEqual([]);
    await api.scan(machine, { now: NOW });
    expect(findings("stale.tool-option").map((f) => [f.file, f.detail])).toEqual([["reference_tool.md", "quotes `--old-name` for acme, `--dry-run` for acme, which the tool's help does not list"]]);
  });

  test("a scheduled scan runs no help command and uses the text it remembers", async () => {
    writeFileSync(help, "Usage: acme test\n  --watch --shard --[no-]color\n  --old-name\n  --dry-run\n");
    await api.scan(machine, { now: NOW, scheduled: true });
    expect(files("stale.tool-option")).toEqual(["reference_tool.md"]);
    await api.scan(machine, { now: NOW });
    expect(files("stale.tool-option")).toEqual([]);
  });

  test("ticket states are looked up only on request, a closed one is asked about once, and open work on it is flagged", async () => {
    expect(calls()).toEqual([]);
    expect(files("stale.ticket-state")).toEqual([]);
    await expect(api.scan(cfg, { now: NOW, tickets: true })).rejects.toThrow("No ticket lookup is configured");
    await expect(api.scan(machine, { now: NOW, tickets: true, scheduled: true })).rejects.toThrow("A scheduled scan stays offline: leave out the ticket lookup.");

    await api.scan(machine, { now: NOW, tickets: true });
    expect([...new Set(calls())].sort()).toEqual(["ACME-42", "ACME-77", "ACME-90"]);
    expect(findings("stale.ticket-state").map((f) => [f.file, f.detail])).toEqual([["project_blocked.md", 'says "blocked on" of ACME-77, which the tracker reports as "Done"']]);
    expect(api.status(cfg, NOW).ticketStatesAsOf).toBe(NOW.toISOString());

    // The next lookup leaves the closed ticket alone; a scan without the lookup runs nothing and keeps the finding.
    const before = calls().length;
    await api.scan(machine, { now: NOW, tickets: true });
    expect(calls().slice(before).sort()).toEqual(["ACME-42", "ACME-90"]);
    await api.scan(machine, { now: NOW });
    expect(calls()).toHaveLength(before + 2);
    expect(files("stale.ticket-state")).toEqual(["project_blocked.md"]);
    expect(api.readScanLog(cfg).slice(-2).map((e) => e.tickets)).toEqual([true, undefined]);
  });

  test("a check on trial is reported, not scored, and is no caution in recall", () => {
    for (const check of ["stale.symbol-moved", "stale.symbol-gone", "stale.ticket-state"]) expect(findings(check).map((f) => f.severity)).toEqual(["info"]);
    expect([...ON_TRIAL].filter((c) => c in effectiveWeights(cfg))).toEqual([]);
    const listed = api.queue(cfg, { project: PROJECT, check: "stale.symbol", now: NOW });
    expect(listed.map((i) => i.file)).toEqual(["reference_symbols.md"]);
    // The note is new and has nothing else against it: the findings on trial add nothing to its score.
    expect(listed[0]!.score).toBe(api.queue(cfg, { project: PROJECT, minScore: 0, top: 100, now: NOW }).find((i) => i.file === "reference_tool.md")!.score);
    expect(api.recall(cfg, "retryLimit worker", { project: PROJECT, now: NOW }).find((h) => h.file === "reference_symbols.md")!.cautions).toEqual([]);
  });
});

describe("memory held by another harness is read and never written", () => {
  const dir = join(fx.home, ".codex");
  const store = join(dir, "memories_1.sqlite");
  const make = (schema: string, fill?: (db: Database) => void) => {
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    const db = new Database(store);
    db.run(schema);
    fill?.(db);
    db.close();
  };

  test("its notes are found by recall, marked with their source, and the store's files are untouched", async () => {
    make("CREATE TABLE stage1_outputs (thread_id TEXT PRIMARY KEY, source_updated_at INTEGER NOT NULL, raw_memory TEXT NOT NULL, rollout_summary TEXT NOT NULL, rollout_slug TEXT, generated_at INTEGER NOT NULL)", (db) => {
      const add = db.prepare("INSERT INTO stage1_outputs VALUES (?,?,?,?,?,?)");
      add.run("thread-1", 0, "The zeppelin deploy needs the harbor token refreshed first.", "# Zeppelin deploy\nRefresh the harbor token before a zeppelin deploy.", "zeppelin-deploy", Math.floor(+NOW / 1000) - 4 * 86_400);
      add.run("thread-2", 0, "The old gondola route was retired.", "Gondola route notes.", null, Math.floor(+NOW / 1000) - 400 * 86_400);
    });
    const [bytes, listing] = [readFileSync(store), readdirSync(dir)];
    const res = await api.scan(cfg, { now: NOW });
    expect(res.stores).toEqual([{ store: "codex", read: true, notes: 2, why: undefined }]);
    expect(readFileSync(store).equals(bytes)).toBe(true);
    expect(readdirSync(dir)).toEqual(listing);

    const hits = api.recall(cfg, "zeppelin harbor token", { now: NOW });
    expect(hits.filter((h) => h.source)).toMatchObject([{ source: "codex", project: "store:codex", file: "zeppelin-deploy", description: "Zeppelin deploy", ageDays: 4, grade: "-", cautions: [expect.stringContaining("held by codex")] }]);
    // An old one says so; a note of this harness never carries a source.
    expect(api.recall(cfg, "gondola route", { now: NOW }).find((h) => h.source)!.cautions[1]).toContain("past the review age");
    expect(api.recall(cfg, "cache key", { project: PROJECT, now: NOW }).filter((h) => h.source)).toEqual([]);
    expect(api.status(cfg, NOW).stores).toMatchObject([{ store: "codex", read: true, notes: 2, pastReview: 1 }]);
    expect(inventory(cfg).find((s) => s.what === "Codex memories (SQLite)")!.note).toContain("read by `scan`, read-only: 2 memories");
    const report = readFileSync(join(writeReports(cfg, NOW).dir, "audit.md"), "utf8");
    expect(report).toContain("## Memory held by other harnesses");
    expect(report).toMatch(/\| codex \| \S+memories_1\.sqlite \| yes \| 2 \| 1 \| 2026-11-30 \|/);
  });

  test("a store in a format the kit does not know is listed as not read, and nothing fails", async () => {
    make("CREATE TABLE something_else (id TEXT)");
    const res = await api.scan(cfg, { now: NOW });
    expect(res.stores).toEqual([{ store: "codex", read: false, notes: 0, why: "format not recognised" }]);
    expect(inventory(cfg).find((s) => s.what === "Codex memories (SQLite)")!.note).toBe("not read: format not recognised");
    expect(api.recall(cfg, "zeppelin harbor token", { now: NOW }).filter((h) => h.source)).toEqual([]);
    writeFileSync(store, "not a database at all");
    expect((await api.scan(cfg, { now: NOW })).stores![0]).toMatchObject({ read: false, notes: 0 });
    rmSync(dir, { recursive: true, force: true });
    expect((await api.scan(cfg, { now: NOW })).stores).toEqual([]);
  });
});

describe("the draft check and a very long note", () => {
  const project = "-fixture-long";
  const memory = join(fx.claudeHome, "projects", project, "memory");
  const short = "The paste helper lives in the tools folder. Its hotkey pastes the next value of a copied list. Blank lines are skipped and the queue empties after the last value.";
  beforeAll(async () => {
    mkdirSync(memory, { recursive: true });
    // A running log that touches every subject: it uses the words of almost any short note, and is about none of them.
    const filler = Array.from({ length: 900 }, (_, i) => `Entry ${i}: topic${i} widget${i} step${i} result${i} owner${i}.`).join(" ");
    writeAged(join(memory, "project_running_log.md"), `---\nname: running-log\ndescription: Running log of everything\nmetadata:\n  type: project\n---\n\n${filler} ${short} The helper was mentioned once in passing.\n`);
    writeAged(join(memory, "reference_neighbour.md"), "---\nname: neighbour\ndescription: Where the clipboard tools are listed\nmetadata:\n  type: reference\n---\n\nClipboard tools are listed in the tools index.\n");
    writeAged(join(memory, "MEMORY.md"), "- [log](project_running_log.md), [neighbour](reference_neighbour.md)\n");
    await api.scan({ ...cfg, projects: { ...cfg.projects, [project]: {} } }, { projects: [project], now: NOW, transcripts: false });
  });

  test("a note that uses a short draft's words only because it is long does not cover it", () => {
    const res = api.checkDraft(cfg, short, { project, now: NOW });
    const log = res.related.find((r) => r.file === "project_running_log.md")!;
    expect(log.wording).toBeGreaterThanOrEqual(0.75);
    expect(log.focus).toBeLessThan(0.1);
    expect(res).toMatchObject({ verdict: "clear", existing: [] });
  });
  test("the same words in a note of the draft's own size do cover it", () => {
    writeAged(join(memory, "reference_paste_helper.md"), `---\nname: paste-helper\ndescription: The paste helper\nmetadata:\n  type: reference\n---\n\n${short}\n`);
    return api.scan({ ...cfg, projects: { ...cfg.projects, [project]: {} } }, { projects: [project], now: NOW, transcripts: false }).then(() => {
      const res = api.checkDraft(cfg, short + " Its repo has no remote.", { project, now: NOW });
      expect(res).toMatchObject({ verdict: "update-existing", existing: ["reference_paste_helper.md"] });
      expect(res.related.find((r) => r.file === "reference_paste_helper.md")!.focus).toBeGreaterThanOrEqual(0.25);
    });
  });
  test("a note the draft links to is listed with that reason, and the link alone decides nothing", () => {
    const res = api.checkDraft(cfg, "Zebra crossings xylophone quartz. Related: [[neighbour]].", { project, now: NOW });
    expect(res.related.find((r) => r.file === "reference_neighbour.md")!.why).toContain("the draft links to it");
    expect(res.verdict).toBe("clear");
  });
});

describe("documentation stays in step with the code", () => {
  const kit = join(import.meta.dir, "..");
  const read = (p: string) => readFileSync(join(kit, p), "utf8");

  test("every command has a section in the command reference", () => {
    const commands = [...read("src/cli.ts").matchAll(/^    case "([a-z]+)":/gm)].map((m) => m[1]!);
    expect(commands.length).toBeGreaterThan(15);
    const doc = read("docs/cli.md");
    expect(commands.filter((c) => !doc.includes(`\n### ${c}\n`))).toEqual([]);
  });
  test("every MCP tool has a section in the MCP reference", () => {
    const tools = [...read("src/mcp.ts").matchAll(/registerTool\(\s*"([a-z_]+)"/g)].map((m) => m[1]!);
    expect(tools).toHaveLength(5);
    const doc = read("docs/mcp.md");
    expect(tools.filter((t) => !doc.includes(`\n## ${t}\n`))).toEqual([]);
  });
  test("every finding a check can emit is explained", () => {
    const checks = [...new Set([...read("src/checks.ts").matchAll(/"((?:stale|structure|duplicate|contradiction)\.[a-z-]+)"/g)].map((m) => m[1]!))];
    expect(checks.length).toBeGreaterThan(15);
    const doc = read("docs/concepts.md");
    expect(checks.filter((c) => !doc.includes(`\`${c}\``))).toEqual([]);
  });
  test("every config key and environment variable is documented", () => {
    const doc = read("docs/configuration.md");
    const keys = Object.keys(cfg).filter((k) => !doc.includes(`\`${k}\``));
    expect(keys).toEqual([]);
    const env = [...new Set([...(read("src/config.ts") + read("src/util.ts")).matchAll(/AGENT_LIBRARIAN_[A-Z_]+/g)].map((m) => m[0]))];
    expect(env.filter((e) => !doc.includes(e))).toEqual([]);
  });
  test("every function the API page names exists", () => {
    const named = [...read("docs/api.md").matchAll(/^\| `(?:await )?([A-Za-z]+)\(/gm)].map((m) => m[1]!);
    expect(named.length).toBeGreaterThan(15);
    expect(named.filter((n) => typeof (api as Record<string, unknown>)[n] !== "function")).toEqual([]);
  });
  test("every error message a user can see has an entry in troubleshooting", () => {
    const src = ["src/api.ts", "src/config.ts", "src/librarian.ts", "src/reflect.ts", "src/scan.ts", "src/schedule.ts"].map(read).join("\n");
    // The fixed opening words of each message, up to the first interpolation or the end.
    const openings = [...src.matchAll(/throw new Error\(\s*[`'"]((?:\\.|[^`'"$\\])+)/g)].map((m) => m[1]!.replace(/\\(.)/g, "$1").trim()).filter((o) => o.length >= 12);
    expect(openings.length).toBeGreaterThan(6);
    const doc = read("docs/troubleshooting.md").replaceAll("\\`", "`");
    expect(openings.filter((o) => !doc.includes(o))).toEqual([]);
  });
  test("the kit names nobody: no file carries this machine's user name", () => {
    const user = (process.env.USER ?? "").trim();
    if (user.length < 5) return;
    const offenders: string[] = [];
    const walkDir = (dir: string) => {
      for (const name of readdirSync(join(kit, dir))) {
        if (["node_modules", ".git", "bun.lock"].includes(name)) continue;
        const rel = dir ? `${dir}/${name}` : name;
        if (statSync(join(kit, rel)).isDirectory()) walkDir(rel);
        else if (/\.(md|ts|json|yaml)$/.test(name) && read(rel).toLowerCase().includes(user.toLowerCase())) offenders.push(rel);
      }
    };
    walkDir("");
    expect(offenders).toEqual([]);
  });
});
