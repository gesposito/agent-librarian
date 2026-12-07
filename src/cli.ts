#!/usr/bin/env bun
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import * as api from "./api.ts";
import { configPath, loadConfig, projectRepo, type Config } from "./config.ts";
import type { Action, DecisionEvent, FlagKind, Lesson } from "./librarian.ts";
import { precisionTable, writeReports } from "./report.ts";
import { inventory } from "./sources.ts";
import { countBy, fmtBytes, RUNTIME_PINNED, tildify } from "./util.ts";

const HELP = `librarian: memory hygiene and a tool catalog for coding agents

  Look
    sources                      where knowledge sits, by layer
    scan [--gh] [--tickets] [--no-transcripts] [--project P]
                                 rebuild the index (--gh also looks up pull-request states, --tickets ticket states)
    schedule [--print] [--at HH:MM] [--format launchd|cron]
                                 print the entry that runs an offline scan every day; you install it
    audit                        scan summary, and write the dated report folder
    status [--checks]            numbers only, no report; --checks: how often a reader agreed with each check
    queue [--top N] [--action A] [--check C]
                                 the librarian's reading list, most suspect first; --check: every note one check names
    note <file-or-name>          one note: provenance, findings, flags, decisions
    unsaved [--days N]           standing rules and corrections the user gave that no note followed

  Use
    recall <query> [--sessions]  search notes (or past prompts); hits carry age, grade and cautions
    check <draft-file | ->       before writing a note: what on file overlaps or may collide
    tools [query] [--intent I] [--kind K] [--status S]
                                 the tool catalog; with a query, "which tool for this?"

  Decide (every decision needs --reason; --evidence says what was checked)
    decide <file> <keep|refresh|merge|distill|demote|archive|contradiction> --reason "…"
           [--evidence "…"] [--into other.md | --with other.md] [--lessons file] [--stale "claim"]…
           [--description "one line for the distilled note"]
                                 refresh --stale and contradiction also write a flag line into the note;
                                 a contradiction's reason goes into both notes, so name them in it
    decide --batch <verdicts.json>
                                 log a reader's verdicts in one go (format: methods/M06)
    flag <file> <stale|contradiction|unverified> "<text>"    add a visible warning line to the note
    unflag <file> [kind]
    apply [--dry-run] [file…]    execute pending archive, demote, merge and distill decisions (backs up first)
    restore <file>               bring an archived note back, or undo a distill
    relink <archived.md> <target.md> [--dry-run]
                                 point links that still lead to an archived note at another note
    backup                       tar the project's memory folder into the data folder
    backfill [--dry-run]         for decisions logged before checks were recorded: take them from that day's report

  Add (nothing reaches memory until a proposal is accepted)
    reflect [--days N] [--top N] what sessions left unsaved, each with the prompts around it: candidates for a note
    propose <notes.json | ->     stage a reader's proposed notes in the data folder, each checked against what is on file
    proposals                    the staged proposals, with what the check said
    accept <proposal> [--into note.md] [--new]
                                 write the note and its index line, or add to the note it updates (backs up first)
    reject <proposal-or-candidate> --reason "…"
                                 drop it; the candidate is not listed again

  Other
    mcp                          run the MCP server on stdio
    doctor                       check the setup

  Common options: --project P (default: the project with the most notes), --json
  Data lives in ${tildify(loadConfig().dataDir)} (override with AGENT_LIBRARIAN_DATA).`;

type Args = { _: string[]; [k: string]: string | boolean | string[] };

function parseArgs(argv: string[]): Args {
  const out: Args = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === "-") out._.push(a);
    else if (a.startsWith("--")) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (key.startsWith("no-")) out[key.slice(3)] = false;
      else if (next === undefined || next.startsWith("--")) out[key] = true;
      else {
        // A repeated option collects its values: --stale "a" --stale "b".
        const prev = out[key];
        out[key] = prev === undefined || typeof prev === "boolean" ? next : [...[prev].flat(), next];
        i++;
      }
    } else out._.push(a);
  }
  return out;
}

const str = (v: unknown): string | undefined => (typeof v === "string" ? v : undefined);
const num = (v: unknown): number | undefined => (typeof v === "string" && !Number.isNaN(Number(v)) ? Number(v) : undefined);
const print = (v: unknown) => console.log(typeof v === "string" ? v : JSON.stringify(v, null, 2));
const pad = (s: string | number, n: number) => String(s).padEnd(n).slice(0, Math.max(n, String(s).length));

/** Lessons from a file: a JSON array of strings or {text, alreadyIn}, or plain text with one lesson per line. */
function readLessons(path: string): Lesson[] {
  const text = readFileSync(path, "utf8");
  if (!text.trim().startsWith("[")) return text.split("\n").map((l) => l.replace(/^\s*[-*]\s*/, "").trim()).filter(Boolean).map((t) => ({ text: t }));
  return toLessons(JSON.parse(text));
}

function toLessons(raw: unknown): Lesson[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((l) => (typeof l === "string" ? { text: l } : { text: String(l.text ?? ""), alreadyIn: l.alreadyIn ?? l.already_in ?? undefined }));
}

/** A reader's batch for `propose`: notes to stage, and candidates to drop with a reason. Array or one object per line. */
function readProposals(text: string, where: string): Array<Record<string, any>> {
  const t = text.trim();
  const rows: Array<Record<string, any>> = t.startsWith("[") ? JSON.parse(t) : t.split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l));
  rows.forEach((r, i) => {
    if (!r || typeof r.candidate !== "string") throw new Error(`Entry ${i + 1} in ${where} needs "candidate": an id from \`librarian reflect\`.`);
  });
  return rows;
}

type Verdict = Omit<DecisionEvent, "event" | "id" | "ts" | "project" | "by"> & { by?: string };

/** A reader's verdicts: a JSON array or one JSON object per line. Snake-case keys from an agent's report are accepted. */
function readVerdicts(path: string): Verdict[] {
  const text = readFileSync(path, "utf8").trim();
  const rows: Array<Record<string, any>> = text.startsWith("[") ? JSON.parse(text) : text.split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l));
  return rows.map((r, i) => {
    const action = r.action ?? r.verdict;
    if (!r.file || !action) throw new Error(`Verdict ${i + 1} in ${path} needs "file" and "action".`);
    const stale = r.staleClaims ?? r.stale_claims;
    const wrong = r.falseAlarms ?? r.false_alarms;
    return {
      file: r.file,
      action,
      reason: r.reason ?? "",
      evidence: r.evidence || undefined,
      other: r.other || undefined,
      lessons: toLessons(r.lessons),
      staleClaims: Array.isArray(stale) && stale.length ? stale.map(String) : undefined,
      falseAlarms: Array.isArray(wrong) && wrong.length ? wrong.map(String) : undefined,
      confidence: r.confidence || undefined,
      description: r.description || undefined,
      by: r.by || undefined,
    };
  });
}

function projectArg(cfg: Config, args: Args): string {
  return api.defaultProject(cfg, str(args.project));
}

/** Where the pull-request findings of the last scan came from. */
function prStatesLine(s: api.Status): string {
  if (!s.prStatesAsOf) return "never looked up (`librarian scan --gh` does it)";
  const day = s.prStatesAsOf.slice(0, 10);
  return s.prStatesChecked ? `looked up in the last scan (${day})` : `reused from the lookup of ${day}; the last scan made none`;
}

function printStatus(cfg: Config) {
  const s = api.status(cfg);
  const w = s.window;
  console.log(`Last scan ${s.lastScan?.slice(0, 16).replace("T", " ")} UTC · ${w?.transcripts ?? 0} transcripts from ${w?.sessions ?? 0} sessions (${w?.from?.slice(0, 10)} to ${w?.to?.slice(0, 10)})${w?.deleted ? ` · ${w.deleted} deleted, digests kept` : ""}`);
  if (s.scan.warning) console.log(`!!  ${s.scan.warning}`);
  console.log(`Pull-request states: ${prStatesLine(s)}`);
  if (s.ticketStatesAsOf) console.log(`Ticket states: last looked up ${s.ticketStatesAsOf.slice(0, 10)}; a scan without --tickets reuses them`);
  for (const x of s.stores) console.log(`Other store ${x.store}: ${x.read ? `${x.notes} notes read${x.pastReview ? `, ${x.pastReview} past the review age` : ""}` : `not read (${x.why ?? "format not recognised"})`}`);
  for (const p of s.projects) {
    console.log(`\n${p.project}`);
    console.log(`  ${p.notes} notes, ${p.indexes} index files, ${fmtBytes(p.bytes)} · ${Object.entries(p.byType).map(([k, v]) => `${v} ${k}`).join(", ")}`);
    console.log(`  provenance grades  A ${p.grades.A ?? 0} · B ${p.grades.B ?? 0} · C ${p.grades.C ?? 0} · D ${p.grades.D ?? 0}   (origin recorded ${p.originKnown}, inferred ${p.originInferred})`);
    if (p.index) console.log(`  MEMORY.md  ${p.index.bytes} bytes, ${p.index.lines} lines, ${p.index.budgetPct}% of load limit · ${p.unreachable} notes unreachable from it`);
    console.log(`  review queue  ${p.queue} notes at score 4+`);
    for (const [check, n] of Object.entries(p.findings)) console.log(`    ${pad(n, 5)} ${check}`);
  }
  console.log(`\nDecisions logged: ${s.decisionsLogged} · pending apply: ${s.pendingDecisions}${s.proposalsWaiting ? ` · proposals waiting: ${s.proposalsWaiting}` : ""}`);
}

async function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  const args = parseArgs(rest);
  const json = Boolean(args.json);
  const cfg = loadConfig();

  switch (cmd) {
    case undefined:
    case "help":
    case "--help":
    case "-h":
      return print(HELP);

    case "sources": {
      const src = inventory(cfg);
      if (json) return print(src);
      let layer = "";
      for (const s of src) {
        if (s.layer !== layer) console.log(`\n${(layer = s.layer).toUpperCase()}`);
        const span = s.from && s.from !== s.to ? `${s.from} to ${s.to}` : (s.to ?? "");
        console.log(`  ${pad(s.what, 58)} ${pad(s.files + " files", 12)} ${pad(s.bytes < 0 ? "?" : fmtBytes(s.bytes), 10)} ${span}`);
        if (s.note) console.log(`      ${s.note}`);
      }
      return;
    }

    case "scan": {
      const scheduled = Boolean(args.scheduled);
      const res = await api.scan(cfg, { projects: str(args.project) ? [str(args.project)!] : undefined, transcripts: args.transcripts !== false, gh: Boolean(args.gh), tickets: Boolean(args.tickets), scheduled, log: json || scheduled ? undefined : (m) => console.error(m) });
      if (json) return print(res);
      // Nobody watches a scheduled scan: one dated line, for the log file its output goes to.
      if (scheduled) {
        const t = res.transcripts;
        return print(`${new Date().toISOString().slice(0, 19)}Z ${res.skipped ? "skipped: another scan was running" : `scan: ${t.digested} transcript(s) read, ${t.added} new, ${t.gone} gone; ${res.projects.reduce((n, p) => n + p.notes, 0)} notes`}`);
      }
      console.log(`Transcripts: ${res.transcripts.files} on disk, ${res.transcripts.digested} read now, ${res.transcripts.kept} unchanged, ${res.transcripts.gone} gone since last scan.`);
      console.log(`Prompts on record: ${res.prompts}. Tools catalogued: ${res.tools}.`);
      for (const p of res.projects) console.log(`  ${pad(p.project, 62)} ${pad(p.notes + " notes", 11)} ${p.findings} findings${p.repo ? "" : "  (repo not found: path checks skipped)"}`);
      for (const s of res.stores ?? []) console.log(`  ${pad(`other store: ${s.store}`, 62)} ${s.read ? `${s.notes} notes read, nothing written` : `not read: ${s.why ?? "format not recognised"}`}`);
      return;
    }

    case "schedule": {
      const fmt = str(args.format);
      const sched = api.scheduleEntry(cfg, { at: str(args.at), format: fmt as "launchd" | "cron" | undefined });
      if (json) return print(sched);
      if (args.print) return print(sched.entry);
      console.log(`This ${sched.format === "launchd" ? "launchd agent" : "crontab line"} runs \`librarian scan --scheduled\` once a day. The scan is incremental, makes no network call, and steps aside if another scan is running. Nothing has been installed.\n`);
      console.log(sched.entry);
      console.log(`\nTo install it:\n${sched.install.map((l) => `  ${l}`).join("\n")}`);
      console.log(`\nTo remove it:\n${sched.remove.map((l) => `  ${l}`).join("\n")}`);
      if (sched.runtimePinned) console.log(`\n${RUNTIME_PINNED}`);
      console.log(`\nIts output goes to ${tildify(sched.log)}; every scan is also recorded in ${tildify(join(cfg.dataDir, "scans.jsonl"))}. \`librarian doctor\` shows when a scheduled scan last ran.`);
      return;
    }

    case "audit": {
      if (!existsSync(join(cfg.dataDir, "index.sqlite")) || args.scan) await api.scan(cfg, { gh: Boolean(args.gh), log: (m) => console.error(m) });
      const out = writeReports(cfg);
      if (json) return print({ ...out, status: api.status(cfg) });
      printStatus(cfg);
      console.log(`\nReport written to ${tildify(out.dir)}: ${out.files.join(", ")}`);
      return;
    }

    case "status": {
      if (args.checks) {
        const rows = api.checkPrecision(cfg);
        if (json) return print(rows);
        if (!rows.length) return print("No decision on record names the checks that had fired. New decisions do; `librarian backfill` completes older ones from the report of their day.");
        return print(precisionTable(rows));
      }
      return json ? print(api.status(cfg)) : printStatus(cfg);
    }

    case "backfill": {
      const res = api.backfillChecks(cfg, { dryRun: Boolean(args["dry-run"]) });
      if (json) return print(res);
      const would = args["dry-run"] ? "Would record" : "Recorded";
      const sources = countBy(res.recorded, (r) => r.source);
      console.log(`${would} the checks for ${res.recorded.length} decision(s)${res.recorded.length ? `: ${Object.entries(sources).map(([k, v]) => `${v} from ${k}`).join(", ")}` : ""}.`);
      if (res.unresolved.length) console.log(`${res.unresolved.length} decision(s) have no report on or before their day and stay as they are: ${res.unresolved.slice(0, 8).map((u) => `${u.file} (${u.date})`).join(", ")}${res.unresolved.length > 8 ? ", …" : ""}`);
      if (res.recorded.length) console.log("`librarian status --checks` shows the table.");
      return;
    }

    case "queue": {
      const check = str(args.check);
      const items = api.queue(cfg, { project: projectArg(cfg, args), top: num(args.top) ?? 20, action: str(args.action), check, minScore: num(args.min) ?? (check ? 0 : 1) });
      if (json) return print(items.map(({ provenance, ...i }) => ({ ...i, grade: provenance.grade, origin: provenance.origin })));
      if (!items.length && check) return print(`No note has a \`${check}\` finding.`);
      for (const i of items) {
        console.log(`${pad(i.score, 4)} ${pad(i.action, 20)} ${i.file}  (${i.type ?? "untyped"}, ${i.ageDays}d, grade ${i.provenance.grade})`);
        for (const f of i.findings.filter((f) => f.severity !== "info" || (check && f.check.startsWith(check)))) console.log(`       - ${f.check}: ${f.detail}`);
      }
      return;
    }

    case "note": {
      const ref = args._[0];
      if (!ref) throw new Error("Usage: librarian note <file-or-name>");
      const n = api.noteInfo(cfg, ref, { project: str(args.project) ? projectArg(cfg, args) : undefined });
      if (!n) throw new Error(`No note matches "${ref}".`);
      if (json) return print(n);
      const p = n.provenance;
      console.log(`${n.file}  (${n.project})\n  ${n.type ?? "untyped"} · ${n.bytes} bytes · last touched ${n.touched.slice(0, 10)} (${n.ageDays} days ago) · created ${n.born.slice(0, 10)}`);
      if (n.description) console.log(`  ${n.description}`);
      console.log(`\nProvenance: grade ${p.grade}`);
      console.log(`  origin    ${p.origin ? `session ${p.origin.session} (${p.origin.confidence}, from ${p.origin.source})${p.sessionTitle ? ` "${p.sessionTitle}"` : ""}` : "unknown"}`);
      if (p.trigger) console.log(`  asked     ${p.trigger.ts.slice(0, 16).replace("T", " ")}  "${p.trigger.text.replace(/\s+/g, " ").slice(0, 160)}"`);
      console.log(`  evidence  ${p.evidence.prs} PRs, ${p.evidence.tickets} tickets, ${p.evidence.commits} commits, ${p.evidence.paths} paths, ${p.evidence.urls} URLs${p.evidence.why ? ", states why" : ""} · latest date stated ${p.lastDated}`);
      if (p.writes.length) console.log(`  writes    ${p.writes.length} seen in transcripts, last ${p.writes[p.writes.length - 1]!.ts.slice(0, 10)}`);
      if (n.flags.length) console.log(`\nFlags:\n${n.flags.map((f) => `  [${f.kind} ${f.date}] ${f.text}`).join("\n")}`);
      if (n.findings.length) console.log(`\nFindings (score ${n.score}, consider: ${n.action}):\n${n.findings.map((f) => `  ${pad(f.severity, 5)} ${f.check}: ${f.detail}`).join("\n")}`);
      if (n.decisions.length) console.log(`\nDecisions:\n${n.decisions.map((d) => `  ${d.ts.slice(0, 10)} ${d.event}${"action" in d ? ` ${d.action}: ${d.reason}` : ""}`).join("\n")}`);
      console.log(`\nPath: ${n.path}`);
      return;
    }

    case "unsaved": {
      const items = api.unsavedLessons(cfg, { sinceDays: num(args.days) ?? 30, k: num(args.top) ?? 30, project: str(args.project) });
      if (json) return print(items);
      for (const u of items) console.log(`${u.ts.slice(0, 16).replace("T", " ")}  ${pad(u.kind, 10)} ${u.session.slice(0, 8)}  ${u.text.replace(/\s+/g, " ").slice(0, 150)}`);
      return;
    }

    case "reflect": {
      const items = api.reflectCandidates(cfg, { sinceDays: num(args.days) ?? 30, k: num(args.top) ?? 40, project: str(args.project) });
      if (json) return print(items);
      if (!items.length) return print("No candidate: nothing the sessions of this window left unsaved is waiting for a reader.");
      for (const c of items) {
        console.log(`${c.id}  ${pad(c.kind, 13)} ${c.ts.slice(0, 16).replace("T", " ")}  session ${c.session.slice(0, 8)}${c.title ? `  "${c.title.slice(0, 60)}"` : ""}${c.calls ? `  (${c.calls.looked} reading calls, ${c.calls.changed} edits)` : ""}${c.also?.length ? `  its last prompt also reads as a ${c.also.map((k) => (k === "durable" ? "standing rule" : k)).join(" and a ")}` : ""}`);
        for (const p of c.context) console.log(`    ${p.here ? ">" : " "} ${p.text.replace(/\s+/g, " ").slice(0, 150)}`);
        console.log(`      ${c.transcript ? `transcript: ${tildify(c.transcript)}` : "transcript deleted: only these prompts are left"}`);
      }
      console.log(`\n${items.length} candidate(s). A reader judges each and stages a note with \`librarian propose\`, or drops it with \`librarian reject <id> --reason\`. Nothing here has been written to memory.`);
      return;
    }

    case "propose": {
      const src = args._[0];
      if (!src) throw new Error("Usage: librarian propose <notes.json | ->");
      const rows = readProposals(src === "-" ? await Bun.stdin.text() : readFileSync(src, "utf8"), src === "-" ? "the input" : src);
      const by = str(args.by);
      const staged: api.Proposal[] = [];
      const dropped: string[] = [];
      for (const r of rows) {
        if (r.reject) dropped.push(api.rejectProposal(cfg, r.candidate, String(r.reject), { by: r.by ?? by }).candidate);
        else staged.push(api.propose(cfg, { candidate: r.candidate, name: r.name, description: r.description, type: r.type, body: r.body, file: r.file || undefined, by: r.by ?? by }));
      }
      if (json) return print({ staged, dropped });
      for (const p of staged) console.log(`${p.id}  ${pad(p.verdict, 16)} ${p.file}${p.updates ? `  -> updates ${p.updates}` : ""}`);
      console.log(`Staged ${staged.length} proposal(s) in ${tildify(join(cfg.dataDir, "proposals"))}${dropped.length ? `; dropped ${dropped.length} candidate(s)` : ""}. Memory is unchanged: \`librarian accept <proposal>\` writes one.`);
      return;
    }

    case "proposals": {
      const list = api.listProposals(cfg).filter((p) => !str(args.project) || p.project === projectArg(cfg, args));
      if (json) return print(list);
      if (!list.length) return print("No proposal is waiting.");
      for (const p of list) {
        console.log(`${p.id}  ${pad(p.verdict, 16)} ${p.file}  (${p.type}, proposed ${p.proposedAt.slice(0, 10)} by ${p.by})`);
        console.log(`    ${p.description}`);
        console.log(`    from session ${p.session.slice(0, 8)}, ${p.promptAt.slice(0, 10)}: "${p.sourcePrompt.slice(0, 120)}"`);
        if (p.updates) console.log(`    would be added to ${p.updates}`);
        else if (p.related.length) console.log(`    read first: ${p.related.join(", ")}`);
      }
      return;
    }

    case "accept": {
      const ref = args._[0];
      if (!ref) throw new Error("Usage: librarian accept <proposal> [--into note.md] [--new]");
      const res = api.acceptProposal(cfg, ref, { into: str(args.into), asNew: Boolean(args.new) });
      if (json) return print(res);
      if (res.backup) console.log(`Backup: ${tildify(res.backup)}`);
      return print(res.updated ? `Added to ${res.updated} under a dated heading, with the prompt it came from.` : `Wrote ${res.wrote} and its line in MEMORY.md.`);
    }

    case "reject": {
      const ref = args._[0];
      if (!ref) throw new Error('Usage: librarian reject <proposal-or-candidate> --reason "…"');
      const res = api.rejectProposal(cfg, ref, str(args.reason) ?? "", { by: str(args.by) });
      return print(json ? res : `Rejected${res.file ? ` ${res.file}` : ""}: candidate ${res.candidate} will not be listed again.`);
    }

    case "recall": {
      const q = args._.join(" ");
      if (!q) throw new Error("Usage: librarian recall <query>");
      if (args.sessions) {
        const hits = api.recallPrompts(cfg, q, { k: num(args.k) ?? 10 });
        return json ? print(hits) : hits.forEach((h) => console.log(`${h.ts.slice(0, 16).replace("T", " ")}  ${h.session.slice(0, 8)}  ${h.text.replace(/\s+/g, " ")}`));
      }
      const hits = api.recall(cfg, q, { project: str(args.project) ? projectArg(cfg, args) : undefined, k: num(args.k) ?? 8 });
      if (json) return print(hits);
      for (const h of hits) {
        console.log(h.source ? `[${h.source}] ${h.file}  (${h.ageDays}d old, held by another harness)` : `${h.file}  (${h.type ?? "untyped"}, ${h.ageDays}d old, grade ${h.grade})`);
        console.log(`    ${h.description ?? h.snippet}`);
        for (const c of h.cautions) console.log(`    ! ${c}`);
      }
      if (!hits.length) console.log("No note matches.");
      return;
    }

    case "check": {
      const src = args._[0];
      if (!src) throw new Error("Usage: librarian check <draft-file | ->");
      const draft = src === "-" ? await Bun.stdin.text() : readFileSync(src, "utf8");
      const res = api.checkDraft(cfg, draft, { project: projectArg(cfg, args) });
      if (json) return print(res);
      for (const r of res.related) console.log(`${r.file}  (${r.ageDays}d old, grade ${r.grade})\n    ${r.description ?? ""}\n    ${r.why.join("; ")}${r.flags.map((f) => `\n    ! flagged ${f}`).join("")}`);
      console.log(`\n${res.advice}`);
      return;
    }

    case "tools": {
      const query = args._.join(" ") || undefined;
      const list = api.tools(cfg, { query, intent: str(args.intent), kind: str(args.kind), status: str(args.status), k: num(args.top) ?? (query ? 12 : undefined) });
      if (json) return print(list);
      if (args.summary) return print(api.catalogSummary(cfg));
      let intent = "";
      for (const e of list) {
        if (!query && e.intent !== intent) console.log(`\n${(intent = e.intent).toUpperCase()}`);
        console.log(`  ${pad(e.name, 34)} ${pad(e.kind, 11)} ${pad(e.usage.calls + " calls", 12)} ${pad(e.status.join(","), 22)} ${query ? e.intent : e.scope}`);
        if (query) console.log(`      ${(e.description ?? "").replace(/\s+/g, " ").slice(0, 150)}\n      call: ${e.invoke ?? "?"}`);
      }
      return;
    }

    case "decide": {
      const project = projectArg(cfg, args);
      const by = str(args.by) ?? "librarian";
      // A decision that names what is wrong is also written into the note, where the next reader will see it.
      const record = (d: Parameters<typeof api.decide>[1]) => {
        const e = api.decide(cfg, d);
        if (e.action === "contradiction" && e.other) {
          api.flagNote(cfg, project, e.file, "contradiction", `disagrees with ${e.other}: ${e.reason}`);
          api.flagNote(cfg, project, e.other, "contradiction", `disagrees with ${e.file}: ${e.reason}`);
        }
        if (e.action === "refresh") for (const claim of e.staleClaims ?? []) api.flagNote(cfg, project, e.file, "stale", claim);
        // Said on the error stream, so a file of verdicts can be logged in one go and its JSON output stays clean.
        for (const c of d.falseAlarms ?? []) if (!e.falseAlarms?.includes(c)) console.error(`Left out: ${c} had no finding on ${e.file}, so it cannot be a false alarm there.`);
        return e;
      };
      if (args.batch) {
        const logged = readVerdicts(String(args.batch)).map((v) => record({ ...v, project, by: v.by ?? by }));
        if (json) return print(logged);
        const n = countBy(logged, (d) => d.action);
        const wrong = logged.reduce((sum, d) => sum + (d.falseAlarms?.length ?? 0), 0);
        console.log(`Logged ${logged.length} decision(s): ${Object.entries(n).map(([k, v]) => `${v} ${k}`).join(", ")}.${wrong ? ` ${wrong} finding(s) named as false alarms.` : ""}`);
        const waiting = api.pendingDecisions(cfg, project).length;
        if (waiting) console.log(`${waiting} wait for \`librarian apply\` (try --dry-run first).`);
        return;
      }
      const [file, action] = args._;
      if (!file || !action) throw new Error('Usage: librarian decide <file> <action> --reason "…"  |  librarian decide --batch <verdicts.json>');
      const lessons = args.lessons ? readLessons(String(args.lessons)) : undefined;
      const staleClaims = args.stale === undefined ? undefined : [args.stale].flat().map(String);
      const falseAlarms = args["false-alarm"] === undefined ? undefined : [args["false-alarm"]].flat().flatMap((s) => String(s).split(",")).map((s) => s.trim()).filter(Boolean);
      const d = record({ project, file, action: action as Action, reason: str(args.reason) ?? "", evidence: str(args.evidence), other: str(args.into) ?? str(args.with), lessons, staleClaims, falseAlarms, description: str(args.description), confidence: str(args.confidence) as "high" | "medium" | "low" | undefined, by });
      const executed = ["archive", "demote", "merge", "distill"].includes(d.action);
      return print(json ? d : `Logged ${d.action} for ${d.file} (${d.id}).${executed ? " Run `librarian apply` to execute it." : ""}`);
    }

    case "backup":
      return print(`Backup: ${tildify(api.backupMemory(cfg, projectArg(cfg, args)))}`);

    case "flag": {
      const [file, kind, ...text] = args._;
      if (!file || !kind || !text.length) throw new Error('Usage: librarian flag <file> <stale|contradiction|unverified> "<text>"');
      const res = api.flagNote(cfg, projectArg(cfg, args), file, kind as FlagKind, text.join(" "));
      return print(json ? res : res.added ? `Flag added: ${res.line}` : "That flag is already there.");
    }

    case "unflag": {
      const [file, kind] = args._;
      if (!file) throw new Error('Usage: librarian unflag <file> [kind] [--text "<part of one flag>"]');
      const removed = api.unflagNote(cfg, projectArg(cfg, args), file, kind as FlagKind | undefined, new Date(), str(args.text));
      return print(removed || !str(args.text) ? `Removed ${removed} flag(s).` : `No flag on ${file} contains "${str(args.text)}". \`librarian note ${file}\` shows the flags it has.`);
    }

    case "apply": {
      const project = projectArg(cfg, args);
      const only = args.only === undefined ? args._ : [args.only].flat().map(String);
      const res = api.applyDecisions(cfg, project, { dryRun: Boolean(args["dry-run"]), only });
      if (json) return print(res);
      if (!res.applied.length) return print("Nothing pending.");
      if (res.backup) console.log(`Backup: ${tildify(res.backup)}`);
      const would = args["dry-run"] ? "would " : "";
      for (const a of res.applied) {
        const d = a.decision;
        const edits = Object.entries(a.indexes).map(([f, links]) => `${f} (${links.length})`).join(", ");
        const kept = (d.lessons ?? []).filter((l) => !l.alreadyIn).length;
        const what =
          a.skipped ? `skipped, ${a.skipped}`
          : d.action === "distill" && !d.other ? `rewritten in place with ${kept} lesson(s); full text archived`
          : d.other && d.action !== "archive" ? `${kept} lesson(s) carried into ${d.other}; note archived`
          : d.action === "archive" && d.other ? `archived; what lasts is in ${d.other}`
          : d.action === "demote" ? "left in place, taken out of the indexes"
          : "archived";
        console.log(`${would}${d.action} ${d.file}: ${what}${edits ? ` · index entries removed from ${edits}` : ""}`);
        if (a.relinked) console.log(`    links ${would ? "would be " : ""}pointed at ${d.other} in: ${Object.entries(a.relinked).map(([f, n]) => `${f} (${n})`).join(", ")}`);
        if (a.linkedFrom) console.log(`    still linked from: ${a.linkedFrom.join(", ")} (left as they are; the audit marks them)`);
      }
      if (!args["dry-run"]) console.log("Undo any of these with `librarian restore <file>`. A rewritten note keeps its index line, and its description unless the decision gave a new one: reword what no longer fits.");
      return;
    }

    case "relink": {
      const [from, to] = args._;
      if (!from || !to) throw new Error("Usage: librarian relink <archived.md> <target.md> [--dry-run]");
      const touched = api.relinkNotes(cfg, projectArg(cfg, args), from, to, { dryRun: Boolean(args["dry-run"]) });
      if (json) return print(touched);
      const list = Object.entries(touched);
      if (!list.length) return print(`No note links to ${from}.`);
      return print(`${args["dry-run"] ? "Would point" : "Pointed"} links to ${from} at ${to} in: ${list.map(([f, n]) => `${f} (${n})`).join(", ")}`);
    }

    case "restore": {
      const file = args._[0];
      if (!file) throw new Error("Usage: librarian restore <file>");
      const res = api.restoreNote(cfg, projectArg(cfg, args), file);
      if (json) return print(res);
      console.log(`Restored to ${tildify(res.restoredTo)}.${res.replaced ? ` The distilled version was kept at ${tildify(res.replaced)}.` : ""}`);
      const entries = Object.entries(res.formerIndexEntries);
      if (entries.length) console.log(`It was linked from: ${entries.map(([f, l]) => `${f}: ${l.join(" ")}`).join(" | ")}\nRe-add the link where it belongs.`);
      return;
    }

    case "mcp":
      await import("./mcp.ts");
      return;

    case "doctor": {
      const lines: string[] = [];
      const ok = (cond: boolean, yes: string, no: string) => lines.push(`${cond ? "ok  " : "!!  "} ${cond ? yes : no}`);
      ok(typeof Bun !== "undefined", `Bun ${Bun.version}`, "not running under Bun");
      ok(Bun.spawnSync(["sh", "-c", "command -v openspec"]).exitCode === 0, "openspec on PATH", "openspec not on PATH: specs cannot be validated here");
      ok(Bun.spawnSync(["sh", "-c", "command -v gh"]).exitCode === 0, "gh on PATH (needed only for scan --gh)", "gh not on PATH: scan --gh will find nothing");
      ok(existsSync(cfg.claudeHome), `Claude home at ${tildify(cfg.claudeHome)}`, `no Claude home at ${tildify(cfg.claudeHome)}`);
      ok(existsSync(join(cfg.claudeHome, "history.jsonl")), "prompt history present", "no prompt history: provenance can only come from transcripts");
      ok(existsSync(configPath()), `machine config at ${tildify(configPath())}`, `no machine config at ${tildify(configPath())} (optional: defaults are used)`);
      ok(existsSync(join(cfg.dataDir, "index.sqlite")), `index at ${tildify(cfg.dataDir)}`, "no index yet: run `librarian scan`");
      const health = api.scanHealth(cfg);
      lines.push(`note transcripts are kept ${health.retentionDays} days; scan at least that often, or session digests are lost with them`);
      if (health.lastScan) ok(!health.late, `last scan ${health.ageDays} day(s) ago; ${health.undigested} transcript(s) not digested yet`, health.warning ?? "");
      else if (health.warning) lines.push(`!!   ${health.warning}`);
      ok(Boolean(health.lastScheduled), `a scheduled scan last ran ${health.lastScheduled?.slice(0, 16).replace("T", " ")} UTC`, "no scheduled scan on record: `librarian schedule` prints an entry that runs one daily");
      try {
        for (const p of api.status(cfg).projects) lines.push(`${projectRepo(cfg, p.project) ? "ok  " : "!!  "} ${p.project} -> ${projectRepo(cfg, p.project) ?? "repo not found; set projects[key].repo in the machine config"}`);
      } catch {
        // not scanned yet
      }
      return print(lines.join("\n"));
    }

    default:
      throw new Error(`Unknown command "${cmd}". Run \`librarian help\`.`);
  }
}

main().catch((e) => {
  console.error(`librarian: ${(e as Error).message}`);
  process.exit(1);
});
