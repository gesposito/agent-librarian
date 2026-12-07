import { appendFileSync, copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Finding } from "./checks.ts";
import { ensureDataDir, memoryDir, type Config } from "./config.ts";
import { parseFrontmatter } from "./frontmatter.ts";
import type { Note } from "./memory.ts";
import type { Provenance } from "./provenance.ts";
import { openStore } from "./store.ts";
import { fmtBytes, isoDay, listDir, sha, tildify } from "./util.ts";

// ------------------------------------------------------------------------------------------------
// Review queue: which notes the librarian should read first, and what to consider doing with each.
// ------------------------------------------------------------------------------------------------

/** What each check adds to a note's score before any reader has ruled on its nominations. Set by judgment. */
export const FIXED_WEIGHTS: Record<string, number> = {
  "stale.missing-path": 3,
  "stale.work-landed": 3,
  "stale.worktree-gone": 2,
  "duplicate.near": 3,
  "stale.age": 2,
  "stale.volatile-language": 2,
  "stale.pr-state": 2,
  "structure.orphan": 2,
  "contradiction.candidate": 2,
  "structure.no-frontmatter": 2,
  "contradiction.self-correction": 1,
  "structure.oversized": 1,
  "stale.missing-evidence": 1,
  "structure.dangling-link": 1,
  "structure.link-to-archived": 1,
  "structure.name-collision": 1,
  "structure.no-description": 1,
};

export type Suggestion = "merge" | "distill-or-archive" | "verify-against-code" | "compare" | "link-or-archive" | "refresh" | "split" | "keep";

export function scoreNote(note: Note, findings: Finding[], prov: Provenance, now = new Date(), weights: Record<string, number> = FIXED_WEIGHTS): { score: number; action: Suggestion } {
  const has = (check: string) => findings.some((f) => f.check === check);
  let score = 0;
  // An "info" finding is context for the reader, not a reason to queue the note.
  for (const check of new Set(findings.filter((f) => f.severity !== "info" || f.check === "structure.oversized").map((f) => f.check))) score += weights[check] ?? 0;
  if (findings.some((f) => f.check === "stale.missing-path" && f.severity === "high")) score += 2;
  score += { A: 0, B: 0, C: 1, D: 2 }[prov.grade];
  // Measured weights are fractions; one decimal is all the ranking needs.
  score = Math.round(score * 10) / 10;
  // A note touched this week is in someone's hands: leave it to them, whatever the checks say.
  const fresh = +now - +new Date(note.modified && note.modified > note.mtime ? note.modified : note.mtime) < 7 * 86_400_000;

  let action: Suggestion = "keep";
  if (has("duplicate.near")) action = "merge";
  else if (note.type === "project" && (has("stale.work-landed") || has("stale.worktree-gone") || (has("stale.age") && has("stale.volatile-language")))) action = "distill-or-archive";
  else if (has("stale.missing-path")) action = "verify-against-code";
  else if (has("contradiction.candidate")) action = "compare";
  else if (has("structure.orphan")) action = "link-or-archive";
  else if (has("stale.age") || has("stale.volatile-language") || has("stale.pr-state")) action = "refresh";
  else if (has("structure.oversized")) action = "split";
  if (fresh && action !== "merge") return { score: Math.min(score, 3), action: "keep" };
  return { score, action };
}

// ------------------------------------------------------------------------------------------------
// Decision log: append-only. Every change the librarian makes to memory can be traced and undone.
// ------------------------------------------------------------------------------------------------

/**
 * keep, refresh and contradiction record a judgment. archive, demote, merge and distill are executed by `apply`:
 * archive moves the note out; demote only unlinks it; merge carries the lessons into another note and archives
 * this one; distill replaces a long note by its lessons, in place, and archives the full text.
 */
export type Action = "keep" | "refresh" | "merge" | "distill" | "demote" | "archive" | "contradiction";
const EXECUTED: Action[] = ["archive", "demote", "merge", "distill"];

/** One thing a reader found worth keeping. `alreadyIn` names the note that holds it already. */
export type Lesson = { text: string; alreadyIn?: string };

export type DecisionEvent = {
  event: "decide";
  id: string;
  ts: string;
  project: string;
  file: string;
  action: Action;
  reason: string;
  /** What was checked to reach the decision: a path, a PR, a query, the user's word. */
  evidence?: string;
  /** For merge, and distill into another note: the note that receives the lessons. For contradiction: the other note. */
  other?: string;
  /** What survives a merge or a distill. Written by the reader, never by code. */
  lessons?: Lesson[];
  /** For distill: the one-line description the short note should carry, replacing the one written for the long version. */
  description?: string;
  /** For refresh: the claims that no longer hold, in the reader's words. */
  staleClaims?: string[];
  confidence?: "high" | "medium" | "low";
  /** The checks that had fired on the note when it was ruled on. Absent on decisions logged before this was recorded. */
  checks?: string[];
  /** Of those, the ones the reader found wrong on this note. A distill can follow an age finding and overrule a path finding. */
  falseAlarms?: string[];
  by: string;
};

/** `accept` and `reject` close a proposal of the reflection pass. `backfill` completes an older decision with the checks a report of its day shows; the decision's own line is never rewritten. */
export type ApplyEvent = {
  event: "apply" | "restore" | "flag" | "unflag" | "relink" | "backfill" | "accept" | "reject";
  id: string;
  ts: string;
  project: string;
  file: string;
  decision?: string;
  detail: Record<string, unknown>;
};

export type LedgerEvent = DecisionEvent | ApplyEvent;

const ledgerPath = (cfg: Config): string => join(ensureDataDir(cfg), "decisions.jsonl");

export function readLedger(cfg: Config): LedgerEvent[] {
  const p = ledgerPath(cfg);
  if (!existsSync(p)) return [];
  return readFileSync(p, "utf8")
    .split("\n")
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l) as LedgerEvent);
}

function append(cfg: Config, e: LedgerEvent): void {
  appendFileSync(ledgerPath(cfg), JSON.stringify(e) + "\n");
}

/** For the other parts of the kit that change memory and must leave a record: the reflection pass. */
export const appendLedger = append;

const newId = (seed: string): string => sha(`${seed}|${Date.now()}|${Math.random()}`);

export function decide(cfg: Config, d: Omit<DecisionEvent, "event" | "id" | "ts"> & { now?: Date }): DecisionEvent {
  const { now, ...rest } = d;
  if (!rest.reason?.trim()) throw new Error("A decision needs a reason: it is the provenance of the change.");
  if ((rest.action === "merge" || rest.action === "contradiction") && !rest.other) {
    throw new Error(`"${rest.action}" needs the other note (--into or --with).`);
  }
  rest.lessons = (rest.lessons ?? []).map((l) => ({ text: l.text.replace(/\s+/g, " ").trim(), alreadyIn: l.alreadyIn || undefined })).filter((l) => l.text);
  if (!rest.lessons.length) delete rest.lessons;
  rest.description = rest.description?.replace(/\s+/g, " ").trim() || undefined;
  if (!rest.description) delete rest.description;
  if (rest.action === "distill" && !rest.other && !rest.lessons?.some((l) => !l.alreadyIn)) {
    throw new Error('"distill" needs the lessons to keep (--lessons) or the note that already holds them (--into). With neither, it is an archive.');
  }
  const dir = memoryDir(cfg, rest.project);
  if (!existsSync(join(dir, rest.file))) throw new Error(`No such note: ${rest.file} in ${rest.project}`);
  if (rest.other && !existsSync(join(dir, rest.other))) throw new Error(`No such note: ${rest.other} in ${rest.project}`);
  if (rest.other === rest.file) throw new Error("A note cannot be merged into itself.");
  // What had nominated the note is part of the record: it is how each check's precision is measured later.
  rest.checks = rest.checks ? [...new Set(rest.checks)].sort() : firedChecks(cfg, rest.project, rest.file);
  if (!rest.checks) delete rest.checks;
  // A false alarm is a ruling on a finding the note had: a name that did not fire, a slip or a typo, is left out.
  const fired = rest.checks;
  rest.falseAlarms = [...new Set(rest.falseAlarms ?? [])].filter((c) => !fired || fired.includes(c)).sort();
  if (!rest.falseAlarms.length) delete rest.falseAlarms;
  const e: DecisionEvent = { event: "decide", id: newId(rest.file), ts: (now ?? new Date()).toISOString(), ...rest };
  append(cfg, e);
  return e;
}

/** The checks with a finding on this note in the index, or undefined when there is no index to ask. */
export function firedChecks(cfg: Config, project: string, file: string): string[] | undefined {
  if (!existsSync(join(cfg.dataDir, "index.sqlite"))) return undefined;
  const db = openStore(cfg, { readonly: true });
  try {
    return (db.query("SELECT DISTINCT check_id FROM findings WHERE project = ? AND file = ? ORDER BY check_id").all(project, file) as Array<{ check_id: string }>).map((r) => r.check_id);
  } finally {
    db.close();
  }
}

// ------------------------------------------------------------------------------------------------
// Precision: how often a reader, having read the note, agreed that a check's nomination needed action.
// ------------------------------------------------------------------------------------------------

/** A check's measured precision replaces part of its fixed weight once this many of its nominations have been ruled on. */
export const MIN_DECISIONS = 20;
/** A check a reader always overrules still counts for something: at zero it could never be seen to improve. */
export const MIN_WEIGHT = 0.5;
const MAX_WEIGHT = 3;

export type CheckPrecision = {
  check: string;
  /** Nominated notes a reader has ruled on. */
  decisions: number;
  /** Of those, the ones ruled anything other than keep, less the ones whose reader named this check a false alarm. */
  acted: number;
  /** How often a reader named this check a false alarm on a note, whatever the verdict. */
  falseAlarms: number;
  /** acted / decisions, 0 to 1. */
  precision: number;
  verdicts: Partial<Record<Action, number>>;
  fixedWeight: number;
  /** The weight the score uses: the fixed one until there are enough decisions, then half fixed, half measured. */
  weight: number;
  measured: boolean;
};

/**
 * The decisions that count as a reader's judgment, each with the checks that had fired. A ruling that was
 * replaced before `apply` ran (a distill logged again with a description, an archive taken back) is the same
 * judgment said twice, or withdrawn: only the last one counts.
 */
function judgedDecisions(events: LedgerEvent[]): Array<DecisionEvent & { checks: string[] }> {
  const applied = new Set(events.filter((e) => e.event === "apply" && e.decision).map((e) => (e as ApplyEvent).decision));
  const backfilled = new Map<string, string[]>();
  for (const e of events) if (e.event === "backfill" && e.decision && Array.isArray(e.detail.checks)) backfilled.set(e.decision, e.detail.checks as string[]);
  const out: DecisionEvent[] = [];
  const last = new Map<string, DecisionEvent>();
  for (const e of events) {
    if (e.event !== "decide") continue;
    const key = `${e.project}\n${e.file}`;
    const prev = last.get(key);
    if (prev && EXECUTED.includes(prev.action) && !applied.has(prev.id)) out.splice(out.indexOf(prev), 1);
    out.push(e);
    last.set(key, e);
  }
  return out.flatMap((e) => {
    const checks = e.checks ?? backfilled.get(e.id);
    return checks ? [{ ...e, checks }] : [];
  });
}

export function checkPrecision(cfg: Config): CheckPrecision[] {
  const by = new Map<string, CheckPrecision>();
  for (const d of judgedDecisions(readLedger(cfg))) {
    for (const check of new Set(d.checks)) {
      const fixed = FIXED_WEIGHTS[check] ?? 0;
      const p = by.get(check) ?? { check, decisions: 0, acted: 0, falseAlarms: 0, precision: 0, verdicts: {}, fixedWeight: fixed, weight: fixed, measured: false };
      p.decisions++;
      // A verdict follows the note, not each finding: the reader may act on the note and still call one check wrong.
      const wrong = d.falseAlarms?.includes(check) ?? false;
      if (wrong) p.falseAlarms++;
      if (d.action !== "keep" && !wrong) p.acted++;
      p.verdicts[d.action] = (p.verdicts[d.action] ?? 0) + 1;
      by.set(check, p);
    }
  }
  for (const p of by.values()) {
    p.precision = p.acted / p.decisions;
    // A check with no fixed weight is on trial: it is reported, and counts only once code gives it a weight.
    p.measured = p.decisions >= MIN_DECISIONS && p.fixedWeight > 0;
    if (p.measured) p.weight = Math.max(MIN_WEIGHT, Math.round(((p.fixedWeight + MAX_WEIGHT * p.precision) / 2) * 10) / 10);
  }
  return [...by.values()].sort((a, b) => b.decisions - a.decisions || a.check.localeCompare(b.check));
}

/** The weight of every check as the score should use it today. */
export function effectiveWeights(cfg: Config): Record<string, number> {
  const out = { ...FIXED_WEIGHTS };
  for (const p of checkPrecision(cfg)) if (p.measured) out[p.check] = p.weight;
  return out;
}

export type Backfill = { recorded: Array<{ decision: string; file: string; date: string; checks: string[]; source: string }>; unresolved: Array<{ decision: string; file: string; date: string }> };

/**
 * Decisions logged before checks were stored: take them from the reading list a report of that day wrote
 * (`reports/<date>/queue.jsonl`, the latest one not after the decision). A note that list does not hold had
 * nothing counting against it. A decision with no such report is left as it is and reported.
 */
export function backfillChecks(cfg: Config, opts: { dryRun?: boolean; now?: Date } = {}): Backfill {
  const events = readLedger(cfg);
  const done = new Set(events.filter((e) => e.event === "backfill").map((e) => (e as ApplyEvent).decision));
  const reportsDir = join(cfg.dataDir, "reports");
  const days = listDir(reportsDir).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && existsSync(join(reportsDir, d, "queue.jsonl"))).sort();
  const lists = new Map<string, Map<string, string[]>>();
  const listOf = (day: string) => {
    let m = lists.get(day);
    if (m) return m;
    m = new Map();
    for (const line of readFileSync(join(reportsDir, day, "queue.jsonl"), "utf8").split("\n")) {
      if (!line.trim()) continue;
      try {
        const o = JSON.parse(line);
        m.set(`${o.project}\n${o.file}`, [...new Set((o.findings ?? []).map((f: { check: string }) => f.check))].sort() as string[]);
      } catch {
        // a damaged line holds nothing to take
      }
    }
    lists.set(day, m);
    return m;
  };
  const out: Backfill = { recorded: [], unresolved: [] };
  for (const e of events) {
    if (e.event !== "decide" || e.checks || done.has(e.id)) continue;
    const date = e.ts.slice(0, 10);
    const day = days.filter((d) => d <= date).pop();
    if (!day) {
      out.unresolved.push({ decision: e.id, file: e.file, date });
      continue;
    }
    const checks = listOf(day).get(`${e.project}\n${e.file}`) ?? [];
    const source = `reports/${day}/queue.jsonl`;
    out.recorded.push({ decision: e.id, file: e.file, date, checks, source });
    if (!opts.dryRun) append(cfg, { event: "backfill", id: newId(e.id), ts: (opts.now ?? new Date()).toISOString(), project: e.project, file: e.file, decision: e.id, detail: { checks, source } });
  }
  return out;
}

/** Decisions `apply` has yet to execute. A later decision on the same note replaces an earlier one. */
export function pendingDecisions(cfg: Config, project?: string): DecisionEvent[] {
  const events = readLedger(cfg);
  const applied = new Set(events.filter((e) => e.event === "apply" && e.decision).map((e) => (e as ApplyEvent).decision));
  const latest = new Map<string, DecisionEvent>();
  for (const e of events) if (e.event === "decide" && (!project || e.project === project)) latest.set(`${e.project}\n${e.file}`, e);
  return [...latest.values()].filter((e) => EXECUTED.includes(e.action) && !applied.has(e.id));
}

// ------------------------------------------------------------------------------------------------
// Index editing: take a note's entry out of MEMORY.md and the sub-indexes without disturbing the rest.
// ------------------------------------------------------------------------------------------------

const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function removeIndexEntries(text: string, file: string): { text: string; removed: string[] } {
  const link = `\\[(?:[^\\[\\]]|\\[[^\\[\\]]*\\])*\\]\\((?:\\.\\/)?${escapeRe(file)}(?:#[^)]*)?\\)`;
  const one = new RegExp(link);
  const removed: string[] = [];
  const out: string[] = [];
  for (const line of text.split("\n")) {
    if (!one.test(line)) {
      out.push(line);
      continue;
    }
    // A list item that is only this link, with or without a trailing description, goes whole.
    if (new RegExp(`^\\s*[-*]\\s*${link}(?:\\s*(?:[—–:-]|\\().*)?\\s*$`).test(line)) {
      removed.push(line.trim());
      continue;
    }
    let next = line;
    for (;;) {
      const m = next.match(one);
      if (!m) break;
      removed.push(m[0]);
      const withLead = new RegExp(`,\\s*${link}`);
      const withTrail = new RegExp(`${link}\\s*,\\s*`);
      next = withLead.test(next) ? next.replace(withLead, "") : withTrail.test(next) ? next.replace(withTrail, "") : next.replace(one, "");
    }
    // "- Topic:" with nothing left after it is an empty heading; drop it too.
    if (/^\s*[-*]\s*[^:\[\]]{1,60}:\s*$/.test(next) || !next.trim()) continue;
    out.push(next.replace(/\s+$/, ""));
  }
  return { text: out.join("\n"), removed };
}

function atomicWrite(path: string, text: string): void {
  const tmp = `${path}.librarian-${process.pid}.tmp`;
  writeFileSync(tmp, text);
  renameSync(tmp, path);
}

/** A flag is a remark about a note, not a revision of it: the note keeps the age it had. */
function writeKeepingAge(path: string, text: string): void {
  const { atime, mtime } = statSync(path);
  atomicWrite(path, text);
  utimesSync(path, atime, mtime);
}

function unlinkFromIndexes(dir: string, file: string, dryRun: boolean): Record<string, string[]> {
  const touched: Record<string, string[]> = {};
  for (const name of listDir(dir).filter((n) => n.endsWith(".md") && n !== file)) {
    if (name !== "MEMORY.md" && !/^index[_-]/i.test(name)) continue;
    const path = join(dir, name);
    // Read at the last moment: another session may be writing the index.
    const { text, removed } = removeIndexEntries(readFileSync(path, "utf8"), file);
    if (!removed.length) continue;
    touched[name] = removed;
    if (!dryRun) atomicWrite(path, text);
  }
  return touched;
}

export function backupMemory(cfg: Config, project: string, now = new Date()): string {
  const dir = join(ensureDataDir(cfg), "backups");
  mkdirSync(dir, { recursive: true });
  const out = join(dir, `${project}-${now.toISOString().replace(/[:.]/g, "-")}.tgz`);
  const res = Bun.spawnSync(["tar", "-czf", out, "-C", dirname(memoryDir(cfg, project)), "memory"]);
  if (res.exitCode !== 0) throw new Error(`Backup failed, nothing was changed: ${res.stderr.toString()}`);
  return out;
}

export type Applied = {
  decision: DecisionEvent;
  indexes: Record<string, string[]>;
  archivedTo?: string;
  /** After a merge: other notes whose links were pointed at the surviving note, with the number of links. */
  relinked?: Record<string, number>;
  /** After an archive: other notes that still link to the note. They are not changed. */
  linkedFrom?: string[];
  /** The note that was rewritten or appended to. */
  wrote?: string;
  skipped?: string;
};
export type ApplyResult = { backup?: string; applied: Applied[] };

/** The ways another note can point at this one: a markdown link to the file, or a [[wiki link]] to its stem or its name. */
function linkForms(file: string, name?: string): { md: RegExp; wiki: RegExp } {
  const stem = file.replace(/\.md$/, "");
  const names = [...new Set([stem, name].filter((x): x is string => Boolean(x)))].map(escapeRe).join("|");
  return {
    md: new RegExp(`\\]\\((?:\\./)?${escapeRe(file)}((?:#[^)]*)?)\\)`, "g"),
    wiki: new RegExp(`\\[\\[\\s*(?:${names})\\s*((?:\\|[^\\]]*)?)\\]\\]`, "g"),
  };
}

const noteName = (path: string): string | undefined => {
  try {
    const n = parseFrontmatter(readFileSync(path, "utf8")).data.name;
    return typeof n === "string" && n ? n : undefined;
  } catch {
    return undefined;
  }
};

/** Other notes in the folder that link to `file`. */
export function inboundLinks(dir: string, file: string, name?: string): string[] {
  const { md, wiki } = linkForms(file, name);
  return listDir(dir)
    .filter((n) => n.endsWith(".md") && n !== file)
    .filter((n) => {
      const text = readFileSync(join(dir, n), "utf8");
      md.lastIndex = wiki.lastIndex = 0;
      return md.test(text) || wiki.test(text);
    });
}

/**
 * Point every link to a merged note at the note that now holds its content. Only the link target changes,
 * so the notes keep their age. Returns the notes touched and how many links each had.
 */
export function retargetLinks(dir: string, from: { file: string; name?: string }, to: { file: string; name?: string }, dryRun = false): Record<string, number> {
  const { md, wiki } = linkForms(from.file, from.name);
  const toStem = to.file.replace(/\.md$/, "");
  const touched: Record<string, number> = {};
  for (const n of inboundLinks(dir, from.file, from.name)) {
    if (n === to.file) continue;
    const path = join(dir, n);
    let count = 0;
    const text = readFileSync(path, "utf8")
      .replace(md, (_m, anchor: string) => (count++, `](${to.file}${anchor})`))
      .replace(wiki, (_m, label: string) => (count++, `[[${toStem}${label ?? ""}]]`));
    if (!count) continue;
    touched[n] = count;
    if (!dryRun) writeKeepingAge(path, text);
  }
  return touched;
}

/**
 * Point the links that still lead to a note which has left memory at another note. For cleaning up after
 * an archive, once a reader has said where those links should go.
 */
export function relinkNotes(cfg: Config, project: string, from: string, to: string, opts: { dryRun?: boolean; now?: Date } = {}): Record<string, number> {
  const dir = memoryDir(cfg, project);
  if (existsSync(join(dir, from))) throw new Error(`${from} is still in memory. Links to a live note are not redirected; merge or archive it first.`);
  if (!existsSync(join(dir, to))) throw new Error(`No such note: ${to} in ${project}`);
  const touched = retargetLinks(dir, { file: from, name: archivedNotes(cfg, project).get(from)?.name }, { file: to }, Boolean(opts.dryRun));
  if (!opts.dryRun && Object.keys(touched).length) {
    append(cfg, { event: "relink", id: newId(from), ts: (opts.now ?? new Date()).toISOString(), project, file: from, detail: { to, touched } });
  }
  return touched;
}

/** Notes the librarian moved out of a project's memory and that have not been restored, by file name. */
export function archivedNotes(cfg: Config, project: string): Map<string, { date: string; into?: string; name?: string }> {
  const events = readLedger(cfg);
  const decisions = new Map(events.filter((e): e is DecisionEvent => e.event === "decide").map((e) => [e.id, e]));
  const out = new Map<string, { date: string; into?: string; name?: string }>();
  for (const e of events) {
    if (e.project !== project) continue;
    if (e.event === "restore") out.delete(e.file);
    if (e.event !== "apply" || !e.detail.archivedTo || e.detail.wrote === e.file) continue;
    const d = e.decision ? decisions.get(e.decision) : undefined;
    out.set(e.file, { date: e.ts.slice(0, 10), into: d?.other, name: noteName(String(e.detail.archivedTo)) });
  }
  return out;
}

const bullets = (lessons: Lesson[]): string => lessons.map((l) => `- ${l.text}`).join("\n");

/** The text a distilled note is reduced to: where it came from, what it still teaches, where the rest lives. */
export function distilledBody(d: DecisionEvent, originalBytes: number, archivedTo: string, now: Date): string {
  const one = (t: string) => t.replace(/\s+/g, " ").trim();
  const own = (d.lessons ?? []).filter((l) => !l.alreadyIn);
  const elsewhere = (d.lessons ?? []).filter((l) => l.alreadyIn);
  const lines = [`> Distilled ${isoDay(now)} from a ${fmtBytes(originalBytes)} note. ${one(d.reason)} Full text: \`${tildify(archivedTo)}\` (\`librarian restore ${d.file}\` brings it back).`];
  if (d.evidence) lines.push(`> Checked against: ${one(d.evidence)}`);
  lines.push("", bullets(own));
  if (elsewhere.length) lines.push("", "Recorded in other notes:", ...elsewhere.map((l) => `- [${l.alreadyIn}](${l.alreadyIn}): ${l.text}`));
  return lines.join("\n") + "\n";
}

/**
 * Replace the frontmatter's one-line description. A description written as a block, or a note with none,
 * is left as it is: rewriting YAML structure is not worth the risk for one line.
 */
export function withDescription(frontmatter: string, description: string | undefined): string {
  if (!description) return frontmatter;
  const line = /^description:[ \t]*(?![|>][-+0-9]*[ \t]*$)\S.*$/m;
  return line.test(frontmatter) ? frontmatter.replace(line, () => `description: ${JSON.stringify(description)}`) : frontmatter;
}

/**
 * Execute pending decisions. A backup of the whole memory folder is taken first.
 * `only` limits the run to the named notes, so a reader can apply one decision and look at the result.
 */
export function applyDecisions(cfg: Config, project: string, opts: { dryRun?: boolean; now?: Date; only?: string[] } = {}): ApplyResult {
  const now = opts.now ?? new Date();
  const pending = pendingDecisions(cfg, project).filter((d) => !opts.only?.length || opts.only.includes(d.file));
  const result: ApplyResult = { applied: [] };
  if (!pending.length) return result;
  const dir = memoryDir(cfg, project);
  const dry = Boolean(opts.dryRun);
  if (!dry) result.backup = backupMemory(cfg, project, now);
  const archiveDir = join(ensureDataDir(cfg), "archive", project);
  const log = (decision: DecisionEvent, a: Omit<Applied, "decision">) => {
    result.applied.push({ decision, ...a });
    if (!dry) append(cfg, { event: "apply", id: newId(decision.id), ts: now.toISOString(), project, file: decision.file, decision: decision.id, detail: { action: decision.action, ...a, backup: result.backup } });
  };

  for (const decision of pending) {
    const src = join(dir, decision.file);
    if (!existsSync(src)) {
      log(decision, { indexes: {}, skipped: "note no longer exists" });
      continue;
    }
    // The ruling was made on the text as it stood. If someone has edited the note since, the ruling is about
    // an older note: leave it alone and ask for a fresh read. Flags do not count, they keep the note's age.
    const editedAt = statSync(src).mtime.toISOString();
    if (editedAt > decision.ts) {
      log(decision, { indexes: {}, skipped: `edited ${editedAt.slice(0, 16).replace("T", " ")} UTC, after it was ruled on; read it again and decide again` });
      continue;
    }
    if (decision.action === "demote") {
      log(decision, { indexes: unlinkFromIndexes(dir, decision.file, dry) });
      continue;
    }
    let archivedTo = join(archiveDir, decision.file);
    if (existsSync(archivedTo)) archivedTo = join(archiveDir, `${isoDay(now)}-${decision.id}-${decision.file}`);
    if (!dry) mkdirSync(archiveDir, { recursive: true });

    const into = decision.action === "merge" || decision.action === "distill" ? decision.other : undefined;
    const carried = (decision.lessons ?? []).filter((l) => !l.alreadyIn);

    if (decision.action === "distill" && !into) {
      // In place: the file name stays, so every link and index entry to it still resolves.
      const raw = readFileSync(src, "utf8");
      const fm = parseFrontmatter(raw);
      if (!dry) {
        copyFileSync(src, archivedTo);
        // Flags outlive the rewrite: a warning about this note is still a warning about its short form.
        const flags = fm.body.split("\n").filter((l) => FLAG_LINE.test(l));
        const head = withDescription(raw.slice(0, fm.bodyOffset), decision.description);
        atomicWrite(src, `${head}${fm.has ? "\n" : ""}${flags.length ? flags.join("\n") + "\n\n" : ""}${distilledBody(decision, Buffer.byteLength(raw), archivedTo, now)}`);
      }
      log(decision, { indexes: {}, archivedTo, wrote: decision.file });
      continue;
    }

    if (into) {
      const target = join(dir, into);
      if (!existsSync(target)) {
        log(decision, { indexes: {}, skipped: `${into} no longer exists; nothing was moved` });
        continue;
      }
      if (carried.length && !dry) {
        // Read at the last moment and append only: another session may be writing the same note.
        const current = readFileSync(target, "utf8").replace(/\s+$/, "");
        atomicWrite(target, `${current}\n\n## Carried over from ${decision.file} (${isoDay(now)})\n\n${bullets(carried)}\n`);
      }
    }
    const indexes = unlinkFromIndexes(dir, decision.file, dry);
    const name = noteName(src);
    // What lived here now lives in `into`, so links can follow it. After a plain archive the links have
    // nowhere to go: they are reported, and the audit marks them, but the notes are not edited.
    const relinked = into ? retargetLinks(dir, { file: decision.file, name }, { file: into, name: noteName(join(dir, into)) }, dry) : undefined;
    const linkedFrom = into ? undefined : inboundLinks(dir, decision.file, name);
    if (!dry) renameSync(src, archivedTo);
    log(decision, { indexes, archivedTo, wrote: into && carried.length ? into : undefined, relinked: relinked && Object.keys(relinked).length ? relinked : undefined, linkedFrom: linkedFrom?.length ? linkedFrom : undefined });
  }
  return result;
}

/**
 * Put an archived note back. Its index entries are returned, not re-inserted: where they go is a judgment.
 * A note that was distilled in place is swapped: the short version goes to the archive, the full one returns.
 */
export function restoreNote(cfg: Config, project: string, file: string, now = new Date()): { restoredTo: string; formerIndexEntries: Record<string, string[]>; replaced?: string } {
  const events = readLedger(cfg);
  const last = [...events].reverse().find((e) => e.event === "apply" && e.project === project && e.file === file && (e as ApplyEvent).detail.archivedTo) as ApplyEvent | undefined;
  if (!last) throw new Error(`No archive record for ${file} in ${project}.`);
  const from = String(last.detail.archivedTo);
  const to = join(memoryDir(cfg, project), file);
  if (!existsSync(from)) throw new Error(`Archived copy is missing at ${from}. The backup is at ${last.detail.backup}.`);
  let replaced: string | undefined;
  if (existsSync(to)) {
    if (last.detail.wrote !== file) throw new Error(`${file} exists again in memory; not overwriting it. The archived copy stays at ${from}.`);
    replaced = `${from}.distilled-${isoDay(now)}`;
    renameSync(to, replaced);
  }
  renameSync(from, to);
  const formerIndexEntries = (last.detail.indexes ?? {}) as Record<string, string[]>;
  append(cfg, { event: "restore", id: newId(file), ts: now.toISOString(), project, file, decision: last.decision, detail: { from, formerIndexEntries, replaced } });
  return { restoredTo: to, formerIndexEntries, replaced };
}

// ------------------------------------------------------------------------------------------------
// Flags: a visible line at the top of a note. A flag warns the next reader; it never changes the claim.
// ------------------------------------------------------------------------------------------------

export type FlagKind = "stale" | "contradiction" | "unverified";
export const FLAG_LINE = /^> \[librarian:(stale|contradiction|unverified) (\d{4}-\d{2}-\d{2})\] (.*)$/;

export function readFlags(body: string): Array<{ kind: FlagKind; date: string; text: string }> {
  return body
    .split("\n")
    .map((l) => l.match(FLAG_LINE))
    .filter((m): m is RegExpMatchArray => Boolean(m))
    .map((m) => ({ kind: m[1] as FlagKind, date: m[2]!, text: m[3]! }));
}

export function flagNote(cfg: Config, project: string, file: string, kind: FlagKind, text: string, now = new Date()): { added: boolean; line: string } {
  const path = join(memoryDir(cfg, project), file);
  const raw = readFileSync(path, "utf8");
  const clean = text.replace(/\s+/g, " ").trim();
  const line = `> [librarian:${kind} ${isoDay(now)}] ${clean}`;
  const fm = parseFrontmatter(raw);
  if (readFlags(fm.body).some((f) => f.kind === kind && f.text === clean)) return { added: false, line };
  const head = raw.slice(0, fm.bodyOffset);
  const body = raw.slice(fm.bodyOffset).replace(/^\n+/, "");
  writeKeepingAge(path, `${head}${fm.has ? "\n" : ""}${line}\n\n${body}`);
  append(cfg, { event: "flag", id: newId(file), ts: now.toISOString(), project, file, detail: { kind, text: clean } });
  return { added: true, line };
}

/** Remove flags from a note: all of them, those of one kind, or with `text` only those whose text contains it. */
export function unflagNote(cfg: Config, project: string, file: string, kind?: FlagKind, now = new Date(), text?: string): number {
  const path = join(memoryDir(cfg, project), file);
  const lines = readFileSync(path, "utf8").split("\n");
  const kept: string[] = [];
  const part = text?.replace(/\s+/g, " ").trim().toLowerCase();
  let removed = 0;
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i]!.match(FLAG_LINE);
    if (m && (!kind || m[1] === kind) && (!part || m[3]!.toLowerCase().includes(part))) {
      removed++;
      if (lines[i + 1]?.trim() === "") i++;
      continue;
    }
    kept.push(lines[i]!);
  }
  if (removed) {
    writeKeepingAge(path, kept.join("\n"));
    append(cfg, { event: "unflag", id: newId(file), ts: now.toISOString(), project, file, detail: { kind: kind ?? "all", removed, ...(part ? { text: part } : {}) } });
  }
  return removed;
}
