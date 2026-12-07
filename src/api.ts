/**
 * The functions an agent composes. The CLI and the MCP server are thin wrappers over these, so a script
 * can import this file and loop, filter and join in code instead of making one call per step:
 *
 *   import { loadConfig, recall, queue } from "<kit>/src/api.ts";
 *   const cfg = loadConfig();
 *   for (const q of queue(cfg, { top: 5 })) console.log(q.file, recall(cfg, q.name ?? q.file, { k: 3 }));
 */
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { intentOf, summarizeCatalog, type ToolEntry } from "./catalog.ts";
import { listProjects, loadConfig, memoryDir, type Config } from "./config.ts";
import { readScanLog, transcriptFiles } from "./scan.ts";
import { pendingDecisions, readFlags, readLedger, type LedgerEvent } from "./librarian.ts";
import { extractLinks, extractRefs, slug } from "./memory.ts";
import type { Provenance } from "./provenance.ts";
import { ftsAny, ftsQuery, getMeta, openStore, type Store } from "./store.ts";
import { daysBetween, isoDay, tokens } from "./util.ts";

export { loadConfig } from "./config.ts";
export { scan, readScanLog, ScanRunning } from "./scan.ts";
export { scheduleEntry } from "./schedule.ts";
export { hookConfig, memoryWriteAdvice, readHookLog } from "./hook.ts";
export { acceptProposal, listProposals, propose, reflectCandidates, rejectProposal, type Accepted, type Candidate, type Proposal, type ProposalInput } from "./reflect.ts";
import { listProposals } from "./reflect.ts";
export { applyDecisions, backfillChecks, backupMemory, checkPrecision, decide, flagNote, relinkNotes, restoreNote, unflagNote, pendingDecisions } from "./librarian.ts";

export type FindingRow = { project: string; file: string; check: string; severity: string; detail: string; related: string[] };

export type NoteRow = {
  project: string;
  file: string;
  kind: string;
  name: string | null;
  description: string | null;
  type: string | null;
  bytes: number;
  touched: string;
  born: string;
  depth: number | null;
  score: number;
  action: string;
  ageDays: number;
  provenance: Provenance & { refs: ReturnType<typeof extractRefs> };
};

export class NotScanned extends Error {
  constructor(cfg: Config) {
    super(`No index at ${cfg.dataDir}. Run \`librarian scan\` first.`);
  }
}

function open(cfg: Config): Store {
  if (!existsSync(join(cfg.dataDir, "index.sqlite"))) throw new NotScanned(cfg);
  return openStore(cfg, { readonly: true });
}

const toNote = (r: any, now: Date): NoteRow => ({ ...r, provenance: JSON.parse(r.provenance), ageDays: daysBetween(r.touched, now), body: undefined });
const toFinding = (r: any): FindingRow => ({ project: r.project, file: r.file, check: r.check_id, severity: r.severity, detail: r.detail, related: JSON.parse(r.related ?? "[]") });

/** Pick the project to act on: the one named, else the one with the most notes. */
export function defaultProject(cfg: Config, wanted?: string): string {
  const db = open(cfg);
  try {
    const rows = db.query("SELECT project, COUNT(*) n FROM notes WHERE kind = 'note' GROUP BY project ORDER BY n DESC").all() as Array<{ project: string; n: number }>;
    if (wanted) {
      const exact = rows.find((r) => r.project === wanted) ?? rows.find((r) => r.project.endsWith(wanted)) ?? rows.find((r) => r.project.includes(wanted));
      if (exact) return exact.project;
      const onDisk = listProjects(cfg).find((p) => p === wanted || p.endsWith(wanted));
      if (onDisk) return onDisk;
      throw new Error(`Unknown project "${wanted}". Known: ${rows.map((r) => r.project).join(", ")}`);
    }
    if (!rows.length) throw new Error("No notes indexed yet.");
    return rows[0]!.project;
  } finally {
    db.close();
  }
}

/** How long the harness keeps a transcript before deleting it, in days. */
export function retentionDays(cfg: Config): number {
  try {
    const n = Number(JSON.parse(readFileSync(join(cfg.claudeHome, "settings.json"), "utf8")).cleanupPeriodDays);
    if (Number.isFinite(n) && n > 0) return n;
  } catch {
    // no settings file, or none we can read: the harness default applies
  }
  return 30;
}

export type ScanHealth = {
  lastScan?: string;
  ageDays?: number;
  retentionDays: number;
  /** Transcripts on disk with no digest yet, or changed since theirs was taken. */
  undigested: number;
  /** The day the harness is due to delete the oldest of them. */
  firstLoss?: string;
  daysLeft?: number;
  /** The last scan is older than half the retention period. */
  late: boolean;
  /** The last scan the machine's scheduler started, if any. */
  lastScheduled?: string;
  warning?: string;
};

/**
 * Is the evidence safe? A digest can only be taken while the transcript exists, so what matters is how
 * long ago the last scan ran against how long the harness keeps transcripts. Works without an index.
 */
export function scanHealth(cfg: Config, now = new Date()): ScanHealth {
  const retention = retentionDays(cfg);
  let lastScan: string | undefined;
  const known = new Map<string, { size: number; mtime: number }>();
  if (existsSync(join(cfg.dataDir, "index.sqlite"))) {
    const db = openStore(cfg, { readonly: true });
    try {
      lastScan = getMeta<string>(db, "lastScan");
      for (const r of db.query("SELECT path, size, mtime FROM digests").all() as any[]) known.set(r.path, r);
    } finally {
      db.close();
    }
  }
  let undigested = 0;
  let oldest = Infinity;
  for (const f of transcriptFiles(cfg, listProjects(cfg))) {
    let st;
    try {
      st = statSync(f.path);
    } catch {
      continue;
    }
    const prev = known.get(f.path);
    if (prev && prev.size === st.size && prev.mtime === Math.floor(st.mtimeMs)) continue;
    undigested++;
    oldest = Math.min(oldest, st.mtimeMs);
  }
  const ageDays = lastScan ? daysBetween(lastScan, now) : undefined;
  const late = ageDays === undefined ? undigested > 0 && daysBetween(oldest, now) > retention / 2 : ageDays > retention / 2;
  const out: ScanHealth = { lastScan, ageDays, retentionDays: retention, undigested, late };
  if (undigested) {
    out.firstLoss = isoDay(oldest + retention * 86_400_000);
    out.daysLeft = retention - daysBetween(oldest, now);
  }
  out.lastScheduled = readScanLog(cfg).filter((e) => e.scheduled && !e.skipped).pop()?.ts;
  if (late) {
    const when = ageDays === undefined ? "No scan has run yet" : `The last scan was ${ageDays} days ago, more than half the ${retention}-day transcript retention`;
    const risk = !undigested
      ? "No transcript is waiting, so nothing is at risk yet."
      : `${undigested} transcript(s) are not digested; the oldest is due to be deleted ${out.daysLeft! > 0 ? `in ${out.daysLeft} day(s), on ${out.firstLoss}` : "now"}.`;
    out.warning = `${when}. ${risk} Run \`librarian scan\`; \`librarian schedule\` prints an entry that runs it daily.`;
  }
  return out;
}

export type Status = {
  lastScan?: string;
  window?: { from?: string; to?: string; sessions: number; transcripts: number; deleted: number };
  /** Whether the last scan made that lookup, or had none to go on. */
  prStatesChecked: boolean;
  /** When pull-request states were last looked up. A scan without the lookup reuses them. */
  prStatesAsOf?: string;
  /** When ticket states were last looked up; absent when they never were. */
  ticketStatesAsOf?: string;
  /** Other harnesses' memory stores found by the last scan. `pastReview` counts notes older than the default review age. */
  stores: Array<{ store: string; label: string; path: string; read: boolean; why?: string; notes: number; pastReview: number; newest?: string }>;
  scan: ScanHealth;
  projects: Array<{
    project: string;
    notes: number;
    indexes: number;
    bytes: number;
    byType: Record<string, number>;
    grades: Record<string, number>;
    originKnown: number;
    originInferred: number;
    findings: Record<string, number>;
    index?: { bytes: number; lines: number; budgetPct: number };
    unreachable: number;
    queue: number;
  }>;
  pendingDecisions: number;
  /** Notes proposed by the reflection pass that nobody accepted or rejected yet. */
  proposalsWaiting: number;
  decisionsLogged: number;
};

export function status(cfg: Config, now = new Date()): Status {
  const db = open(cfg);
  try {
    const projects = (db.query("SELECT DISTINCT project FROM notes ORDER BY project").all() as any[]).map((r) => r.project as string);
    const out: Status = {
      lastScan: getMeta(db, "lastScan"),
      window: getMeta(db, "window"),
      prStatesChecked: getMeta<boolean>(db, "gh") ?? false,
      prStatesAsOf: (db.query("SELECT MAX(fetched) at FROM pr_states").get() as { at: string | null } | null)?.at ?? undefined,
      ticketStatesAsOf: getMeta<string>(db, "ticketsLookedUp"),
      stores: (getMeta<Array<{ store: string; label: string; path: string; read: boolean; why?: string; notes: number }>>(db, "stores") ?? []).map((s) => {
        const rows = s.read ? storeNotes(db, s.store) : [];
        const limit = new Date(+now - cfg.staleDays.default * 86_400_000).toISOString();
        return { ...s, pastReview: rows.filter((r) => r.touched < limit).length, newest: rows.map((r) => r.touched).sort().pop() };
      }),
      scan: scanHealth(cfg, now),
      projects: [],
      pendingDecisions: pendingDecisions(cfg).length,
      proposalsWaiting: listProposals(cfg).length,
      decisionsLogged: readLedger(cfg).filter((e) => e.event === "decide").length,
    };
    for (const project of projects) {
      const rows = (db.query("SELECT * FROM notes WHERE project = ?").all(project) as any[]).map((r) => ({ row: r, note: toNote(r, now) }));
      const notes = rows.filter((r) => r.note.kind === "note");
      const count = (key: (n: NoteRow) => string) => notes.reduce<Record<string, number>>((a, r) => ((a[key(r.note)] = (a[key(r.note)] ?? 0) + 1), a), {});
      const findings = Object.fromEntries((db.query("SELECT check_id, COUNT(DISTINCT file) n FROM findings WHERE project = ? GROUP BY check_id ORDER BY n DESC").all(project) as any[]).map((r) => [r.check_id, r.n]));
      const root = rows.find((r) => r.note.kind === "index-root");
      out.projects.push({
        project,
        notes: notes.length,
        indexes: rows.length - notes.length,
        bytes: rows.reduce((s, r) => s + r.note.bytes, 0),
        byType: count((n) => n.type ?? "untyped"),
        grades: count((n) => n.provenance.grade),
        originKnown: notes.filter((r) => r.note.provenance.origin?.confidence === "recorded").length,
        originInferred: notes.filter((r) => r.note.provenance.origin?.confidence === "inferred").length,
        findings,
        index: root ? { bytes: root.note.bytes, lines: String(root.row.body).split("\n").length, budgetPct: Math.round((100 * root.note.bytes) / cfg.indexBudget.bytes) } : undefined,
        unreachable: notes.filter((r) => r.note.depth === null).length,
        queue: notes.filter((r) => r.note.score >= 4).length,
      });
    }
    return out;
  } finally {
    db.close();
  }
}

/** An index built before other stores were read has no table for them: that is "none", not an error. */
function storeNotes(db: Store, store: string): Array<{ touched: string }> {
  try {
    return db.query("SELECT touched FROM store_notes WHERE store = ?").all(store) as Array<{ touched: string }>;
  } catch {
    return [];
  }
}

export type QueueItem = NoteRow & { findings: FindingRow[] };

/** The librarian's reading list, most suspect first. */
export function queue(cfg: Config, opts: { project?: string; top?: number; action?: string; check?: string; minScore?: number; now?: Date } = {}): QueueItem[] {
  const db = open(cfg);
  try {
    const now = opts.now ?? new Date();
    const where = ["kind = 'note'", "score >= ?"];
    // Asking for one check is how a check on trial is sampled: its findings do not score, so no minimum applies.
    const args: any[] = [opts.minScore ?? (opts.check ? 0 : 1)];
    if (opts.project) (where.push("project = ?"), args.push(opts.project));
    if (opts.action) (where.push("action = ?"), args.push(opts.action));
    if (opts.check) (where.push("EXISTS (SELECT 1 FROM findings f WHERE f.project = notes.project AND f.file = notes.file AND f.check_id LIKE ?)"), args.push(`${opts.check}%`));
    const rows = db.query(`SELECT * FROM notes WHERE ${where.join(" AND ")} ORDER BY score DESC, touched ASC LIMIT ?`).all(...args, opts.top ?? 25) as any[];
    const findingsOf = db.prepare("SELECT * FROM findings WHERE project = ? AND file = ?");
    return rows.map((r) => ({ ...toNote(r, now), findings: (findingsOf.all(r.project, r.file) as any[]).map(toFinding) }));
  } finally {
    db.close();
  }
}

export type NoteInfo = NoteRow & { path: string; body: string; findings: FindingRow[]; flags: ReturnType<typeof readFlags>; decisions: LedgerEvent[] };

/** One note with everything known about it: where it came from, what is wrong with it, what was decided. */
export function noteInfo(cfg: Config, ref: string, opts: { project?: string; now?: Date } = {}): NoteInfo | undefined {
  const db = open(cfg);
  try {
    const now = opts.now ?? new Date();
    const file = ref.endsWith(".md") ? ref : `${ref}.md`;
    const scope = opts.project ? " AND project = ?" : "";
    const args = opts.project ? [opts.project] : [];
    const row =
      (db.query(`SELECT * FROM notes WHERE file = ?${scope}`).get(file, ...args) as any) ??
      (db.query(`SELECT * FROM notes WHERE name = ?${scope}`).get(ref, ...args) as any) ??
      (db.query(`SELECT * FROM notes WHERE file LIKE ?${scope} ORDER BY length(file) LIMIT 1`).get(`%${ref.replace(/\.md$/, "")}%`, ...args) as any);
    if (!row) return undefined;
    const findings = (db.query("SELECT * FROM findings WHERE project = ? AND file = ?").all(row.project, row.file) as any[]).map(toFinding);
    const decisions = readLedger(cfg).filter((e) => e.project === row.project && e.file === row.file);
    return { ...toNote(row, now), path: join(memoryDir(cfg, row.project), row.file), body: row.body, findings, flags: readFlags(row.body), decisions };
  } finally {
    db.close();
  }
}

export type RecallHit = {
  project: string;
  file: string;
  name: string | null;
  description: string | null;
  type: string | null;
  snippet: string;
  ageDays: number;
  grade: string;
  /** Reasons not to take the note at its word. Empty means nothing is known against it. */
  cautions: string[];
  /** Set when the note is held by another harness: the store's name. Such a hit has no grade and no checks. */
  source?: string;
};

export type PromptHit = { session: string; project: string; ts: string; text: string };

/** Search memory. Every hit carries its age, its provenance grade and any known problem, so a stale fact is not returned with total confidence. */
export function recall(cfg: Config, query: string, opts: { project?: string; k?: number; now?: Date } = {}): RecallHit[] {
  const db = open(cfg);
  try {
    const now = opts.now ?? new Date();
    const run = (match: string) =>
      db
        .query(
          `SELECT n.*, snippet(notes_fts, 4, '«', '»', ' … ', 18) snip FROM notes_fts JOIN notes n ON n.project = notes_fts.project AND n.file = notes_fts.file
           WHERE notes_fts MATCH ? ${opts.project ? "AND notes_fts.project = ?" : ""} ORDER BY bm25(notes_fts, 0, 0, 6, 4, 1) LIMIT ?`,
        )
        .all(...([match, ...(opts.project ? [opts.project] : []), opts.k ?? 8] as any[])) as any[];
    let rows = run(ftsQuery(query));
    if (!rows.length) rows = run(ftsAny(query));
    const findingsOf = db.prepare("SELECT check_id, severity, detail FROM findings WHERE project = ? AND file = ? AND severity != 'info'");
    const hits: RecallHit[] = rows.map((r) => {
      const note = toNote(r, now);
      const cautions = (findingsOf.all(r.project, r.file) as any[]).filter((f) => /^(stale|contradiction|duplicate)\./.test(f.check_id)).map((f) => `${f.check_id}: ${f.detail}`);
      for (const flag of readFlags(r.body)) cautions.unshift(`flagged ${flag.kind} on ${flag.date}: ${flag.text}`);
      return { project: r.project, file: r.file, name: r.name, description: r.description, type: r.type, snippet: String(r.snip).replace(/\s+/g, " "), ageDays: note.ageDays, grade: note.provenance.grade, cautions };
    });
    return [...hits, ...recallStores(db, cfg, query, Math.min(3, opts.k ?? 8), now)];
  } finally {
    db.close();
  }
}

/** Hits among the notes other harnesses hold, each marked with its store. They come after this harness's own. */
function recallStores(db: Store, cfg: Config, query: string, k: number, now: Date): RecallHit[] {
  const run = (match: string) =>
    db
      .query(
        `SELECT s.*, snippet(store_notes_fts, 4, '«', '»', ' … ', 18) snip FROM store_notes_fts JOIN store_notes s ON s.store = store_notes_fts.store AND s.id = store_notes_fts.id
         WHERE store_notes_fts MATCH ? ORDER BY bm25(store_notes_fts, 0, 0, 6, 4, 1) LIMIT ?`,
      )
      .all(match, k) as any[];
  let rows: any[];
  try {
    rows = run(ftsQuery(query));
    if (!rows.length) rows = run(ftsAny(query));
  } catch {
    // an index built before other stores were read
    return [];
  }
  return rows.map((r) => {
    const ageDays = daysBetween(r.touched, now);
    const cautions = [`held by ${r.store}, not by this harness: no check has run on it, and this kit cannot change it`];
    if (ageDays > cfg.staleDays.default) cautions.push(`written ${ageDays} days ago, past the review age of ${cfg.staleDays.default}`);
    return { project: `store:${r.store}`, file: r.name, name: r.name, description: r.description, type: null, snippet: String(r.snip).replace(/\s+/g, " "), ageDays, grade: "-", cautions, source: r.store };
  });
}

/** Search what the user asked, across every session on record: the event log under the notes. */
export function recallPrompts(cfg: Config, query: string, opts: { k?: number } = {}): PromptHit[] {
  const db = open(cfg);
  try {
    return (db.query("SELECT session, project_path project, ts, text FROM prompts_fts WHERE prompts_fts MATCH ? ORDER BY bm25(prompts_fts) LIMIT ?").all(ftsQuery(query), opts.k ?? 10) as any[]).map((r) => ({ ...r, text: String(r.text).slice(0, 300) }));
  } finally {
    db.close();
  }
}

/** clear: write it. update-existing: one note on file covers the subject. read-first: notes on file may collide. */
export type DraftVerdict = "clear" | "update-existing" | "read-first";

export type DraftCheck = {
  verdict: DraftVerdict;
  /** The notes the verdict is about: the ones to update, or to read first. Empty when clear. */
  existing: string[];
  related: Array<{
    file: string;
    name: string | null;
    description: string | null;
    ageDays: number;
    grade: string;
    /** Flag lines a reader left on the note, as "kind date: text". */
    flags: string[];
    why: string[];
    overlap: number;
    /** Share of the draft's distinct words that the note also uses, 0 to 1. */
    wording: number;
    /** Share of the note's distinct words that the draft also uses, 0 to 1. A long note uses most words of any short draft: this is what tells the two apart. */
    focus: number;
  }>;
  advice: string;
};

const LINKED = "the draft links to it";
/** How much of a note the draft's words must be before wording counts: a tenth to be worth reading, a quarter to cover the subject. */
const FOCUS = { read: 0.1, cover: 0.25 };

/**
 * Run before writing a note. New information that collides with old must update the old note or be
 * flagged against it; a second note saying something different is how a memory starts to contradict itself.
 */
export function checkDraft(cfg: Config, draft: string, opts: { project?: string; k?: number; now?: Date; exclude?: string } = {}): DraftCheck {
  const db = open(cfg);
  try {
    const now = opts.now ?? new Date();
    const project = opts.project;
    const refs = extractRefs(draft);
    const mine = new Set([...refs.prs.map((p) => `#${p}`), ...refs.tickets, ...refs.shas, ...refs.paths]);
    const scope = project ? "AND notes_fts.project = ?" : "";
    // A new version of a note always overlaps the version on file: the caller names it and it is left out.
    const others = (rows: any[]) => (opts.exclude ? rows.filter((r) => r.file !== opts.exclude) : rows);
    const lexical = others(
      db
        .query(`SELECT n.*, bm25(notes_fts, 0, 0, 6, 4, 1) rank FROM notes_fts JOIN notes n ON n.project = notes_fts.project AND n.file = notes_fts.file WHERE notes_fts MATCH ? ${scope} ORDER BY rank LIMIT 30`)
        .all(...([ftsAny(tokens(draft).slice(0, 60).join(" ")), ...(project ? [project] : [])] as any[])) as any[],
    );
    // A note the draft links to is listed, so a reader sees it. It never decides the verdict: notes link to
    // their neighbours all the time, and a link says the writer knows the note, not that the two collide.
    const links = extractLinks(draft);
    const linked = new Set([...links.mdLinks, ...links.wikiLinks].map((l) => slug(decodeURIComponent(l.split("/").pop() ?? l).replace(/\.md$/, ""))).filter(Boolean));
    const all = mine.size || linked.size ? others(db.query(`SELECT * FROM notes WHERE kind = 'note' ${project ? "AND project = ?" : ""}`).all(...(project ? [project] : [])) as any[]) : [];

    const scored = new Map<string, { row: any; why: string[]; overlap: number }>();
    lexical.forEach((row, i) => {
      if (i < 8) scored.set(row.file, { row, why: [`similar wording (rank ${i + 1})`], overlap: Math.max(0, 8 - i) / 8 });
    });
    for (const row of all) {
      const r = JSON.parse(row.provenance).refs as ReturnType<typeof extractRefs>;
      const theirs = [...r.prs.map((p) => `#${p}`), ...r.tickets, ...r.shas, ...r.paths];
      const shared = theirs.filter((e) => mine.has(e));
      const isLinked = linked.has(slug(String(row.file).replace(/\.md$/, ""))) || (row.name ? linked.has(slug(String(row.name))) : false);
      if (!shared.length && !isLinked) continue;
      const cur = scored.get(row.file) ?? { row, why: [], overlap: 0 };
      if (shared.length) cur.why.push(`also about ${shared.slice(0, 4).join(", ")}`);
      if (isLinked) cur.why.push(LINKED);
      cur.overlap += shared.length + (isLinked ? 0.5 : 0);
      scored.set(row.file, cur);
    }
    const isStrong = (r: { why: string[]; overlap: number }) => r.why.some((w) => w.startsWith("also about")) || r.overlap >= 0.85;
    const ranked = [...scored.values()].sort((a, b) => b.overlap - a.overlap);
    // Once a note clearly on the same subject is found, weaker word matches are noise: leave them out.
    const kept = ranked.some(isStrong) ? ranked.filter((r) => isStrong(r) || r.overlap >= 0.7) : ranked;
    const words = new Set(tokens(draft));
    const wordingOf = (row: any): { wording: number; focus: number } => {
      const theirs = new Set(tokens(`${row.name ?? ""} ${row.description ?? ""} ${row.body ?? ""}`));
      if (!words.size || !theirs.size) return { wording: 0, focus: 0 };
      let shared = 0;
      for (const w of words) if (theirs.has(w)) shared++;
      return { wording: Math.round((100 * shared) / words.size) / 100, focus: Math.round((100 * shared) / theirs.size) / 100 };
    };
    const related = kept.slice(0, opts.k ?? 6).map(({ row, why, overlap }) => ({
      file: row.file as string,
      name: row.name as string | null,
      description: row.description as string | null,
      ageDays: daysBetween(row.touched, now),
      grade: String(JSON.parse(row.provenance).grade ?? "?"),
      flags: readFlags(String(row.body ?? "")).map((f) => `${f.kind} ${f.date}: ${f.text}`),
      why,
      overlap: Math.round(overlap * 100) / 100,
      ...wordingOf(row),
    }));
    // Ranking first by wording is not evidence: some note always ranks first. Nor is using the draft's words:
    // a note fifty times the draft's length uses most of them whatever it is about. So wording counts only
    // together with focus, the share of the note's own words that the draft uses. A note is worth reading when
    // it names something the draft names, or the wording matches both ways. It covers the subject when a shared
    // name and the wording agree, or nearly all words do.
    const names = (r: { why: string[] }) => r.why.some((w) => w.startsWith("also about"));
    const strong = related.filter((r) => names(r) || (r.wording >= 0.5 && r.focus >= FOCUS.read));
    const covers = strong.filter((r) => (names(r) && r.wording >= 0.5 && r.focus >= FOCUS.read) || (r.wording >= 0.75 && r.focus >= FOCUS.cover));
    const verdict: DraftVerdict = covers.length ? "update-existing" : strong.length ? "read-first" : "clear";
    const advice =
      verdict === "update-existing"
        ? `${covers.map((r) => r.file).join(", ")} already ${covers.length > 1 ? "cover" : "covers"} this subject. Update ${covers.length > 1 ? "the one that fits" : "that note"}; do not write a second version. If the draft disagrees with it, say in the old note what changed and why, or flag the contradiction on both.`
        : verdict === "read-first"
          ? `Read ${strong.map((r) => r.file).join(", ")} first. If the draft agrees, update that note. If it disagrees, do not write a second version: update the old note and say what changed and why, or flag the contradiction on both.`
          : related.length
            ? "Loosely related notes exist. Skim the top ones; link to them with [[name]] instead of repeating what they say."
            : "Nothing on file overlaps this draft. Write it as a new note, with how you know it and today's date.";
    return { verdict, existing: (covers.length ? covers : strong).map((r) => r.file), related, advice };
  } finally {
    db.close();
  }
}

export type ToolFilter = { intent?: string; kind?: string; status?: string; query?: string; k?: number };

export function tools(cfg: Config, filter: ToolFilter = {}): ToolEntry[] {
  const db = open(cfg);
  try {
    let entries: ToolEntry[];
    if (filter.query) {
      // Two ways a tool can answer "which tool for this?": its own text matches the words, or the
      // words name an intent group it belongs to. Among candidates, the one in real use ranks higher.
      const all = (db.query("SELECT json FROM tools").all() as any[]).map((r) => JSON.parse(r.json) as ToolEntry);
      const byId = new Map(all.map((e) => [e.id, e]));
      const ids = db.query("SELECT id FROM tools_fts WHERE tools_fts MATCH ? ORDER BY bm25(tools_fts, 0, 8, 3, 5) LIMIT 60").all(ftsAny(filter.query)) as Array<{ id: string }>;
      const guessed = intentOf(cfg, "query", filter.query);
      const score = new Map<string, number>();
      ids.forEach((r, i) => score.set(r.id, Math.max(0.5, 6 - i * 0.4)));
      if (guessed !== "uncategorized") for (const e of all) if (e.intent === guessed && e.usage.calls > 0) score.set(e.id, (score.get(e.id) ?? 0) + 3);
      entries = [...score.entries()]
        .map(([id, s]) => ({ e: byId.get(id)!, s: s + Math.log10(1 + (byId.get(id)?.usage.calls ?? 0)) * 1.5 }))
        .filter((x) => x.e)
        .sort((a, b) => b.s - a.s)
        .map((x) => x.e);
    } else {
      entries = (db.query("SELECT json FROM tools").all() as any[]).map((r) => JSON.parse(r.json) as ToolEntry);
      entries.sort((a, b) => a.intent.localeCompare(b.intent) || b.usage.calls - a.usage.calls);
    }
    if (filter.intent) entries = entries.filter((e) => e.intent === filter.intent);
    if (filter.kind) entries = entries.filter((e) => e.kind === filter.kind);
    if (filter.status) entries = entries.filter((e) => e.status.includes(filter.status!));
    return filter.k ? entries.slice(0, filter.k) : entries;
  } finally {
    db.close();
  }
}

export function catalogSummary(cfg: Config) {
  const db = open(cfg);
  try {
    const window = getMeta<{ from?: string; to?: string; sessions: number }>(db, "window") ?? { sessions: 0 };
    const entries = (db.query("SELECT json FROM tools").all() as any[]).map((r) => JSON.parse(r.json) as ToolEntry);
    return { window, ...summarizeCatalog(entries, window) };
  } finally {
    db.close();
  }
}

export type UnsavedLesson = { session: string; ts: string; text: string; kind: "durable" | "correction"; project: string };

/**
 * Things the user said that sound like a standing rule or a correction, in sessions that wrote no note
 * within the following hour. Candidates for what a later reflection pass should turn into memory.
 */
export function unsavedLessons(cfg: Config, opts: { project?: string; sinceDays?: number; k?: number; now?: Date } = {}): UnsavedLesson[] {
  const db = open(cfg);
  try {
    const now = opts.now ?? new Date();
    const since = new Date(+now - (opts.sinceDays ?? 30) * 86_400_000).toISOString();
    const rows = db.query("SELECT session, project_path, ts, text, correction, durable FROM prompts WHERE ts >= ? AND (durable = 1 OR correction = 1) AND text NOT LIKE '/%' ORDER BY ts DESC").all(since) as any[];
    const writes = new Map<string, string[]>();
    for (const r of db.query("SELECT session, json FROM digests").all() as any[]) {
      const d = JSON.parse(r.json);
      if (d.memoryWrites?.length) writes.set(r.session, [...(writes.get(r.session) ?? []), ...d.memoryWrites.map((w: any) => w.ts)]);
    }
    const scanned = new Set((db.query("SELECT DISTINCT session FROM digests").all() as any[]).map((r) => r.session));
    const out: UnsavedLesson[] = [];
    for (const r of rows) {
      // Without the transcript we cannot tell whether a note followed, so say nothing about that session.
      if (!scanned.has(r.session)) continue;
      if (opts.project && !String(r.project_path).includes(opts.project)) continue;
      const end = new Date(+new Date(r.ts) + 3_600_000).toISOString();
      if ((writes.get(r.session) ?? []).some((w) => w >= r.ts && w <= end)) continue;
      out.push({ session: r.session, ts: r.ts, text: r.text, kind: r.durable ? "durable" : "correction", project: r.project_path });
    }
    // Standing rules first: they are the likeliest to be worth a note.
    out.sort((a, b) => (a.kind === b.kind ? b.ts.localeCompare(a.ts) : a.kind === "durable" ? -1 : 1));
    return out.slice(0, opts.k ?? 40);
  } finally {
    db.close();
  }
}

export function findingsFor(cfg: Config, opts: { project?: string; check?: string } = {}): FindingRow[] {
  const db = open(cfg);
  try {
    const where: string[] = [];
    const args: any[] = [];
    if (opts.project) (where.push("project = ?"), args.push(opts.project));
    if (opts.check) (where.push("check_id LIKE ?"), args.push(`${opts.check}%`));
    return (db.query(`SELECT * FROM findings ${where.length ? "WHERE " + where.join(" AND ") : ""}`).all(...args) as any[]).map(toFinding);
  } finally {
    db.close();
  }
}

export const config = loadConfig;
