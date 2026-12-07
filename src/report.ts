import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { catalogSummary, queue, status, tools, unsavedLessons, type QueueItem, type Status } from "./api.ts";
import type { ToolEntry } from "./catalog.ts";
import { ensureDataDir, memoryDir, type Config } from "./config.ts";
import { checkPrecision, distilledBody, inboundLinks, MIN_DECISIONS, pendingDecisions, type CheckPrecision } from "./librarian.ts";
import { parseFrontmatter } from "./frontmatter.ts";
import { inventory } from "./sources.ts";
import { countBy, fmtBytes, isoDay, tildify } from "./util.ts";

const CHECK_MEANING: Record<string, string> = {
  "stale.missing-path": "cites a repo path that no longer exists",
  "stale.work-landed": "project note whose pull requests are all merged or closed",
  "stale.worktree-gone": "points at a worktree that has been removed",
  "stale.age": "untouched past the review age for its type",
  "stale.volatile-language": "old note still saying \"currently\", \"pending\", \"today\"…",
  "stale.pr-state": "speaks of open work, but its pull requests are closed",
  "stale.missing-evidence": "cites a local file that is gone",
  "duplicate.near": "nearly the same text as another note",
  "contradiction.candidate": "same subject as another note, neither cites the other",
  "contradiction.self-correction": "records a changed belief",
  "stale.symbol-moved": "on trial: names a symbol in a file that no longer has it; the name occurs elsewhere",
  "stale.symbol-gone": "on trial: names a symbol or a line that is no longer in the file, nor anywhere else",
  "stale.ticket-state": "on trial: speaks of open work on a ticket the tracker reports as closed",
  "stale.tool-option": "on trial: quotes an option the tool's help does not list",
  "structure.orphan": "not reachable from MEMORY.md",
  "structure.dangling-link": "links to a file that does not exist",
  "structure.link-to-archived": "links to a note the librarian archived",
  "structure.oversized": "larger than one fact should need",
  "structure.index-budget": "MEMORY.md near or over the load limit",
  "structure.index-dense": "MEMORY.md has very long lines",
  "structure.no-frontmatter": "no frontmatter",
  "structure.no-description": "no description",
  "structure.no-type": "no type",
  "structure.legacy-type": "type in the old place",
  "structure.type-mismatch": "filename and frontmatter disagree on type",
  "structure.name-collision": "same name as another note",
  "structure.no-index": "notes exist but no MEMORY.md",
};

const table = (head: string[], rows: Array<Array<string | number>>): string =>
  [`| ${head.join(" | ")} |`, `| ${head.map(() => "---").join(" | ")} |`, ...rows.map((r) => `| ${r.map((c) => String(c).replace(/\|/g, "\\|")).join(" | ")} |`)].join("\n");

/** How often a reader who read the note agreed that a check's nomination needed action. */
export function precisionTable(rows: CheckPrecision[]): string {
  return table(
    ["check", "notes ruled on", "reader acted", "share", "false alarms", "verdicts", "weight"],
    rows.map((p) => [
      p.check,
      p.decisions,
      p.acted,
      `${Math.round(100 * p.precision)}%`,
      p.falseAlarms,
      Object.entries(p.verdicts).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${v} ${k}`).join(", "),
      p.measured ? `${p.weight} (fixed ${p.fixedWeight})` : p.fixedWeight ? `${p.fixedWeight} (fixed; ${MIN_DECISIONS - p.decisions > 0 ? `${MIN_DECISIONS - p.decisions} more to measure` : "measured"})` : "0 (not scored)",
    ]),
  );
}

export function auditMarkdown(cfg: Config, s: Status, perProject: Map<string, QueueItem[]>, now: Date): string {
  const out: string[] = [`# Memory audit, ${isoDay(now)}`, ""];
  const w = s.window;
  out.push(
    `Scanned ${s.lastScan?.slice(0, 16).replace("T", " ")} UTC. Transcripts on record: ${w?.transcripts ?? 0} files from ${w?.sessions ?? 0} sessions, ${w?.from?.slice(0, 10) ?? "?"} to ${w?.to?.slice(0, 10) ?? "?"}` +
      (w?.deleted ? ` (${w.deleted} already deleted by the harness; their digests are kept).` : ".") +
      ` Pull-request states: ${!s.prStatesAsOf ? "never looked up" : s.prStatesChecked ? `looked up in this scan (${s.prStatesAsOf.slice(0, 10)})` : `reused from the lookup of ${s.prStatesAsOf.slice(0, 10)}`}.`,
    "",
  );
  if (s.scan.warning) out.push(`**Late scan.** ${s.scan.warning}`, "");
  for (const p of s.projects) {
    out.push(`## ${p.project}`, "");
    const g = p.grades;
    out.push(
      `- **${p.notes} notes**, ${p.indexes} index files, ${fmtBytes(p.bytes)}. By type: ${Object.entries(p.byType).map(([k, v]) => `${v} ${k}`).join(", ")}.`,
      `- **Provenance**: ${g.A ?? 0} grade A (origin, evidence and a date), ${g.B ?? 0} B, ${g.C ?? 0} C, ${g.D ?? 0} D (nothing to trace). Origin session recorded for ${p.originKnown}, inferred from the prompt history for ${p.originInferred}, unknown for ${p.notes - p.originKnown - p.originInferred}.`,
    );
    if (p.index) out.push(`- **Injected index**: MEMORY.md is ${p.index.bytes} bytes in ${p.index.lines} lines, ${p.index.budgetPct}% of the ${cfg.indexBudget.bytes}-byte load limit. ${p.unreachable} notes cannot be reached from it.`);
    out.push(`- **Review queue**: ${p.queue} notes score 4 or more.`, "");
    const rows = Object.entries(p.findings).map(([check, n]) => [check, n, CHECK_MEANING[check] ?? ""]);
    if (rows.length) out.push(table(["check", "notes", "meaning"], rows), "");
    const q = perProject.get(p.project) ?? [];
    if (q.length) {
      out.push(`### Top of the queue`, "");
      out.push(
        table(
          ["score", "note", "type", "age (days)", "grade", "consider", "why"],
          q.map((i) => [i.score, i.file, i.type ?? "", i.ageDays, i.provenance.grade, i.action, [...new Set(i.findings.filter((f) => f.severity !== "info").map((f) => f.check))].join(", ")]),
        ),
        "",
      );
    }
  }
  if (s.stores.length) {
    out.push("## Memory held by other harnesses", "");
    out.push("Read only, never written. `recall` searches these notes and marks each hit with its store. No check runs on them: this kit cannot tell which repo one speaks of.", "");
    out.push(table(["store", "file", "read", "notes", "past the review age", "newest"], s.stores.map((x) => [x.store, tildify(x.path), x.read ? "yes" : `no: ${x.why ?? "format not recognised"}`, x.notes, x.pastReview, x.newest?.slice(0, 10) ?? ""])), "");
  }
  const precision = checkPrecision(cfg);
  if (precision.length) {
    out.push("## How often a reader agreed with each check", "");
    out.push(`Of the notes a check had nominated and a reader then ruled on, the share ruled anything other than keep. From ${MIN_DECISIONS} decisions on, a check's weight in the score is half its fixed weight and half this share on the same scale.`, "");
    out.push(precisionTable(precision), "");
  }
  return out.join("\n");
}

export function catalogMarkdown(entries: ToolEntry[], summary: ReturnType<typeof catalogSummary>, now: Date): string {
  const out: string[] = [`# Tool catalog, ${isoDay(now)}`, ""];
  const w = summary.window as any;
  out.push(`${summary.total} entries. Usage counted over ${w.sessions ?? 0} sessions, ${String(w.from ?? "?").slice(0, 10)} to ${String(w.to ?? "?").slice(0, 10)}.`, "");
  out.push(`By kind: ${Object.entries(summary.byKind).map(([k, v]) => `${v} ${k}`).join(", ")}.`, "");
  if (summary.recommendations.length) {
    out.push("## What to do", "");
    summary.recommendations.forEach((r, i) => out.push(`${i + 1}. ${r}`));
    out.push("");
  }
  const intents = [...new Set(entries.map((e) => e.intent))].sort();
  for (const intent of intents) {
    const group = entries.filter((e) => e.intent === intent && e.kind !== "instructions");
    if (!group.length) continue;
    out.push(`## ${intent}`, "");
    out.push(
      table(
        ["tool", "kind", "scope", "calls", "sessions", "errors", "last used", "status"],
        group.map((e) => [e.name, e.kind, e.scope, e.usage.calls, e.usage.sessions, e.usage.errors, e.usage.last?.slice(0, 10) ?? "", e.status.join(", ")]),
      ),
      "",
    );
  }
  const instr = entries.filter((e) => e.kind === "instructions");
  if (instr.length) {
    out.push("## Loaded into every session", "");
    out.push(table(["file", "scope", "size"], instr.map((e) => [e.locations?.[0] ?? e.name, e.scope, fmtBytes(Number(e.detail?.bytes ?? 0))])), "");
  }
  return out.join("\n");
}

/** Write the dated report folder and return where it is. */
const noteNameOf = (path: string): string | undefined => {
  const n = parseFrontmatter(readFileSync(path, "utf8")).data.name;
  return typeof n === "string" && n ? n : undefined;
};

/**
 * What `apply` would do, written out in full so a person can read every change before allowing it:
 * the reason, the evidence, and for a rewrite the exact text the note would be reduced to.
 */
export function pendingMarkdown(cfg: Config, now: Date): string {
  const out: string[] = [`# Pending librarian decisions (${isoDay(now)})`, ""];
  const all = pendingDecisions(cfg);
  if (!all.length) return out.concat("Nothing is waiting.", "").join("\n");
  out.push("Nothing below has been done. `librarian apply --dry-run` lists these; `librarian apply [file…]` executes them after a backup; `librarian restore <file>` undoes one. To drop a decision, log a newer one for the same note (`librarian decide <file> keep --reason …`).", "");
  for (const project of [...new Set(all.map((d) => d.project))]) {
    const mine = all.filter((d) => d.project === project);
    out.push(`## ${project}`, "", `${Object.entries(countBy(mine, (d) => d.action)).map(([k, v]) => `${v} ${k}`).join(", ")}`, "");
    for (const d of mine) {
      const path = join(memoryDir(cfg, project), d.file);
      const size = existsSync(path) ? statSync(path).size : 0;
      const kept = (d.lessons ?? []).filter((l) => !l.alreadyIn);
      out.push(`### ${d.action}: ${d.file}`, "", `- Now: ${fmtBytes(size)}${d.confidence ? ` · reader's confidence: ${d.confidence}` : ""} · decided by ${d.by}`, `- Why: ${d.reason}`);
      if (d.evidence) out.push(`- Checked: ${d.evidence}`);
      // Who else relies on this note is part of the case for or against moving it.
      const inbound = existsSync(path) && d.action !== "distill" ? inboundLinks(memoryDir(cfg, project), d.file, noteNameOf(path)).filter((f) => f !== "MEMORY.md" && !/^index[_-]/i.test(f)) : [];
      if (inbound.length) out.push(`- Linked from ${inbound.length} other note(s): ${inbound.join(", ")}${d.action === "merge" ? " (the links will follow the merge)" : " (they will be left pointing at nothing; consider a distill instead)"}`);
      if (d.action === "distill" && !d.other) {
        const text = distilledBody(d, size, join(cfg.dataDir, "archive", project, d.file), now);
        out.push(`- After: ${fmtBytes(Buffer.byteLength(text))}, same file name. ${d.description ? `The description becomes: "${d.description}"` : "The description stays as it is."} The body becomes:`, "", ...text.trimEnd().split("\n").map((l) => `    ${l}`));
      } else if (d.other && d.action !== "archive") {
        out.push(`- After: archived; ${kept.length} line(s) appended to ${d.other}:`, "", ...kept.map((l) => `    - ${l.text}`));
      } else {
        out.push(`- After: ${d.action === "demote" ? "left in place, taken out of the indexes" : "moved to the archive and taken out of the indexes"}${d.other ? `; what lasts is in ${d.other}` : ""}`);
      }
      out.push("");
    }
  }
  return out.join("\n");
}

export function writeReports(cfg: Config, now = new Date()): { dir: string; files: string[] } {
  const dir = join(ensureDataDir(cfg), "reports", isoDay(now));
  mkdirSync(dir, { recursive: true });
  const s = status(cfg, now);
  const perProject = new Map(s.projects.map((p) => [p.project, queue(cfg, { project: p.project, top: 40, minScore: 4, now })]));
  const everything = s.projects.flatMap((p) => queue(cfg, { project: p.project, top: 100_000, minScore: 1, now }));
  const entries = tools(cfg);
  const summary = catalogSummary(cfg);
  const files: Record<string, string> = {
    "audit.md": auditMarkdown(cfg, s, perProject, now),
    "audit.json": JSON.stringify({ status: s, sources: inventory(cfg) }, null, 2),
    "queue.jsonl": everything.map((i) => JSON.stringify({ project: i.project, file: i.file, score: i.score, consider: i.action, type: i.type, ageDays: i.ageDays, grade: i.provenance.grade, findings: i.findings.map((f) => ({ check: f.check, severity: f.severity, detail: f.detail, related: f.related })) })).join("\n") + "\n",
    "CATALOG.md": catalogMarkdown(entries, summary, now),
    "catalog.json": JSON.stringify({ summary, entries }, null, 2),
    "pending.md": pendingMarkdown(cfg, now),
    "unsaved-lessons.jsonl": unsavedLessons(cfg, { k: 200, now }).map((u) => JSON.stringify(u)).join("\n") + "\n",
  };
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
  return { dir, files: Object.keys(files) };
}
