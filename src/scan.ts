import { existsSync, readFileSync, statSync } from "node:fs";
import { basename, join } from "node:path";
import { aggregateUsage, buildCatalog } from "./catalog.ts";
import { buildRepoIndex, runChecks, type Finding, type PrState } from "./checks.ts";
import { listProjects, memoryDir, projectRepo, projectsDir, type Config } from "./config.ts";
import { archivedNotes, readLedger, scoreNote } from "./librarian.ts";
import { buildResolver, lastTouched, loadNotes, type Note } from "./memory.ts";
import { buildProvenance, type PromptRow, type WriteRec } from "./provenance.ts";
import { allDigests, openStore, setMeta, type Store } from "./store.ts";
import { classifyPrompt, digestTranscript, type Digest } from "./transcripts.ts";
import { isDir, listDir } from "./util.ts";

export type ScanOptions = {
  projects?: string[];
  /** Read transcripts for tool usage and memory writes. On by default; the first run takes a while. */
  transcripts?: boolean;
  /** Look up the state of referenced pull requests with the `gh` CLI. Off by default: it calls the network. */
  gh?: boolean;
  now?: Date;
  log?: (msg: string) => void;
};

export type ScanResult = {
  projects: Array<{ project: string; repo?: string; notes: number; findings: number }>;
  transcripts: { files: number; digested: number; kept: number; gone: number };
  prompts: number;
  tools: number;
};

type TranscriptFile = { path: string; project: string; session: string; agent?: string };

function transcriptFiles(cfg: Config, projects: string[]): TranscriptFile[] {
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
  const known = new Map((db.query("SELECT path, size, mtime FROM digests").all() as any[]).map((r) => [r.path as string, r]));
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
    if (!prev || prev.size !== st.size || prev.mtime !== Math.floor(st.mtimeMs)) todo.push({ ...f, size: st.size, mtime: Math.floor(st.mtimeMs) });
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
  return { files: files.length, digested: count, kept: files.length - count, gone };
}

function rebuildPrompts(db: Store, cfg: Config, digests: Digest[]): number {
  db.run("DELETE FROM prompts");
  db.run("DELETE FROM prompts_fts");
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
  db.transaction(() => {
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

function fetchPrStates(db: Store, repo: string, numbers: number[], log: (m: string) => void): Map<number, PrState> {
  const out = new Map<number, PrState>();
  const remote = Bun.spawnSync(["git", "-C", repo, "remote", "get-url", "origin"]).stdout.toString().trim();
  const m = remote.match(/[:/]([^/:]+)\/([^/]+?)(?:\.git)?$/);
  if (!m) return out;
  const [owner, name] = [m[1]!, m[2]!];
  const slug = `${owner}/${name}`;
  const cached = new Map((db.query("SELECT number, state, merged_at FROM pr_states WHERE repo = ?").all(slug) as any[]).map((r) => [r.number as number, r]));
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
      save.run(slug, n, pr?.state ?? "NOT_A_PR", pr?.mergedAt ?? null, new Date().toISOString());
      if (pr?.state) cached.set(n, { number: n, state: pr.state, merged_at: pr.mergedAt });
    }
  }
  for (const n of numbers) {
    const c = cached.get(n);
    if (c && c.state !== "NOT_A_PR") out.set(n, { state: c.state, mergedAt: c.merged_at });
  }
  return out;
}

export async function scan(cfg: Config, opts: ScanOptions = {}): Promise<ScanResult> {
  const log = opts.log ?? (() => {});
  const now = opts.now ?? new Date();
  const db = openStore(cfg);
  const projects = (opts.projects?.length ? opts.projects : listProjects(cfg)).filter((p) => isDir(join(projectsDir(cfg), p)));

  let transcripts = { files: 0, digested: 0, kept: 0, gone: 0 };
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

  const result: ScanResult = { projects: [], transcripts, prompts, tools: 0 };
  for (const project of projects) {
    const dir = memoryDir(cfg, project);
    db.run("DELETE FROM notes WHERE project = ?", [project]);
    db.run("DELETE FROM notes_fts WHERE project = ?", [project]);
    db.run("DELETE FROM findings WHERE project = ?", [project]);
    if (!isDir(dir)) continue;
    const notes = loadNotes(project, dir);
    if (!notes.length) continue;
    const repo = projectRepo(cfg, project);

    let prStates: Map<number, PrState> | undefined;
    if (opts.gh && repo) {
      const numbers = [...new Set(notes.flatMap((n) => n.refs.prs))];
      log(`Looking up ${numbers.length} pull request(s) for ${basename(repo)}…`);
      prStates = fetchPrStates(db, repo, numbers, log);
    }

    const findings = runChecks({ cfg, project, notes, repo: repo ? buildRepoIndex(repo) : undefined, now, prStates, archived: archivedNotes(cfg, project) });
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
    };

    // A note a reader has ruled on stays out of the reading list until someone edits it: otherwise every
    // pass would nominate the same notes again. What the ruling asks for is tracked by `apply` and by flags.
    const decidedAt = new Map<string, string>();
    for (const e of readLedger(cfg)) if (e.event === "decide" && e.project === project) decidedAt.set(e.file, e.ts);

    db.transaction(() => {
      for (const n of notes) {
        const prov = buildProvenance(n, src, now);
        const mine = byFile.get(n.file) ?? [];
        const reviewed = (decidedAt.get(n.file) ?? "") > lastTouched(n);
        const { score, action } = n.kind !== "note" || reviewed ? { score: 0, action: "keep" } : scoreNote(n, mine, prov, now);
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

  const stamps = digests.flatMap((d) => [d.firstTs, d.lastTs]).filter((t): t is string => Boolean(t)).sort();
  setMeta(db, "lastScan", now.toISOString());
  setMeta(db, "window", { from: stamps[0], to: stamps[stamps.length - 1], sessions: new Set(digests.map((d) => d.session)).size, transcripts: rows.length, deleted: rows.filter((r) => !r.present).length });
  setMeta(db, "gh", Boolean(opts.gh));
  db.close();
  return result;
}
