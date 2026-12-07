import { appendFileSync, existsSync, readFileSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { aggregateUsage, buildCatalog } from "./catalog.ts";
import { buildRepoIndex, listedOptions, runChecks, type Finding, type PrState, type TicketState } from "./checks.ts";
import { ensureDataDir, listProjects, memoryDir, projectRepo, projectsDir, type Config } from "./config.ts";
import { archivedNotes, effectiveWeights, readLedger, scoreNote } from "./librarian.ts";
import { buildResolver, lastTouched, loadNotes, type Note } from "./memory.ts";
import { buildProvenance, type PromptRow, type WriteRec } from "./provenance.ts";
import { allDigests, openStore, setMeta, type Store } from "./store.ts";
import { otherStores } from "./stores.ts";
import { classifyPrompt, DIGEST_VERSION, digestTranscript, type Digest } from "./transcripts.ts";
import { isDir, listDir } from "./util.ts";

export type ScanOptions = {
  projects?: string[];
  /** Read transcripts for tool usage and memory writes. On by default; the first run takes a while. */
  transcripts?: boolean;
  /** Look up the state of referenced pull requests with the `gh` CLI. Off by default: it calls the network. */
  gh?: boolean;
  /** Look up the state of referenced tickets with the command the machine config names. Off by default: it may call the network. */
  tickets?: boolean;
  /** Started by the machine's scheduler, not by a person: stays offline, runs no configured command, and steps aside if another scan is running. */
  scheduled?: boolean;
  now?: Date;
  log?: (msg: string) => void;
};

export type ScanResult = {
  projects: Array<{ project: string; repo?: string; notes: number; findings: number }>;
  /** `digested` counts transcripts read in this scan; `added` is how many of them had no digest before. */
  transcripts: { files: number; digested: number; added: number; kept: number; gone: number };
  prompts: number;
  tools: number;
  /** Other harnesses' memory stores found, and how many notes were read from each. */
  stores?: Array<{ store: string; read: boolean; notes: number; why?: string }>;
  /** Set when a scheduled scan did nothing because another scan held the lock. */
  skipped?: string;
};

/** One line of the scan log: what each scan read, so a schedule can be seen to work. */
export type ScanLogEntry = {
  ts: string;
  scheduled: boolean;
  /** Pull-request states were looked up over the network. */
  lookup?: boolean;
  /** Ticket states were looked up with the configured command. */
  tickets?: boolean;
  ms?: number;
  transcripts?: ScanResult["transcripts"];
  notes?: number;
  findings?: number;
  skipped?: string;
};

export const scanLogPath = (cfg: Config): string => join(ensureDataDir(cfg), "scans.jsonl");

export function readScanLog(cfg: Config): ScanLogEntry[] {
  const p = join(cfg.dataDir, "scans.jsonl");
  if (!existsSync(p)) return [];
  const out: ScanLogEntry[] = [];
  for (const line of readFileSync(p, "utf8").split("\n")) {
    if (!line.trim()) continue;
    try {
      out.push(JSON.parse(line));
    } catch {
      // a line cut short by a crash says nothing
    }
  }
  return out;
}

export class ScanRunning extends Error {
  constructor(pid: number | undefined, since: string | undefined) {
    super(`Another scan is running (process ${pid ?? "?"}, started ${since?.slice(0, 16).replace("T", " ") ?? "?"} UTC). Wait for it to finish. If that process is gone, delete scan.lock in the data folder.`);
  }
}

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
};

/** A lock older than this was left by a scan that died and whose process id went to something else. */
const LOCK_MAX_AGE_MS = 6 * 3_600_000;

/** Take the scan lock, or throw `ScanRunning`. Returns the function that gives it back. */
function takeLock(cfg: Config): () => void {
  const path = join(ensureDataDir(cfg), "scan.lock");
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      // "wx" fails when the file exists: creating it is the test and the claim in one step.
      writeFileSync(path, JSON.stringify({ pid: process.pid, started: new Date().toISOString() }), { flag: "wx" });
      return () => {
        try {
          unlinkSync(path);
        } catch {
          // already gone
        }
      };
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
      let held: { pid?: number; started?: string } = {};
      try {
        held = JSON.parse(readFileSync(path, "utf8"));
      } catch {
        // unreadable: treat as left over
      }
      const fresh = held.started !== undefined && Date.now() - +new Date(held.started) < LOCK_MAX_AGE_MS;
      if (typeof held.pid === "number" && alive(held.pid) && fresh) throw new ScanRunning(held.pid, held.started);
      try {
        unlinkSync(path);
      } catch {
        // someone else cleared it
      }
    }
  }
  throw new ScanRunning(undefined, undefined);
}

type TranscriptFile = { path: string; project: string; session: string; agent?: string };

export function transcriptFiles(cfg: Config, projects: string[]): TranscriptFile[] {
  const out: TranscriptFile[] = [];
  for (const project of projects) {
    const dir = join(projectsDir(cfg), project);
    for (const name of listDir(dir)) {
      const p = join(dir, name);
      if (name.endsWith(".jsonl")) out.push({ path: p, project, session: name.replace(/\.jsonl$/, "") });
      else if (name !== "memory" && isDir(join(p, "subagents"))) {
        const stack = [join(p, "subagents")];
        while (stack.length) {
          const d = stack.pop()!;
          for (const child of listDir(d)) {
            const cp = join(d, child);
            if (child.endsWith(".jsonl")) out.push({ path: cp, project, session: name, agent: child.replace(/\.jsonl$/, "") });
            else if (isDir(cp)) stack.push(cp);
          }
        }
      }
    }
  }
  return out;
}

async function refreshDigests(db: Store, files: TranscriptFile[], log: (m: string) => void) {
  const known = new Map((db.query("SELECT path, size, mtime, json_extract(json, '$.v') v FROM digests").all() as any[]).map((r) => [r.path as string, r]));
  const upsert = db.prepare(
    "INSERT INTO digests(path, project, session, agent, size, mtime, first_ts, last_ts, json, present) VALUES (?,?,?,?,?,?,?,?,?,1) ON CONFLICT(path) DO UPDATE SET size=excluded.size, mtime=excluded.mtime, first_ts=excluded.first_ts, last_ts=excluded.last_ts, json=excluded.json, present=1",
  );
  const todo: Array<TranscriptFile & { size: number; mtime: number }> = [];
  for (const f of files) {
    let st;
    try {
      st = statSync(f.path);
    } catch {
      continue;
    }
    const prev = known.get(f.path);
    // Unchanged files are skipped, unless their digest was made by an older reduction that saw less.
    if (!prev || prev.size !== st.size || prev.mtime !== Math.floor(st.mtimeMs) || (prev.v ?? 1) < DIGEST_VERSION) todo.push({ ...f, size: st.size, mtime: Math.floor(st.mtimeMs) });
  }
  let done = 0;
  let bytes = 0;
  const total = todo.reduce((s, f) => s + f.size, 0);
  const worker = async () => {
    for (;;) {
      const f = todo.pop();
      if (!f) return;
      let digest: Digest;
      try {
        digest = await digestTranscript(f.path, f.session, f.agent);
      } catch (e) {
        log(`  could not read ${f.path}: ${(e as Error).message}`);
        continue;
      }
      upsert.run(f.path, f.project, f.session, f.agent ?? null, f.size, f.mtime, digest.firstTs ?? null, digest.lastTs ?? null, JSON.stringify(digest));
      done++;
      bytes += f.size;
      if (done % 200 === 0) log(`  transcripts: ${done} read, ${Math.round((100 * bytes) / Math.max(1, total))}% of bytes`);
    }
  };
  todo.sort((a, b) => a.size - b.size);
  const count = todo.length;
  const added = todo.filter((f) => !known.has(f.path)).length;
  await Promise.all(Array.from({ length: 4 }, worker));

  // A transcript the harness has deleted keeps its digest: that row is now the only record of the session.
  const present = new Set(files.map((f) => f.path));
  let gone = 0;
  const mark = db.prepare("UPDATE digests SET present = 0 WHERE path = ?");
  for (const path of known.keys()) {
    if (!present.has(path) && !existsSync(path)) {
      mark.run(path);
      gone++;
    }
  }
  return { files: files.length, digested: count, added, kept: files.length - count, gone };
}

function rebuildPrompts(db: Store, cfg: Config, digests: Digest[]): number {
  const ins = db.prepare("INSERT INTO prompts(session, project_path, ts, text, correction, durable) VALUES (?,?,?,?,?,?)");
  const fts = db.prepare("INSERT INTO prompts_fts(session, project_path, ts, text) VALUES (?,?,?,?)");
  let n = 0;
  const add = (session: string, projectPath: string, ts: string, text: string) => {
    const short = text.slice(0, 400);
    const c = classifyPrompt(short);
    ins.run(session, projectPath, ts, short, c.correction ? 1 : 0, c.durable ? 1 : 0);
    if (!short.startsWith("/")) fts.run(session, projectPath, ts, short);
    n++;
  };
  const history = join(cfg.claudeHome, "history.jsonl");
  // Emptied and refilled in one step: a session that searches during a scan sees the old rows or the new ones.
  db.transaction(() => {
    db.run("DELETE FROM prompts");
    db.run("DELETE FROM prompts_fts");
    if (existsSync(history)) {
      // The prompt history outlives transcripts, so it is the longer record of what was asked and when.
      for (const line of readFileSync(history, "utf8").split("\n")) {
        if (!line.trim()) continue;
        try {
          const o = JSON.parse(line);
          if (typeof o.display === "string" && o.sessionId && o.timestamp) add(o.sessionId, o.project ?? "", new Date(o.timestamp).toISOString(), o.display);
        } catch {
          // skip a damaged line
        }
      }
    } else {
      for (const d of digests) for (const p of d.prompts) add(d.session, d.cwd ?? "", p.ts, p.text);
    }
  })();
  return n;
}

const repoSlug = (repo: string): { owner: string; name: string; slug: string } | undefined => {
  const remote = Bun.spawnSync(["git", "-C", repo, "remote", "get-url", "origin"], { stdout: "pipe", stderr: "ignore" }).stdout.toString().trim();
  const m = remote.match(/[:/]([^/:]+)\/([^/]+?)(?:\.git)?$/);
  return m ? { owner: m[1]!, name: m[2]!, slug: `${m[1]}/${m[2]}` } : undefined;
};

/**
 * The state of each referenced pull request. With `lookup`, unknown and open numbers are asked for through
 * `gh` and remembered. Without it nothing leaves the machine: the remembered states are used, and a number
 * no lookup has asked about is UNKNOWN, so a note is never called finished on the strength of a guess.
 */
function prStatesFor(db: Store, repo: string, numbers: number[], lookup: boolean, log: (m: string) => void): Map<number, PrState> {
  const out = new Map<number, PrState>();
  const id = repoSlug(repo);
  if (!id) return out;
  const { owner, name, slug } = id;
  const cached = new Map((db.query("SELECT number, state, merged_at FROM pr_states WHERE repo = ?").all(slug) as any[]).map((r) => [r.number as number, r]));
  if (!lookup && !cached.size) return out;
  if (lookup) {
    // Merged and closed are final; only unknown and open numbers are worth asking about.
    const need = numbers.filter((n) => !cached.has(n) || cached.get(n).state === "OPEN");
    const save = db.prepare("INSERT INTO pr_states(repo, number, state, merged_at, fetched) VALUES (?,?,?,?,?) ON CONFLICT(repo, number) DO UPDATE SET state=excluded.state, merged_at=excluded.merged_at, fetched=excluded.fetched");
    for (let i = 0; i < need.length; i += 40) {
      const batch = need.slice(i, i + 40);
      const query = `query { repository(owner: "${owner}", name: "${name}") { ${batch.map((n) => `p${n}: pullRequest(number: ${n}) { state mergedAt }`).join(" ")} } }`;
      const res = Bun.spawnSync(["gh", "api", "graphql", "-f", `query=${query}`]);
      let data: any;
      try {
        data = JSON.parse(res.stdout.toString())?.data?.repository;
      } catch {
        log(`  gh: no answer for ${slug} (${res.stderr.toString().trim().slice(0, 120)})`);
        break;
      }
      for (const n of batch) {
        const pr = data?.[`p${n}`];
        // A number that is not a pull request (an issue, another repo's PR) is remembered so it is not asked again.
        const state = pr?.state ?? "NOT_A_PR";
        save.run(slug, n, state, pr?.mergedAt ?? null, new Date().toISOString());
        cached.set(n, { number: n, state, merged_at: pr?.mergedAt ?? null });
      }
    }
  }
  for (const n of numbers) {
    const c = cached.get(n);
    if (!c) out.set(n, { state: "UNKNOWN" });
    else if (c.state !== "NOT_A_PR") out.set(n, { state: c.state, mergedAt: c.merged_at });
  }
  return out;
}

const argv = (command: string): string[] => command.trim().split(/\s+/).filter(Boolean);

/**
 * The state of each referenced ticket. With `lookup`, ids never asked about and ids last seen open are
 * asked for through the configured command, one call each, and remembered; a closed state is final.
 * Without it nothing is run and the remembered states are used.
 */
function ticketStatesFor(db: Store, cfg: Config, ids: string[], lookup: boolean, log: (m: string) => void): Map<string, TicketState> {
  const cached = new Map((db.query("SELECT id, state, closed FROM ticket_states").all() as Array<{ id: string; state: string; closed: number }>).map((r) => [r.id, { state: r.state, closed: Boolean(r.closed) }]));
  if (lookup) {
    const closed = new RegExp(cfg.ticketClosed, "i");
    const template = argv(cfg.ticketCommand);
    const need = ids.filter((id) => !cached.get(id)?.closed);
    const save = db.prepare("INSERT INTO ticket_states(id, state, closed, fetched) VALUES (?,?,?,?) ON CONFLICT(id) DO UPDATE SET state=excluded.state, closed=excluded.closed, fetched=excluded.fetched");
    // A bound on one scan; the rest are asked for by the next lookup.
    const MAX = 200;
    if (need.length > MAX) log(`  tickets: ${need.length} to look up, taking the first ${MAX}`);
    let failures = 0;
    for (const id of need.slice(0, MAX)) {
      const cmd = template.some((a) => a.includes("{id}")) ? template.map((a) => a.replaceAll("{id}", id)) : [...template, id];
      let state = "";
      try {
        const res = Bun.spawnSync(cmd, { stdout: "pipe", stderr: "ignore", timeout: 15_000 });
        if (res.exitCode === 0) state = (res.stdout.toString().split("\n").map((l) => l.trim()).find(Boolean) ?? "").slice(0, 60);
      } catch {
        // the command is not there: counted as no answer
      }
      if (!state) {
        // Three in a row with no answer: the command or the network is down, and asking on would only take time.
        if (++failures >= 3) {
          log(`  tickets: no answer from \`${template[0]}\` three times in a row; stopping the lookup`);
          break;
        }
        continue;
      }
      failures = 0;
      const s = { state, closed: closed.test(state) };
      save.run(id, s.state, s.closed ? 1 : 0, new Date().toISOString());
      cached.set(id, s);
    }
  }
  const out = new Map<string, TicketState>();
  for (const id of ids) if (cached.has(id)) out.set(id, cached.get(id)!);
  return out;
}

/**
 * The options each configured tool's help lists. With `run`, the help commands are executed and their
 * text remembered; without it (a scheduled scan) the remembered text is used. A tool whose help
 * yields no option is left out, so nothing is said about it.
 */
function toolOptionsFor(db: Store, cfg: Config, run: boolean, log: (m: string) => void): Map<string, Set<string>> {
  const tools = Object.entries(cfg.toolHelp ?? {});
  const out = new Map<string, Set<string>>();
  if (!tools.length) return out;
  const save = db.prepare("INSERT INTO tool_help(tool, command, text, fetched) VALUES (?,?,?,?) ON CONFLICT(tool, command) DO UPDATE SET text=excluded.text, fetched=excluded.fetched");
  const stored = db.prepare("SELECT text FROM tool_help WHERE tool = ? AND command = ?");
  for (const [tool, commands] of tools) {
    const options = new Set<string>();
    for (const command of [commands].flat()) {
      if (run) {
        try {
          const res = Bun.spawnSync(argv(command), { stdout: "pipe", stderr: "pipe", timeout: 10_000 });
          const text = res.stdout.toString() + "\n" + res.stderr.toString();
          // Keep the last good text if the tool is missing today.
          if (listedOptions(text).size) save.run(tool, command, text.slice(0, 200_000), new Date().toISOString());
          else log(`  tool help: \`${command}\` listed no option; using what was remembered, if anything`);
        } catch {
          log(`  tool help: \`${command}\` could not be run; using what was remembered, if anything`);
        }
      }
      const row = stored.get(tool, command) as { text: string } | null;
      if (row) for (const o of listedOptions(row.text)) options.add(o);
    }
    if (options.size) out.set(tool, options);
  }
  return out;
}

/** Copy what other harnesses hold into the index, for recall and the audit. Their files are only read. */
function refreshStores(db: Store): NonNullable<ScanResult["stores"]> {
  const stores = otherStores();
  db.transaction(() => {
    db.run("DELETE FROM store_notes");
    db.run("DELETE FROM store_notes_fts");
    const ins = db.prepare("INSERT OR REPLACE INTO store_notes(store, id, name, description, body, touched) VALUES (?,?,?,?,?,?)");
    const fts = db.prepare("INSERT INTO store_notes_fts(store, id, name, description, body) VALUES (?,?,?,?,?)");
    for (const s of stores) {
      for (const n of s.notes) {
        ins.run(n.store, n.id, n.name, n.description, n.body, n.touched);
        fts.run(n.store, n.id, n.name.replace(/[-_]/g, " "), n.description, n.body);
      }
    }
  })();
  const summary = stores.map((s) => ({ store: s.store, label: s.label, path: s.path, read: s.read, notes: s.notes.length, why: s.why }));
  setMeta(db, "stores", summary);
  return summary.map(({ store, read, notes, why }) => ({ store, read, notes, why }));
}

export async function scan(cfg: Config, opts: ScanOptions = {}): Promise<ScanResult> {
  const now = opts.now ?? new Date();
  const scheduled = Boolean(opts.scheduled);
  // The schedule exists to keep evidence, and must work with no network and nobody watching.
  if (scheduled && opts.gh) throw new Error("A scheduled scan stays offline: leave out the pull-request lookup.");
  if (scheduled && opts.tickets) throw new Error("A scheduled scan stays offline: leave out the ticket lookup.");
  if (opts.tickets && !cfg.ticketCommand?.trim()) throw new Error("No ticket lookup is configured: set ticketCommand in the machine config.");
  const record = (e: Omit<ScanLogEntry, "ts" | "scheduled">) => appendFileSync(scanLogPath(cfg), JSON.stringify({ ts: now.toISOString(), scheduled, ...e }) + "\n");
  let release: () => void;
  try {
    release = takeLock(cfg);
  } catch (e) {
    if (!scheduled || !(e instanceof ScanRunning)) throw e;
    record({ skipped: "another scan was running" });
    return { projects: [], transcripts: { files: 0, digested: 0, added: 0, kept: 0, gone: 0 }, prompts: 0, tools: 0, skipped: e.message };
  }
  const started = performance.now();
  try {
    const result = await scanLocked(cfg, opts, now);
    record({ lookup: Boolean(opts.gh), tickets: opts.tickets ? true : undefined, ms: Math.round(performance.now() - started), transcripts: result.transcripts, notes: result.projects.reduce((n, p) => n + p.notes, 0), findings: result.projects.reduce((n, p) => n + p.findings, 0) });
    return result;
  } finally {
    release();
  }
}

async function scanLocked(cfg: Config, opts: ScanOptions, now: Date): Promise<ScanResult> {
  const log = opts.log ?? (() => {});
  const db = openStore(cfg);
  const projects = (opts.projects?.length ? opts.projects : listProjects(cfg)).filter((p) => isDir(join(projectsDir(cfg), p)));

  let transcripts = { files: 0, digested: 0, added: 0, kept: 0, gone: 0 };
  if (opts.transcripts !== false) {
    log("Reading transcripts (only new or changed files)…");
    transcripts = await refreshDigests(db, transcriptFiles(cfg, listProjects(cfg)), log);
  }
  const rows = allDigests(db);
  const digests = rows.map((r) => r.digest);
  const prompts = rebuildPrompts(db, cfg, digests);

  const titles = new Map<string, string>();
  const writesByProject = new Map<string, Map<string, WriteRec[]>>();
  for (const r of rows) {
    if (!r.agent && r.digest.title) titles.set(r.session, r.digest.title);
    for (const w of r.digest.memoryWrites) {
      const files = writesByProject.get(w.memProject) ?? new Map<string, WriteRec[]>();
      files.set(w.file, [...(files.get(w.file) ?? []), { session: r.session, agent: r.agent ?? undefined, ts: w.ts, op: w.op }]);
      writesByProject.set(w.memProject, files);
    }
  }
  for (const files of writesByProject.values()) for (const list of files.values()) list.sort((a, b) => a.ts.localeCompare(b.ts));

  const promptsBySession = db.prepare("SELECT session, project_path, ts, text FROM prompts WHERE session = ? ORDER BY ts");
  const promptBefore = db.prepare("SELECT session, project_path, ts, text FROM prompts WHERE project_path LIKE ? AND ts <= ? AND ts >= ? ORDER BY ts DESC LIMIT 1");

  const insNote = db.prepare("INSERT INTO notes(project, file, kind, name, description, type, bytes, touched, born, hash, depth, score, action, provenance, body) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)");
  const insFts = db.prepare("INSERT INTO notes_fts(project, file, name, description, body) VALUES (?,?,?,?,?)");
  const insFinding = db.prepare("INSERT INTO findings(project, file, check_id, severity, detail, related, data) VALUES (?,?,?,?,?,?,?)");

  // Fixed weights, replaced for a check by what readers' verdicts have shown once there are enough of them.
  const weights = effectiveWeights(cfg);
  const result: ScanResult = { projects: [], transcripts, prompts, tools: 0 };
  // A scheduled scan runs no configured command: it uses the help text an earlier scan remembered.
  const toolOptions = toolOptionsFor(db, cfg, !opts.scheduled, log);
  const loaded = projects.map((project) => ({ project, dir: memoryDir(cfg, project) })).map((p) => ({ ...p, notes: isDir(p.dir) ? loadNotes(p.project, p.dir) : [] }));
  const ticketIds = [...new Set(loaded.flatMap((p) => p.notes.flatMap((n) => n.refs.tickets)))];
  if (opts.tickets) log(`Looking up ${ticketIds.length} ticket(s)…`);
  const ticketStates = ticketIds.length ? ticketStatesFor(db, cfg, ticketIds, Boolean(opts.tickets), log) : new Map<string, TicketState>();
  if (opts.tickets) setMeta(db, "ticketsLookedUp", now.toISOString());
  // A project's rows are replaced in one transaction, after its checks have run. Sessions keep working
  // during a scan: the write-time hook and recall must see the notes of the last scan until the new
  // ones are in, never an empty project.
  const clear = (project: string) => {
    db.run("DELETE FROM notes WHERE project = ?", [project]);
    db.run("DELETE FROM notes_fts WHERE project = ?", [project]);
    db.run("DELETE FROM findings WHERE project = ?", [project]);
  };
  for (const { project, notes } of loaded) {
    if (!notes.length) {
      db.transaction(() => clear(project))();
      continue;
    }
    const repo = projectRepo(cfg, project);

    let prStates: Map<number, PrState> | undefined;
    const numbers = repo ? [...new Set(notes.flatMap((n) => n.refs.prs))] : [];
    if (repo && numbers.length) {
      if (opts.gh) log(`Looking up ${numbers.length} pull request(s) for ${basename(repo)}…`);
      const states = prStatesFor(db, repo, numbers, Boolean(opts.gh), log);
      if (states.size) prStates = states;
    }

    const findings = runChecks({ cfg, project, notes, repo: repo ? buildRepoIndex(repo) : undefined, now, prStates, archived: archivedNotes(cfg, project), ticketStates, toolOptions });
    const byFile = new Map<string, Finding[]>();
    for (const f of findings) byFile.set(f.file, [...(byFile.get(f.file) ?? []), f]);

    const resolve = buildResolver(notes);
    const depth = new Map<string, number>();
    const root = notes.find((n) => n.kind === "index-root");
    if (root) {
      depth.set(root.file, 0);
      const queue: Note[] = [root];
      while (queue.length) {
        const cur = queue.shift()!;
        for (const l of [...cur.mdLinks, ...cur.wikiLinks]) {
          const t = resolve(l);
          if (t && !depth.has(t.file)) {
            depth.set(t.file, depth.get(cur.file)! + 1);
            queue.push(t);
          }
        }
      }
    }

    const src = {
      writes: writesByProject.get(project) ?? new Map<string, WriteRec[]>(),
      sessionTitles: titles,
      promptsBySession: (s: string) => promptsBySession.all(s) as PromptRow[],
      promptBefore: (ts: string, hours: number) =>
        repo ? ((promptBefore.get(`${repo}%`, ts, new Date(+new Date(ts) - hours * 3_600_000).toISOString()) as PromptRow | null) ?? undefined) : undefined,
      accepted: new Map<string, { ts: string; text: string }>(),
    };

    // A note a reader has ruled on stays out of the reading list until someone edits it: otherwise every
    // pass would nominate the same notes again. What the ruling asks for is tracked by `apply` and by flags.
    const decidedAt = new Map<string, string>();
    for (const e of readLedger(cfg)) {
      if (e.project !== project) continue;
      if (e.event === "decide") decidedAt.set(e.file, e.ts);
      // A note that began as an accepted proposal: its trigger is the prompt the proposal came from.
      if (e.event === "accept" && e.detail.wrote === e.file && typeof e.detail.promptAt === "string" && typeof e.detail.sourcePrompt === "string") {
        src.accepted.set(e.file, { ts: e.detail.promptAt, text: e.detail.sourcePrompt.slice(0, 240) });
      }
    }

    db.transaction(() => {
      clear(project);
      for (const n of notes) {
        const prov = buildProvenance(n, src, now);
        const mine = byFile.get(n.file) ?? [];
        const reviewed = (decidedAt.get(n.file) ?? "") > lastTouched(n);
        const { score, action } = n.kind !== "note" || reviewed ? { score: 0, action: "keep" } : scoreNote(n, mine, prov, now, weights);
        insNote.run(project, n.file, n.kind, n.name ?? null, n.description ?? null, n.type ?? null, n.bytes, lastTouched(n), n.birthtime, n.hash, depth.get(n.file) ?? null, score, action, JSON.stringify({ ...prov, refs: n.refs }), n.body);
        if (n.kind === "note") insFts.run(project, n.file, n.name ?? "", n.description ?? "", n.body);
      }
      for (const f of findings) insFinding.run(f.project, f.file, f.check, f.severity, f.detail, JSON.stringify(f.related ?? []), JSON.stringify(f.data ?? {}));
    })();
    result.projects.push({ project, repo, notes: notes.filter((n) => n.kind === "note").length, findings: findings.length });
  }

  const usage = aggregateUsage(digests);
  const catalog = buildCatalog(cfg, usage);
  db.transaction(() => {
    db.run("DELETE FROM tools");
    db.run("DELETE FROM tools_fts");
    const ins = db.prepare("INSERT OR REPLACE INTO tools(id, kind, intent, json) VALUES (?,?,?,?)");
    const fts = db.prepare("INSERT INTO tools_fts(id, name, description, intent) VALUES (?,?,?,?)");
    for (const e of catalog) {
      ins.run(e.id, e.kind, e.intent, JSON.stringify(e));
      fts.run(e.id, e.name, e.description ?? "", e.intent.replace(/-/g, " "));
    }
  })();
  result.tools = catalog.length;
  result.stores = refreshStores(db);

  const stamps = digests.flatMap((d) => [d.firstTs, d.lastTs]).filter((t): t is string => Boolean(t)).sort();
  setMeta(db, "lastScan", now.toISOString());
  setMeta(db, "window", { from: stamps[0], to: stamps[stamps.length - 1], sessions: new Set(digests.map((d) => d.session)).size, transcripts: rows.length, deleted: rows.filter((r) => !r.present).length });
  setMeta(db, "gh", Boolean(opts.gh));
  db.close();
  return result;
}
