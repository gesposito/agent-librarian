/**
 * The write-time hook: what the harness is told when a session writes a memory note. It advises and
 * never decides. The script in bin/ is a shell around `memoryWriteAdvice`, so the logic can be tested.
 */
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { join, resolve, sep } from "node:path";
import { checkDraft, NotScanned, type DraftCheck } from "./api.ts";
import { ensureDataDir, projectsDir, type Config } from "./config.ts";
import { parseFrontmatter } from "./frontmatter.ts";
import { FLAG_LINE } from "./librarian.ts";
import { HOME } from "./util.ts";

/** The fields of the harness's PreToolUse input that the hook reads. Everything else is ignored. */
export type HookInput = {
  tool_name?: unknown;
  tool_input?: { file_path?: unknown; content?: unknown; old_string?: unknown; new_string?: unknown; replace_all?: unknown };
};

export type HookVerdict = DraftCheck["verdict"] | "no-index" | "skipped";

export type HookResult = {
  verdict: HookVerdict;
  /** Set when the write is to a file in a memory folder: only those firings are logged. */
  project?: string;
  file?: string;
  tool?: string;
  /** For "skipped": why the check did not run. */
  why?: string;
  /** The notes the advice names. */
  notes: string[];
  /** What the agent is told. Absent when there is nothing to say. */
  context?: string;
};

const skipped = (why: string, at: Partial<HookResult> = {}): HookResult => ({ verdict: "skipped", why, notes: [], ...at });

/** Lines of `text`, without flag lines and blank lines: what a flag-only change leaves untouched. */
const withoutFlags = (text: string): string => text.split("\n").filter((l) => l.trim() && !FLAG_LINE.test(l)).join("\n");

export function memoryWriteAdvice(cfg: Config, input: HookInput, now = new Date()): HookResult {
  const tool = typeof input?.tool_name === "string" ? input.tool_name : "";
  const ti = input?.tool_input;
  if ((tool !== "Write" && tool !== "Edit") || typeof ti?.file_path !== "string") return skipped("not a file write");
  const path = resolve(ti.file_path);
  const root = projectsDir(cfg) + sep;
  if (!path.startsWith(root)) return skipped("outside the memory folders");
  // <projects>/<project>/memory/<file>.md, and nothing deeper.
  const parts = path.slice(root.length).split(sep);
  if (parts.length !== 3 || parts[1] !== "memory" || !parts[2]!.endsWith(".md")) return skipped("outside the memory folders");
  const [project, , file] = parts as [string, string, string];
  const at = { project, file, tool };
  if (file === "MEMORY.md" || /^index[_-]/i.test(file)) return skipped("an index, not a note", at);

  const before = existsSync(path) ? readFileSync(path, "utf8") : undefined;
  let after: string;
  if (tool === "Write") {
    if (typeof ti.content !== "string") return skipped("no content", at);
    after = ti.content;
  } else {
    if (before === undefined || typeof ti.old_string !== "string" || typeof ti.new_string !== "string") return skipped("an edit of a file that cannot be read", at);
    if (!ti.old_string || !before.includes(ti.old_string)) return skipped("the edit does not apply to the file as it is", at);
    // A function as the replacement keeps "$" in the new text literal.
    after = ti.replace_all ? before.split(ti.old_string).join(ti.new_string) : before.replace(ti.old_string, () => ti.new_string as string);
  }
  if (before !== undefined && withoutFlags(before) === withoutFlags(after)) return skipped("only flag lines changed", at);

  const fm = parseFrontmatter(after);
  const said = (v: unknown) => (typeof v === "string" ? v : "");
  const draft = `${said(fm.data.name)} ${said(fm.data.description)}\n${fm.body}`.trim();
  if (!draft) return skipped("no text", at);

  let check: DraftCheck;
  try {
    check = checkDraft(cfg, draft, { project, exclude: before === undefined ? undefined : file, now });
  } catch (e) {
    if (!(e instanceof NotScanned)) throw e;
    return { verdict: "no-index", notes: [], ...at, context: `librarian: ${file} was not checked against the notes on file, because this machine has no index yet. Run \`librarian scan\`, then \`librarian check ${file}\` in the memory folder.` };
  }
  if (check.verdict === "clear") return { verdict: "clear", notes: [], ...at };

  const strong = check.related.filter((r) => r.why.some((w) => w.startsWith("also about")) || r.wording >= 0.5).slice(0, 4);
  const lines = strong.map((r) => {
    const flags = r.flags.length ? `; flagged ${r.flags.map((f) => f.split(":")[0]).join(", ")}` : "";
    return `- ${r.file} (${r.ageDays} days old, grade ${r.grade}${flags}): ${r.description ?? r.name ?? ""} [${r.why.join("; ")}]`;
  });
  const head =
    check.verdict === "update-existing"
      ? `librarian: a note on the subject of ${file} ${before === undefined ? "was already on file" : "is also on file"}. The write was not blocked.`
      : `librarian: notes on file may cover or contradict ${file}. The write was not blocked.`;
  const next =
    check.verdict === "update-existing"
      ? `Keep one note on the subject: put what is new into the older note${before === undefined ? " and remove the one just written" : ""}, or say in each how they differ. If they disagree, do not let both stand unmarked: fix the one that is wrong and say what changed and why, or run \`librarian decide <a.md> contradiction --with <b.md> --reason "…"\`.`
      : "Read them. If one covers the same subject, fold the new text into it. If one disagrees, fix the wrong one and say what changed and why, or flag the contradiction on both.";
  return { verdict: check.verdict, notes: strong.map((r) => r.file), ...at, context: [head, ...lines, next].join("\n") };
}

/** What the script prints for the harness: the advice as added context, and no permission decision. */
export function hookOutput(r: HookResult): string | undefined {
  if (!r.context) return undefined;
  return JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", additionalContext: r.context.slice(0, 9_000) } });
}

export type HookLogEntry = { ts: string; project: string; file: string; tool: string; verdict: HookVerdict; why?: string; notes: string[]; ms: number };

/** Record a firing on a file in a memory folder. The note's text is never logged. */
export function logFiring(cfg: Config, r: HookResult, ms: number, now = new Date()): void {
  if (!r.project || !r.file) return;
  const e: HookLogEntry = { ts: now.toISOString(), project: r.project, file: r.file, tool: r.tool ?? "", verdict: r.verdict, why: r.why, notes: r.notes, ms: Math.round(ms) };
  appendFileSync(join(ensureDataDir(cfg), "hook.jsonl"), JSON.stringify(e) + "\n");
}

export function readHookLog(cfg: Config): HookLogEntry[] {
  const p = join(cfg.dataDir, "hook.jsonl");
  if (!existsSync(p)) return [];
  return readFileSync(p, "utf8").split("\n").filter((l) => l.trim()).flatMap((l) => {
    try {
      return [JSON.parse(l) as HookLogEntry];
    } catch {
      return [];
    }
  });
}

/**
 * The entries to add under "hooks" in the harness settings. Two handlers, because a filter names one tool;
 * each is limited to files in a memory folder, so the script is not started for any other write.
 */
export function hookConfig(cfg: Config, opts: { bun?: string; kit?: string } = {}) {
  const quote = (s: string) => (/^[\w@%+=:,./-]+$/.test(s) ? s : `"${s.replace(/(["\\$`])/g, "\\$1")}"`);
  const script = join(opts.kit ?? resolve(import.meta.dir, ".."), "bin", "hook-memory-write.ts");
  const command = `${quote(opts.bun ?? process.execPath)} run ${quote(script)}`;
  const home = HOME.endsWith(sep) ? HOME : HOME + sep;
  // In a permission rule "~/" is the home folder and "//" starts an absolute path.
  const folder = cfg.claudeHome.startsWith(home) ? `~/${cfg.claudeHome.slice(home.length)}` : `/${cfg.claudeHome}`;
  const files = `${folder.split(sep).join("/")}/projects/*/memory/*.md`;
  return {
    PreToolUse: [{ matcher: "Write|Edit", hooks: ["Write", "Edit"].map((tool) => ({ type: "command", if: `${tool}(${files})`, command, timeout: 10 })) }],
  };
}
