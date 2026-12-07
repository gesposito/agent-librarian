/**
 * The reflection pass: the half of memory upkeep that adds. Code gathers what sessions left unsaved and
 * stages what a reader proposes; a note reaches memory only when a proposal is accepted.
 *
 *   candidates (reflect)  ->  proposals in the data folder (propose)  ->  memory (accept)  |  dropped (reject)
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { checkDraft, unsavedLessons } from "./api.ts";
import { memoryDir, type Config, type NoteType } from "./config.ts";
import { parseFrontmatter } from "./frontmatter.ts";
import { appendLedger, backupMemory, readLedger, type ApplyEvent } from "./librarian.ts";
import { slug } from "./memory.ts";
import { openStore } from "./store.ts";
import type { Digest } from "./transcripts.ts";
import { isoDay, listDir, sha } from "./util.ts";

export type Candidate = {
  id: string;
  /** A standing rule, a correction, or a session of much reading that wrote no note. */
  kind: "durable" | "correction" | "investigation";
  session: string;
  /** The project whose memory folder a note from this session would go to. */
  project: string;
  /** Where the session ran. */
  cwd: string;
  ts: string;
  /** The prompt that makes this a candidate; for an investigation, the last thing asked. */
  text: string;
  title?: string;
  /** Prompts of the same session around it, oldest first. `here` marks the candidate's own. */
  context: Array<{ ts: string; text: string; here?: boolean }>;
  /** The transcript, when the harness has not deleted it yet: the reader should open it. */
  transcript?: string;
  /** For an investigation: how much the session read and how little it changed. */
  calls?: { looked: number; changed: number };
  /** For an investigation: its last prompt was also nominated as a rule or a correction. This one candidate stands for both. */
  also?: Array<"durable" | "correction">;
};

/** A session counts as an investigation from this many reading, searching and shell calls. */
export const INVESTIGATION_MIN_CALLS = 40;
const LOOK = ["tool:Read", "tool:Grep", "tool:Glob", "tool:Bash", "tool:LSP", "tool:WebFetch", "tool:WebSearch", "tool:Agent", "tool:Task"];
const CHANGE = ["tool:Edit", "tool:Write", "tool:MultiEdit", "tool:NotebookEdit"];

const candidateId = (session: string, ts: string, kind: string): string => sha(`${session}|${ts}|${kind === "investigation" ? kind : "prompt"}`);

const proposalsDir = (cfg: Config): string => join(cfg.dataDir, "proposals");

/** Candidates a reader has dealt with: accepted, rejected, or waiting as a proposal. */
function handled(cfg: Config): Set<string> {
  const out = new Set<string>();
  for (const e of readLedger(cfg)) if ((e.event === "accept" || e.event === "reject") && typeof e.detail.candidate === "string") out.add(e.detail.candidate);
  for (const p of listProposals(cfg)) out.add(p.candidate);
  return out;
}

/**
 * What recent sessions left unsaved, each with enough of its session to judge it: standing rules and
 * corrections with no memory write after them, and sessions that read a lot and wrote no note at all.
 * Reads the index only.
 */
export function reflectCandidates(cfg: Config, opts: { sinceDays?: number; project?: string; k?: number; now?: Date; all?: boolean } = {}): Candidate[] {
  const now = opts.now ?? new Date();
  const sinceDays = opts.sinceDays ?? 30;
  const lessons = unsavedLessons(cfg, { sinceDays, k: 100_000, now });
  const db = openStore(cfg, { readonly: true });
  try {
    const rows = db.query("SELECT path, project, session, agent, present, json FROM digests").all() as Array<{ path: string; project: string; session: string; agent: string | null; present: number; json: string }>;
    const main = new Map<string, { project: string; path: string; present: boolean; digest: Digest }>();
    const wrote = new Set<string>();
    for (const r of rows) {
      const digest = JSON.parse(r.json) as Digest;
      if (digest.memoryWrites?.length) wrote.add(r.session);
      if (!r.agent) main.set(r.session, { project: r.project, path: r.path, present: Boolean(r.present), digest });
    }
    const prompts = db.prepare("SELECT ts, text FROM prompts WHERE session = ? ORDER BY ts");
    const around = (session: string, ts: string, before: number, after: number): Candidate["context"] => {
      // The prompt history is the longer record; a session it does not hold still has the prompts of its digest.
      const onRecord = prompts.all(session) as Array<{ ts: string; text: string }>;
      const all = (onRecord.length ? onRecord : (main.get(session)?.digest.prompts ?? []).map((p) => ({ ts: p.ts, text: p.text }))).filter((p) => !p.text.startsWith("/"));
      const i = all.findIndex((p) => p.ts === ts);
      if (i < 0) return all.slice(-before - after - 1).map((p) => ({ ts: p.ts, text: p.text }));
      return all.slice(Math.max(0, i - before), i + after + 1).map((p) => ({ ts: p.ts, text: p.text, here: p.ts === ts || undefined }));
    };

    const out: Candidate[] = [];
    for (const l of lessons) {
      const s = main.get(l.session);
      if (!s) continue;
      out.push({ id: candidateId(l.session, l.ts, l.kind), kind: l.kind, session: l.session, project: s.project, cwd: l.project, ts: l.ts, text: l.text, title: s.digest.title, context: around(l.session, l.ts, 2, 2), transcript: s.present ? s.path : undefined });
    }

    const since = new Date(+now - sinceDays * 86_400_000).toISOString();
    for (const [session, s] of main) {
      if (wrote.has(session) || !s.digest.lastTs || s.digest.lastTs < since) continue;
      const sum = (keys: string[]) => keys.reduce((n, k) => n + (s.digest.tools[k]?.calls ?? 0), 0);
      const [looked, changed] = [sum(LOOK), sum(CHANGE)];
      // Much reading and little changing: the session found something out. Whether it was worth a note is the reader's call.
      if (looked < INVESTIGATION_MIN_CALLS || changed * 4 > looked) continue;
      const context = around(session, "", 1, 3);
      const last = context[context.length - 1];
      out.push({ id: candidateId(session, s.digest.lastTs, "investigation"), kind: "investigation", session, project: s.project, cwd: s.digest.cwd ?? "", ts: s.digest.lastTs, text: last?.text ?? s.digest.title ?? "(no prompt on record)", title: s.digest.title, context, transcript: s.present ? s.path : undefined, calls: { looked, changed } });
    }

    // A prompt is listed once. An investigation is judged from its transcript, which holds the prompt too:
    // when its last prompt was also nominated as a rule or a correction, the investigation takes that in.
    const folded = new Set<string>();
    for (const c of out) {
      if (c.kind !== "investigation") continue;
      const last = c.context[c.context.length - 1];
      for (const o of out) {
        if (o.kind === "investigation" || o.session !== c.session || !last || o.ts !== last.ts) continue;
        c.also = [...new Set([...(c.also ?? []), o.kind])];
        folded.add(o.id);
      }
    }

    const skip = opts.all ? new Set<string>() : handled(cfg);
    const order = { durable: 0, correction: 1, investigation: 2 } as const;
    return out
      .filter((c) => !folded.has(c.id) && !skip.has(c.id) && (!opts.project || c.project === opts.project || c.cwd.includes(opts.project)))
      .sort((a, b) => order[a.kind] - order[b.kind] || b.ts.localeCompare(a.ts))
      .slice(0, opts.k ?? 40);
  } finally {
    db.close();
  }
}

export type ProposalInput = { candidate: string; name: string; description: string; type: NoteType; body: string; file?: string; by?: string };

export type Proposal = {
  id: string;
  candidate: string;
  project: string;
  /** The file the note would be written to in the project's memory folder. */
  file: string;
  name: string;
  description: string;
  type: NoteType;
  body: string;
  /** Provenance: the session, the prompt it came from, when that was said, when and by whom it was proposed. */
  session: string;
  sourcePrompt: string;
  promptAt: string;
  proposedAt: string;
  by: string;
  /** What the draft check said when the proposal was staged. */
  verdict: string;
  /** The note on file this proposal would update, when one already covers the subject. */
  updates?: string;
  related: string[];
  /** Where the proposal is staged. */
  path: string;
};

const TYPES: NoteType[] = ["user", "feedback", "project", "reference"];
const oneLine = (s: unknown): string => String(s ?? "").replace(/\s+/g, " ").trim();
const yaml = (s: string): string => JSON.stringify(oneLine(s));

function proposalText(p: Omit<Proposal, "path">): string {
  const head = [
    "---",
    `name: ${yaml(p.name)}`,
    `description: ${yaml(p.description)}`,
    "metadata:",
    `  type: ${p.type}`,
    `  originSessionId: ${yaml(p.session)}`,
    "proposal:",
    `  id: ${p.id}`,
    `  candidate: ${p.candidate}`,
    `  project: ${yaml(p.project)}`,
    `  file: ${yaml(p.file)}`,
    `  sourcePrompt: ${yaml(p.sourcePrompt)}`,
    `  promptAt: ${p.promptAt}`,
    `  proposedAt: ${p.proposedAt}`,
    `  by: ${yaml(p.by)}`,
    `  verdict: ${p.verdict}`,
    ...(p.updates ? [`  updates: ${yaml(p.updates)}`] : []),
    `  related: ${yaml(p.related.join(", "))}`,
    "---",
  ];
  return `${head.join("\n")}\n\n${p.body.trim()}\n`;
}

function readProposal(path: string): Proposal | undefined {
  const fm = parseFrontmatter(readFileSync(path, "utf8"));
  const x = fm.data.proposal;
  if (!fm.has || typeof x !== "object" || !x?.id || !x.candidate || !x.file) return undefined;
  const meta = typeof fm.data.metadata === "object" && fm.data.metadata ? fm.data.metadata : {};
  return {
    id: x.id,
    candidate: x.candidate,
    project: x.project ?? "",
    file: x.file,
    name: String(fm.data.name ?? ""),
    description: String(fm.data.description ?? ""),
    type: TYPES.includes(meta.type) ? meta.type : "reference",
    body: fm.body.trim(),
    session: meta.originSessionId ?? "",
    sourcePrompt: x.sourcePrompt ?? "",
    promptAt: x.promptAt ?? "",
    proposedAt: x.proposedAt ?? "",
    by: x.by ?? "",
    verdict: x.verdict ?? "",
    updates: x.updates || undefined,
    related: String(x.related ?? "").split(",").map((s: string) => s.trim()).filter(Boolean),
    path,
  };
}

/** Proposals waiting for the owner, oldest first. */
export function listProposals(cfg: Config): Proposal[] {
  const dir = proposalsDir(cfg);
  return listDir(dir)
    .filter((n) => n.endsWith(".md"))
    .flatMap((n) => readProposal(join(dir, n)) ?? [])
    .sort((a, b) => a.proposedAt.localeCompare(b.proposedAt) || a.id.localeCompare(b.id));
}

/**
 * Stage a note a reader proposes for one candidate. The file goes to the data folder, never to memory.
 * The draft check runs on it, so a lesson already on file is staged as an update to that note.
 */
export function propose(cfg: Config, input: ProposalInput, opts: { now?: Date } = {}): Proposal {
  const now = opts.now ?? new Date();
  const c = reflectCandidates(cfg, { sinceDays: 3650, k: 100_000, now, all: true }).find((x) => x.id === input.candidate);
  if (!c) throw new Error(`No such candidate: ${input.candidate}. \`librarian reflect\` lists them with their ids.`);
  const name = oneLine(input.name);
  const description = oneLine(input.description);
  if (!name || !description || !input.body?.trim()) throw new Error("A proposal needs a name, a description and a body.");
  if (!TYPES.includes(input.type)) throw new Error(`A proposal's type is one of ${TYPES.join(", ")}.`);
  const file = input.file ?? `${input.type}_${slug(name).replace(/-/g, "_")}.md`;
  if (!/^[\w.-]+\.md$/.test(file) || file === "MEMORY.md" || /^index[_-]/i.test(file)) throw new Error(`Not a usable note file name: ${file}`);

  const check = checkDraft(cfg, `${name} ${description}\n${input.body}`, { project: c.project, now });
  const p: Omit<Proposal, "path"> = {
    id: sha(`${c.id}|${file}`),
    candidate: c.id,
    project: c.project,
    file,
    name,
    description,
    type: input.type,
    body: input.body.trim(),
    session: c.session,
    sourcePrompt: oneLine(c.text).slice(0, 300),
    promptAt: c.ts,
    proposedAt: now.toISOString(),
    by: oneLine(input.by) || "reader",
    verdict: check.verdict,
    updates: check.verdict === "update-existing" ? check.existing[0] : undefined,
    related: check.existing,
  };
  const dir = proposalsDir(cfg);
  mkdirSync(dir, { recursive: true });
  const path = join(dir, `${p.id}.md`);
  writeFileSync(path, proposalText(p));
  return { ...p, path };
}

function findProposal(cfg: Config, ref: string): Proposal {
  const all = listProposals(cfg);
  const hit = all.filter((p) => p.id === ref || p.id.startsWith(ref) || p.file === ref || p.candidate === ref);
  if (hit.length === 1) return hit[0]!;
  throw new Error(hit.length ? `"${ref}" matches ${hit.length} proposals. Give more of the id.` : `No such proposal: ${ref}. \`librarian proposals\` lists them.`);
}

function settle(cfg: Config, p: Proposal, into: "accepted" | "rejected"): string {
  const dir = join(proposalsDir(cfg), into);
  mkdirSync(dir, { recursive: true });
  const to = join(dir, `${p.id}.md`);
  renameSync(p.path, to);
  return to;
}

export type Accepted = { proposal: Proposal; wrote?: string; updated?: string; indexLine?: string; backup?: string; keptAt: string };

/**
 * Put a proposal into memory: a new note with its index line, or an addition to the note that already
 * covers the subject. The memory folder is backed up first, and the action is logged with the
 * proposal's provenance. This is the only step of the reflection pass that writes to memory.
 */
export function acceptProposal(cfg: Config, ref: string, opts: { into?: string; asNew?: boolean; now?: Date } = {}): Accepted {
  const now = opts.now ?? new Date();
  const p = findProposal(cfg, ref);
  const dir = memoryDir(cfg, p.project);
  const into = opts.into ?? (opts.asNew ? undefined : p.updates);
  const target = join(dir, into ?? p.file);
  if (into && !existsSync(target)) throw new Error(`No such note: ${into} in ${p.project}`);
  if (!into && existsSync(target)) throw new Error(`${p.file} exists in memory already. Accept with --into ${p.file} to add to it, or reject the proposal.`);
  const from = `From session ${p.session}, ${p.promptAt.slice(0, 10)}: "${p.sourcePrompt.slice(0, 200)}"`;
  const backup = existsSync(dir) ? backupMemory(cfg, p.project, now) : undefined;
  mkdirSync(dir, { recursive: true });
  let indexLine: string | undefined;
  if (into) {
    // Read at the last moment and append only: another session may be writing the same note.
    writeFileSync(target, `${readFileSync(target, "utf8").replace(/\s+$/, "")}\n\n## Added ${isoDay(now)}\n\n> ${from}\n\n${p.body}\n`);
  } else {
    writeFileSync(target, `---\nname: ${yaml(p.name)}\ndescription: ${yaml(p.description)}\nmetadata:\n  type: ${p.type}\n  originSessionId: ${yaml(p.session)}\n---\n\n${p.body}\n\n> ${from}\n`);
    indexLine = `- [${p.name}](${p.file}) — ${p.description}`;
    const index = join(dir, "MEMORY.md");
    const current = existsSync(index) ? readFileSync(index, "utf8") : "";
    writeFileSync(index, `${current}${current && !current.endsWith("\n") ? "\n" : ""}${indexLine}\n`);
  }
  const keptAt = settle(cfg, p, "accepted");
  appendLedger(cfg, { event: "accept", id: sha(`${p.id}|${now.toISOString()}`), ts: now.toISOString(), project: p.project, file: into ?? p.file, detail: { proposal: p.id, candidate: p.candidate, session: p.session, promptAt: p.promptAt, sourcePrompt: p.sourcePrompt, by: p.by, wrote: into ? undefined : p.file, updated: into, indexLine, backup, keptAt } });
  return { proposal: p, wrote: into ? undefined : p.file, updated: into, indexLine, backup, keptAt };
}

/**
 * Drop a proposal, or a candidate nobody proposed a note for. The reason is logged, and the candidate is
 * not listed again.
 */
export function rejectProposal(cfg: Config, ref: string, reason: string, opts: { by?: string; now?: Date } = {}): { candidate: string; proposal?: string; file?: string } {
  const now = opts.now ?? new Date();
  if (!reason?.trim()) throw new Error("Rejecting needs a reason: it is what keeps the candidate from coming back unexplained.");
  let p: Proposal | undefined;
  try {
    p = findProposal(cfg, ref);
  } catch (e) {
    if (!(e as Error).message.startsWith("No such proposal")) throw e;
  }
  const c = p ? undefined : reflectCandidates(cfg, { sinceDays: 3650, k: 100_000, now, all: true }).find((x) => x.id === ref);
  if (!p && !c) throw new Error(`No proposal or candidate matches "${ref}". \`librarian proposals\` and \`librarian reflect\` list them.`);
  const candidate = p?.candidate ?? c!.id;
  const keptAt = p ? settle(cfg, p, "rejected") : undefined;
  const e: ApplyEvent = { event: "reject", id: sha(`${candidate}|${now.toISOString()}`), ts: now.toISOString(), project: p?.project ?? c!.project, file: p?.file ?? "", detail: { candidate, proposal: p?.id, session: p?.session ?? c!.session, sourcePrompt: p?.sourcePrompt ?? oneLine(c!.text).slice(0, 300), reason: oneLine(reason), by: oneLine(opts.by) || "librarian", keptAt } };
  appendLedger(cfg, e);
  return { candidate, proposal: p?.id, file: p?.file };
}


