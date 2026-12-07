import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import type { Config } from "./config.ts";
import { buildResolver, lastTouched, slug, type Note } from "./memory.ts";
import { daysBetween, expandHome, isoDay, listDir, tokens } from "./util.ts";

export type Severity = "info" | "warn" | "high";

export type Finding = {
  project: string;
  file: string;
  check: string;
  severity: Severity;
  detail: string;
  /** Other notes this finding points at (duplicates, collisions, link targets). */
  related?: string[];
  data?: Record<string, unknown>;
};

/** UNKNOWN: the note names the number and no lookup has asked about it yet. It may be open. */
export type PrState = { state: "OPEN" | "MERGED" | "CLOSED" | "UNKNOWN"; mergedAt?: string | null; isDraft?: boolean };

export type CheckInput = {
  cfg: Config;
  project: string;
  notes: Note[];
  repo?: RepoIndex;
  now: Date;
  /** PR number -> state, when the caller looked them up. */
  prStates?: Map<number, PrState>;
  /** Notes the librarian moved out of this project, by file name. */
  archived?: Map<string, { date: string; into?: string; name?: string }>;
  /** Ticket id -> state, as far as a lookup has told. Absent when no lookup was ever made. */
  ticketStates?: Map<string, TicketState>;
  /** Tool name -> the options its help text lists, for the tools the machine config names. */
  toolOptions?: Map<string, Set<string>>;
};

export type TicketState = { state: string; closed: boolean };

/**
 * Checks on trial: new, and not yet sampled on real notes. Their findings are reported as context
 * ("info"), so they neither add to a note's score nor show as a caution in recall. A check leaves the
 * list, and gets a weight, once a reader has gone through a sample of its findings (methods/M11).
 */
export const ON_TRIAL = new Set(["stale.symbol-moved", "stale.symbol-gone", "stale.ticket-state", "stale.tool-option"]);

/** Words that describe a moment, not a fact. In an old note they are probably no longer true. */
const VOLATILE =
  /\b(?:in progress|in review|WIP|not yet (?:merged|shipped|deployed|landed|released|done|fixed)|next steps?|open PR|draft PR|awaiting|waiting (?:on|for)|blocked on|tomorrow|yesterday|this week|next week|this sprint|still (?:open|pending|unmerged|in flight))\b/i;
/** A note that says an earlier belief changed. Some other note may still hold the old belief. */
const CORRECTION =
  /\b(?:supersede[sd]?|(?:was|were|is|are) wrong|correction:|corrected (?:on|from|after)|not true anymore|no longer (?:true|holds|applies|valid|accurate)|disproved|retracted|contrary to (?:what|the earlier|an earlier)|earlier (?:note|claim|belief|reading)|previously (?:thought|believed|claimed|said|assumed))\b/i;

/** What the checks need to know about a repo, gathered once. */
export type RepoIndex = {
  root: string;
  topLevel: Set<string>;
  /** Every tracked path, newline-framed, for suffix lookups. Absent outside a git repo. */
  tracked?: string;
  /** Which of these paths git would ignore: build output and local scratch, not code. */
  ignored: (paths: string[]) => Set<string>;
  /** Which of these paths any commit ever touched. A path git never knew was a local file, not code. */
  everTracked?: (paths: string[]) => Set<string>;
  /** Files of the repo in which this word occurs: tracked files in a git repo, every text file otherwise. */
  findWord: (word: string) => string[];
};

export function buildRepoIndex(root: string): RepoIndex {
  const ls = Bun.spawnSync(["git", "-C", root, "ls-files"], { stdout: "pipe", stderr: "ignore" });
  const tracked = ls.exitCode === 0 ? "\n" + ls.stdout.toString() : undefined;
  return {
    root,
    topLevel: new Set(listDir(root)),
    tracked,
    findWord: (word) => {
      // Literal and whole-word: a name from a note must never act as a pattern.
      const res = tracked
        ? Bun.spawnSync(["git", "-C", root, "grep", "-l", "-w", "-F", "-I", "-e", word], { stdout: "pipe", stderr: "ignore", timeout: 15_000 })
        : Bun.spawnSync(["grep", "-rlwIF", "--exclude-dir=.git", "--exclude-dir=node_modules", "-e", word, "."], { cwd: root, stdout: "pipe", stderr: "ignore", timeout: 15_000 });
      return res.stdout.toString().split("\n").filter(Boolean).map((p) => p.replace(/^\.\//, "")).sort();
    },
    ignored: (paths) => {
      if (!tracked || !paths.length) return new Set();
      const res = Bun.spawnSync(["git", "-C", root, "check-ignore", "--stdin"], { stdin: Buffer.from(paths.join("\n") + "\n"), stdout: "pipe", stderr: "ignore" });
      return new Set(res.stdout.toString().split("\n").filter(Boolean));
    },
    // Outside a git repo there is no history to ask, so the lookup is left out and callers fall back.
    everTracked: !tracked ? undefined : (paths) => {
      const hit = new Set<string>();
      if (!paths.length) return hit;
      // One history walk for all candidates. Literal pathspecs: a note's path must never act as a glob.
      const res = Bun.spawnSync(["git", "-C", root, "--literal-pathspecs", "log", "--all", "--format=", "--name-only", "--", ...paths], { stdout: "pipe", stderr: "ignore" });
      const touched = new Set(res.stdout.toString().split("\n").filter(Boolean));
      for (const p of paths) {
        if (touched.has(p)) hit.add(p);
        else for (const t of touched) if (t.startsWith(p + "/")) { hit.add(p); break; }
      }
      return hit;
    },
  };
}

export type PathReport = {
  /** Paths that were checked at all. */
  checked: number;
  /** Tracked code that is gone: not at the root, not under any folder, not ignored. */
  missingCode: string[];
  /** Worktrees that have been removed: the work they held is over. */
  goneWorktrees: string[];
  /** Local or ignored files cited as evidence that no longer exist. */
  missingLocal: string[];
  /** For a path in `missingCode`: where the one tracked file of the same name is now. */
  movedTo: Record<string, string>;
};

const WORKTREE = /(?:^|\/)(?:\.claude\/worktrees|\.wt|worktrees)\/[^/]+/;

/** The note already says the path is gone or elsewhere: citing it is deliberate, not drift. */
const KNOWN_GONE = /\b(?:does(?: not|n't) exist|no longer exists?|never existed|was (?:deleted|removed|dropped)|were (?:deleted|removed)|is gone|are gone|deleted (?:by|in)|removed (?:by|in)|untracked|uncommitted|not (?:committed|tracked)|stray|moved|renamed|squashed|replaced by|left the repo|formerly|used to (?:be|live|sit))\b/i;

function knownGone(path: string, body: string | undefined): boolean {
  if (!body) return false;
  const lines = body.split("\n").filter((l) => l.includes(path));
  return lines.length > 0 && lines.every((l) => KNOWN_GONE.test(l));
}

const isDir = (p: string): boolean => {
  try {
    return statSync(p).isDirectory();
  } catch {
    return false;
  }
};

/**
 * The other repos and folders a note names: `../tools`, `~/code/tools/src/x.ts`. A path the note cites may be
 * written from there. Each is taken up to the nearest folder with its own history, else as the folder named.
 */
function otherRoots(paths: string[], repo: RepoIndex | undefined, body?: string): string[] {
  const home = expandHome("~");
  const out = new Set<string>();
  // A neighbouring repo is often named in plain words, without backticks: "since then in ../tools".
  const plain = body?.match(/(?<![\w`\/.~])(?:\.\.\/|~\/)[\w.@+-]+(?:\/[\w.@+-]+)*/g) ?? [];
  for (const raw of [...paths, ...plain]) {
    if (out.size >= 8) break;
    let abs: string | undefined;
    if (raw.startsWith("~/") || /^\/(?:Users|home)\//.test(raw)) abs = expandHome(raw);
    else if (raw.startsWith("../") && repo) abs = resolve(repo.root, raw);
    if (!abs || !existsSync(abs)) continue;
    const named = isDir(abs) ? abs : dirname(abs);
    let root = named;
    for (let d = named, i = 0; i < 8 && d !== dirname(d) && d !== home; d = dirname(d), i++) {
      if (existsSync(join(d, ".git"))) {
        root = d;
        break;
      }
    }
    if (root === home || (repo && (root === repo.root || repo.root.startsWith(root + "/")))) continue;
    out.add(root);
    if (named !== root) out.add(named);
  }
  return [...out];
}

const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Classify backticked path tokens against the repo. `body` is the note text, to see how a path is spoken of. */
export function classifyPaths(paths: string[], repo: RepoIndex | undefined, body?: string): PathReport {
  const out: PathReport = { checked: 0, missingCode: [], goneWorktrees: [], missingLocal: [], movedTo: {} };
  const undecided: string[] = [];
  let roots: string[] | undefined;
  const elsewhere = (rel: string): boolean => (roots ??= otherRoots(paths, repo, body)).some((r) => existsSync(join(r, rel)));
  for (const raw of paths) {
    if (/[*<>{}$…]|\.\.\./.test(raw)) continue;
    if (raw.startsWith("~/") || raw.startsWith("/")) {
      // Only paths under a home or temp folder are worth checking; "/api/v2/x" is a route, not a file.
      if (!/^(?:~\/|\/Users\/|\/home\/|\/tmp\/|\/private\/|\/var\/)/.test(raw)) continue;
      out.checked++;
      if (existsSync(expandHome(raw))) continue;
      if (WORKTREE.test(raw)) out.goneWorktrees.push(raw);
      else out.missingLocal.push(raw);
      continue;
    }
    if (!repo) continue;
    const rel = raw.replace(/^\.\//, "").replace(/\/$/, "");
    const first = rel.split("/")[0]!;
    if (!repo.topLevel.has(first)) continue;
    out.checked++;
    if (existsSync(join(repo.root, rel))) continue;
    if (WORKTREE.test(rel)) out.goneWorktrees.push(raw);
    // A note inside a module often writes paths from that module's folder, not from the repo root.
    else if (repo.tracked && (repo.tracked.includes(`/${rel}\n`) || repo.tracked.includes(`/${rel}/`) || repo.tracked.includes(`/${rel}.`))) continue;
    else if (knownGone(raw, body)) continue;
    // The note names another repo or folder, and the path is there.
    else if (elsewhere(rel)) continue;
    else undecided.push(rel);
  }
  const ignored = repo ? repo.ignored(undecided) : new Set<string>();
  const local = (rel: string) => ignored.has(rel) || /^\.[^/]+\/(?:local|tmp|cache)\//.test(rel);
  const candidates = undecided.filter((rel) => !local(rel));
  // Without history (not a git repo) every unresolved path is taken as code.
  const tracked = repo?.everTracked ? repo.everTracked(candidates) : new Set(candidates);
  for (const rel of undecided) (local(rel) || !tracked.has(rel) ? out.missingLocal : out.missingCode).push(rel);
  // A file that left its place and whose name one tracked file still has was most likely moved there.
  if (repo?.tracked) {
    for (const rel of out.missingCode) {
      const base = rel.split("/").pop()!;
      const now = [...new Set([...repo.tracked.matchAll(new RegExp(`\\n((?:[^\\n]*/)?${escapeRe(base)})(?=\\n)`, "g"))].map((m) => m[1]!))];
      if (now.length === 1) out.movedTo[rel] = now[0]!;
    }
  }
  return out;
}

// --- code symbols, ticket states, tool options: claims a note makes that other sources can contradict ---

export type CodeRefs = {
  /** `path:line` citations. For a range, the last line. */
  lines: Array<{ path: string; line: number }>;
  /** A name the note places in a file: "`retryLimit` in `src/queue.ts`". */
  symbols: Array<{ symbol: string; path: string }>;
};

const FILE_TOKEN = /^(?:\.\/)?[\w.@+-]+(?:\/[\w.@+\[\]()-]+)*\/[\w.@+\[\]()-]*\.[A-Za-z][A-Za-z0-9]{0,5}$/;
const IDENT = "[A-Za-z_$][\\w$]*(?:(?:\\.|::|#)[A-Za-z_$][\\w$]*)*";
const SYMBOL_IN_FILE = new RegExp("`(" + IDENT + ")(?:\\(\\))?`[ \\t]*[(,]?[ \\t]*(?:(?:is|are|lives?|sits?|defined|declared|exported|implemented|found|set)[ \\t]+)?(?:in|at|from|inside)[ \\t]+`([^`\\n]{2,200})`", "g");
const FILE_HAS_SYMBOL = new RegExp("`([^`\\n]{2,200})`[ \\t]+(?:exports?|defines?|declares?|implements?|has|holds|contains)[ \\t]+`(" + IDENT + ")(?:\\(\\))?`", "g");
/** A name that is a file, not a symbol in one. */
const FILE_NAME = /\.(?:mdx?|[cm]?[jt]sx?|json|ya?ml|py|rb|go|rs|sh|sql|toml|lock|txt|s?css|html|env)$/i;
/** The note itself says the thing changed: quoting the old name is deliberate. */
const SAYS_CHANGED = /\b(?:renamed|moved|removed|deleted|replaced|dropped|no longer|used to|was called|formerly|is gone|are gone|deprecated)\b/i;

const stripLine = (t: string): string => t.replace(/:\d+(?:[-:]\d+)?$/, "").replace(/[.,;]+$/, "");

/** What a note says about the inside of files: line citations, and names it places in a file. */
export function extractCodeRefs(body: string): CodeRefs {
  const out: CodeRefs = { lines: [], symbols: [] };
  const seen = new Set<string>();
  const push = (symbol: string, rawPath: string) => {
    const path = stripLine(rawPath.trim());
    // The last part is what the file has to contain: `Queue.retryLimit` is found as `retryLimit`.
    const name = symbol.split(/\.|::|#/).pop()!;
    if (name.length < 3 || FILE_NAME.test(symbol) || !FILE_TOKEN.test(path) || seen.has(`${name}|${path}`)) return;
    seen.add(`${name}|${path}`);
    out.symbols.push({ symbol: name, path });
  };
  for (const line of body.split("\n")) {
    if (SAYS_CHANGED.test(line)) continue;
    for (const m of line.matchAll(/`([^`\n]{2,200}?):(\d{1,6})(?:([-:])(\d{1,6}))?`/g)) {
      const path = m[1]!.trim();
      if (FILE_TOKEN.test(path) && !seen.has(`:${path}:${m[2]}`)) {
        seen.add(`:${path}:${m[2]}`);
        // `41-60` is a range, and its end must exist; `41:7` is a line and a column.
        out.lines.push({ path, line: m[3] === "-" ? Math.max(Number(m[2]), Number(m[4])) : Number(m[2]) });
      }
    }
    for (const m of line.matchAll(SYMBOL_IN_FILE)) push(m[1]!, m[2]!);
    for (const m of line.matchAll(FILE_HAS_SYMBOL)) push(m[2]!, m[1]!);
  }
  return out;
}

export type CodeReport = {
  /** References whose file was found and read. */
  checked: number;
  moved: Array<{ symbol: string; path: string; now: string[] }>;
  gone: Array<{ symbol: string; path: string }>;
  /** Line citations past the end of the file. */
  pastEnd: Array<{ path: string; line: number; lines: number }>;
};

/** The file a note means by a repo-relative path: at the root, or the one tracked file that ends with it. */
function fileInRepo(repo: RepoIndex, raw: string): string | undefined {
  const rel = raw.replace(/^\.\//, "");
  const direct = join(repo.root, rel);
  try {
    if (statSync(direct).isFile()) return direct;
  } catch {
    // not at the root
  }
  if (!repo.tracked) return undefined;
  const hits = repo.tracked.split("\n").filter((p) => p.endsWith(`/${rel}`));
  return hits.length === 1 ? join(repo.root, hits[0]!) : undefined;
}

/** Check line citations and named symbols against the files. A file that is missing is the path check's business. */
export function checkCodeRefs(refs: CodeRefs, repo: RepoIndex | undefined): CodeReport {
  const out: CodeReport = { checked: 0, moved: [], gone: [], pastEnd: [] };
  if (!repo) return out;
  const texts = new Map<string, string | undefined>();
  const read = (path: string): string | undefined => {
    if (!texts.has(path)) {
      const file = fileInRepo(repo, path);
      let text: string | undefined;
      try {
        if (file && statSync(file).size <= 1_000_000) text = readFileSync(file, "utf8");
      } catch {
        // unreadable: say nothing
      }
      texts.set(path, text === undefined || text.includes("\u0000") ? undefined : text);
    }
    return texts.get(path);
  };
  for (const l of refs.lines) {
    const text = read(l.path);
    if (text === undefined) continue;
    out.checked++;
    const lines = text.replace(/\n$/, "").split("\n").length;
    if (l.line > lines) out.pastEnd.push({ path: l.path, line: l.line, lines });
  }
  for (const s of refs.symbols) {
    const text = read(s.path);
    if (text === undefined) continue;
    out.checked++;
    const word = new RegExp(`(?<![\\w$])${s.symbol.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\w$])`);
    if (word.test(text)) continue;
    const rel = s.path.replace(/^\.\//, "");
    const now = repo.findWord(s.symbol).filter((p) => p !== rel && !p.endsWith(`/${rel}`));
    if (now.length) out.moved.push({ symbol: s.symbol, path: s.path, now });
    else out.gone.push({ symbol: s.symbol, path: s.path });
  }
  return out;
}

/** Words that speak of a ticket as work still to come. */
const OPEN_WORK =
  /\b(?:blocked (?:on|by)|waiting (?:on|for)|awaiting|pending|depends on|in progress|in review|still open|is open|remains open|not (?:yet )?(?:done|fixed|shipped|merged|released|closed|resolved)|to be (?:done|fixed|handled)|will be (?:done|fixed|handled))\b/i;

/** Lines that speak of open work and name a ticket the tracker reports as closed. */
export function closedTicketClaims(body: string, states: Map<string, TicketState>): Array<{ ticket: string; phrase: string; state: string }> {
  const out: Array<{ ticket: string; phrase: string; state: string }> = [];
  const seen = new Set<string>();
  for (const line of body.split("\n")) {
    const phrase = line.match(OPEN_WORK)?.[0];
    if (!phrase) continue;
    for (const m of line.matchAll(/\b[A-Z][A-Z0-9]{1,7}-\d{1,6}\b/g)) {
      const s = states.get(m[0]);
      if (!s?.closed || seen.has(m[0])) continue;
      seen.add(m[0]);
      out.push({ ticket: m[0], phrase, state: s.state });
    }
  }
  return out;
}

const OPTION = /^--[a-z0-9][\w-]*/i;

/** The long options a help text lists. `--[no-]color` lists both forms. */
export function listedOptions(help: string): Set<string> {
  const out = new Set<string>();
  for (const m of help.matchAll(/(?<![\w-])--(\[no-\])?([a-z0-9][\w-]*)/gi)) {
    out.add(`--${m[2]}`);
    if (m[1]) out.add(`--no-${m[2]}`);
  }
  return out;
}

/**
 * Long options a note quotes for one of `tools`: inside a quoted command that runs the tool, or as a
 * quoted option on a line that names the tool. Short options are left out: one letter proves nothing.
 */
export function quotedOptions(body: string, tools: string[]): Array<{ tool: string; option: string }> {
  const out: Array<{ tool: string; option: string }> = [];
  const seen = new Set<string>();
  const add = (tool: string, raw: string) => {
    const option = raw.match(OPTION)?.[0];
    if (!option || seen.has(`${tool} ${option}`)) return;
    seen.add(`${tool} ${option}`);
    out.push({ tool, option });
  };
  let fenced = false;
  for (const line of body.split("\n")) {
    if (/^\s*(?:```|~~~)/.test(line)) {
      fenced = !fenced;
      continue;
    }
    if (SAYS_CHANGED.test(line)) continue;
    const spans = fenced ? [line] : [...line.matchAll(/`([^`\n]+)`/g)].map((m) => m[1]!);
    for (const span of spans) {
      const words = span.trim().split(/\s+/);
      // Options after the tool's name, up to the next command of the same line.
      for (const tool of tools) {
        const at = words.findIndex((w) => w === tool || w.endsWith(`/${tool}`));
        if (at < 0) continue;
        for (const w of words.slice(at + 1)) {
          if (/^(?:\||\|\||&&|;)$/.test(w)) break;
          add(tool, w);
        }
      }
      if (!fenced && words.length === 1 && OPTION.test(words[0]!)) {
        // A lone option belongs to the tool its own sentence names; the rest of a long line proves nothing.
        const sentence = line.split(/(?<=[.;!?])\s+/).find((s) => s.includes(`\`${span}\``)) ?? line;
        for (const tool of tools) if (new RegExp(`(?<![\\w-])${tool.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\w-])`).test(sentence)) add(tool, words[0]!);
      }
    }
  }
  return out;
}

type Vec = Map<string, number>;

function tfidf(docs: string[][]): Vec[] {
  const df = new Map<string, number>();
  for (const d of docs) for (const t of new Set(d)) df.set(t, (df.get(t) ?? 0) + 1);
  const n = docs.length;
  return docs.map((d) => {
    const tf = new Map<string, number>();
    for (const t of d) tf.set(t, (tf.get(t) ?? 0) + 1);
    const v: Vec = new Map();
    let norm = 0;
    for (const [t, f] of tf) {
      const w = (1 + Math.log(f)) * Math.log(1 + n / (df.get(t) ?? 1));
      v.set(t, w);
      norm += w * w;
    }
    norm = Math.sqrt(norm) || 1;
    for (const [t, w] of v) v.set(t, w / norm);
    return v;
  });
}

/** Cosine similarity for every pair that shares a term, through an inverted index. */
export function similarPairs(texts: string[], threshold: number): Array<[number, number, number]> {
  const vecs = tfidf(texts.map(tokens));
  const index = new Map<string, Array<[number, number]>>();
  vecs.forEach((v, i) => {
    for (const [t, w] of v) {
      let list = index.get(t);
      if (!list) index.set(t, (list = []));
      list.push([i, w]);
    }
  });
  const scores = new Map<number, number>();
  const n = texts.length;
  for (const list of index.values()) {
    // Terms in a third of all notes cannot make two notes near-duplicates; skipping them bounds the work.
    if (list.length > Math.max(50, n / 3)) continue;
    for (let a = 0; a < list.length; a++) {
      for (let b = a + 1; b < list.length; b++) {
        const key = list[a]![0] * n + list[b]![0];
        scores.set(key, (scores.get(key) ?? 0) + list[a]![1] * list[b]![1]);
      }
    }
  }
  const out: Array<[number, number, number]> = [];
  for (const [key, s] of scores) if (s >= threshold) out.push([Math.floor(key / n), key % n, s]);
  return out.sort((x, y) => y[2] - x[2]);
}

export function runChecks(input: CheckInput): Finding[] {
  const { cfg, project, notes, repo, now, prStates } = input;
  const findings: Finding[] = [];
  const add = (n: Note | string, check: string, severity: Severity, detail: string, extra: Partial<Finding> = {}) =>
    findings.push({ project, file: typeof n === "string" ? n : n.file, check, severity: ON_TRIAL.has(check) ? "info" : severity, detail, ...extra });

  const resolve = buildResolver(notes);
  const real = notes.filter((n) => n.kind === "note");
  const root = notes.find((n) => n.kind === "index-root");

  // --- structure: the injected index and what it can reach -------------------------------------
  if (!root) {
    if (real.length) add("MEMORY.md", "structure.no-index", "high", `${real.length} notes and no MEMORY.md: nothing is loaded at session start`);
  } else {
    const lines = root.body.split("\n").length;
    const { bytes: maxBytes, lines: maxLines } = cfg.indexBudget;
    const pct = Math.round((100 * root.bytes) / maxBytes);
    if (root.bytes > maxBytes || lines > maxLines) {
      add(root, "structure.index-budget", "high", `MEMORY.md is ${root.bytes} bytes / ${lines} lines, over the ${maxBytes} bytes / ${maxLines} lines the harness loads: the tail is silently dropped`);
    } else if (pct >= 70) {
      add(root, "structure.index-budget", "warn", `MEMORY.md is at ${pct}% of the ${maxBytes}-byte load limit (${root.bytes} bytes, ${lines} lines)`);
    }
    const longest = Math.max(...root.body.split("\n").map((l) => l.length));
    if (longest > 1500) add(root, "structure.index-dense", "info", `longest MEMORY.md line is ${longest} characters: dense lines are hard to scan and to edit safely`);
  }

  const depth = new Map<string, number>();
  if (root) {
    depth.set(root.file, 0);
    const queue = [root];
    while (queue.length) {
      const cur = queue.shift()!;
      for (const link of [...cur.mdLinks, ...cur.wikiLinks]) {
        const target = resolve(link);
        if (target && !depth.has(target.file)) {
          depth.set(target.file, depth.get(cur.file)! + 1);
          queue.push(target);
        }
      }
    }
  }

  // A link to a note the librarian archived: unlike a link to a note not written yet, this one is known dead.
  if (input.archived?.size) {
    const gone = new Map<string, { file: string; date: string; into?: string }>();
    for (const [file, a] of input.archived) {
      if (resolve(file)) continue;
      for (const key of [file.replace(/\.md$/, ""), a.name ?? ""]) if (slug(key)) gone.set(slug(key), { file, date: a.date, into: a.into });
    }
    for (const n of real) {
      const hits = [...new Set([...n.mdLinks, ...n.wikiLinks].filter((l) => !resolve(l)).map((l) => gone.get(slug(decodeURIComponent(l.split("/").pop() ?? l).replace(/\.md$/, "")))).filter((g) => g !== undefined))];
      for (const g of hits) {
        const next =
          g.into === n.file ? "; this note holds what lasts of it: drop the link"
          : g.into ? `; what lasts of it is in ${g.into}: point the link there (\`librarian relink ${g.file} ${g.into}\`) or drop it`
          : ": drop the link, point it at a note that covers the subject, or restore the note if it is still needed";
        add(n, "structure.link-to-archived", "warn", `links to ${g.file}, which was archived on ${g.date}${next}`, { related: g.into && g.into !== n.file ? [g.into] : [] });
      }
    }
  }

  for (const n of notes) {
    const dangling = n.mdLinks.filter((l) => !resolve(l));
    if (dangling.length) {
      add(n, "structure.dangling-link", n.kind === "note" ? "info" : "warn", `${dangling.length} link(s) to files that do not exist: ${dangling.slice(0, 5).join(", ")}`, { data: { dangling } });
    }
  }

  const names = new Map<string, Note[]>();
  for (const n of real) {
    if (n.name) names.set(n.name, [...(names.get(n.name) ?? []), n]);
    if (!n.hasFrontmatter) add(n, "structure.no-frontmatter", "warn", "no frontmatter: the note has no name, description or type to recall it by");
    else {
      if (!n.description) add(n, "structure.no-description", "warn", "no description: recall decides relevance from this line");
      if (n.typeSource === "top-level") add(n, "structure.legacy-type", "info", "type is a top-level key; the current format nests it under metadata");
      if (n.typeSource === "filename" || n.typeSource === "none") add(n, "structure.no-type", "warn", "no type in frontmatter");
    }
    const prefix = n.file.match(/^(user|feedback|project|reference)[_-]/)?.[1];
    if (prefix && n.type && prefix !== n.type) add(n, "structure.type-mismatch", "info", `filename says ${prefix}, frontmatter says ${n.type}`);
    if (n.bytes > cfg.oversizedBytes) add(n, "structure.oversized", "info", `${n.bytes} bytes: one note should hold one fact; split it or distil the durable part`);
    if (root && !depth.has(n.file)) add(n, "structure.orphan", "warn", "not reachable from MEMORY.md through any index or link: only a search will find it");
  }
  for (const [name, group] of names) {
    if (group.length > 1) for (const n of group) add(n, "structure.name-collision", "warn", `name "${name}" is shared by ${group.length} notes`, { related: group.filter((g) => g !== n).map((g) => g.file) });
  }

  // --- staleness -------------------------------------------------------------------------------
  for (const n of real) {
    const touched = lastTouched(n);
    const age = daysBetween(touched, now);
    const limit = cfg.staleDays[n.type ?? "default"] ?? cfg.staleDays.default;
    if (age > limit) add(n, "stale.age", "warn", `${n.type ?? "untyped"} note untouched for ${age} days (review after ${limit})`, { data: { age, limit } });

    const paths = classifyPaths(n.refs.paths, repo, n.body);
    if (paths.missingCode.length) {
      const m = paths.missingCode;
      // A path with a known new place is a line to correct, not a sign that the note's subject is gone.
      const lost = m.filter((p) => !paths.movedTo[p]);
      const named = m.slice(0, 4).map((p) => (paths.movedTo[p] ? `${p} (a file of that name is at ${paths.movedTo[p]})` : p));
      add(n, "stale.missing-path", lost.length >= 2 || (lost.length > 0 && m.length === paths.checked) ? "high" : "warn", `${m.length} of ${paths.checked} referenced path(s) were in the repo once and are gone now: ${named.join(", ")}`, { data: { missing: m, checked: paths.checked, movedTo: paths.movedTo } });
    }
    if (paths.goneWorktrees.length) {
      add(n, "stale.worktree-gone", "warn", `${paths.goneWorktrees.length} worktree(s) it points at have been removed, so that work is over: ${paths.goneWorktrees.slice(0, 3).join(", ")}`, { data: { gone: paths.goneWorktrees } });
    }
    if (paths.missingLocal.length) add(n, "stale.missing-evidence", "info", `${paths.missingLocal.length} local file(s) cited as evidence are gone: ${paths.missingLocal.slice(0, 3).join(", ")}`, { data: { missing: paths.missingLocal } });

    const volatile = n.body.match(VOLATILE)?.[0];
    if (volatile && age > 30) add(n, "stale.volatile-language", "warn", `says "${volatile}" and has not been touched for ${age} days`, { data: { phrase: volatile, age } });

    if (prStates && n.refs.prs.length) {
      const known = n.refs.prs.map((p) => [p, prStates.get(p)] as const).filter(([, s]) => s);
      const open = known.filter(([, s]) => s!.state === "OPEN" || s!.state === "UNKNOWN").map(([p]) => p);
      if (known.length && !open.length && n.type === "project") {
        add(n, "stale.work-landed", "warn", `all ${known.length} referenced PR(s) are merged or closed: what is left to remember from this project note?`, { data: { prs: known.map(([p, s]) => `${p}:${s!.state}`) } });
      }
      const saysOpen = /\b(?:(?:PR|pull request|#\d+|stack|branch)\b[^.\n]{0,40}\b(?:is|are|still|remains?|left)\s+(?:open|in draft|a draft|in review|unmerged)|(?:open|draft) PRs?\b|awaiting review|in review|needs review|not (?:yet )?merged|unmerged)\b/i.test(n.body);
      if (saysOpen && known.length && !open.length) add(n, "stale.pr-state", "warn", "text speaks of open or in-review work, but every referenced PR is merged or closed");
    }
    const code = checkCodeRefs(extractCodeRefs(n.body), repo);
    if (code.moved.length) {
      const list = code.moved.slice(0, 3).map((m) => `\`${m.symbol}\` is no longer in ${m.path} and now occurs in ${m.now.slice(0, 3).join(", ")}${m.now.length > 3 ? ` and ${m.now.length - 3} more` : ""}`);
      add(n, "stale.symbol-moved", "warn", `${list.join("; ")}${code.moved.length > 3 ? `; and ${code.moved.length - 3} more` : ""}`, { data: { moved: code.moved.map((m) => ({ ...m, now: m.now.slice(0, 10) })) } });
    }
    if (code.gone.length || code.pastEnd.length) {
      const list = [...code.gone.map((g) => `\`${g.symbol}\` is no longer in ${g.path}, nor anywhere else in the code`), ...code.pastEnd.map((p) => `cites line ${p.line} of ${p.path}, which now has ${p.lines} lines`)];
      add(n, "stale.symbol-gone", "warn", `${list.slice(0, 3).join("; ")}${list.length > 3 ? `; and ${list.length - 3} more` : ""}`, { data: { gone: code.gone, pastEnd: code.pastEnd } });
    }

    if (input.ticketStates?.size && n.refs.tickets.length) {
      const claims = closedTicketClaims(n.body, input.ticketStates);
      if (claims.length) add(n, "stale.ticket-state", "warn", claims.slice(0, 3).map((c) => `says "${c.phrase}" of ${c.ticket}, which the tracker reports as "${c.state}"`).join("; "), { data: { claims } });
    }

    if (input.toolOptions?.size) {
      const unlisted = quotedOptions(n.body, [...input.toolOptions.keys()]).filter((q) => {
        const listed = input.toolOptions!.get(q.tool)!;
        // `--no-x` is the usual negation of a listed `--x`; `--help` and `--version` are everywhere.
        return !listed.has(q.option) && !listed.has(q.option.replace(/^--no-/, "--")) && !/^--(?:help|version)$/.test(q.option);
      });
      if (unlisted.length) add(n, "stale.tool-option", "warn", `quotes ${unlisted.slice(0, 4).map((u) => `\`${u.option}\` for ${u.tool}`).join(", ")}, which the tool's help does not list`, { data: { unlisted } });
    }

    if (CORRECTION.test(n.body)) add(n, "contradiction.self-correction", "info", `records a changed belief ("${n.body.match(CORRECTION)![0]}"): check that no other note still holds the old one`);
  }

  // --- similarity: near-duplicates, and pairs of notes that speak about the same subject ---------
  const texts = real.map((n) => `${n.name ?? ""} ${n.description ?? ""} ${n.body}`);
  const cosine = new Map<string, number>();
  const pairKey = (a: number, b: number) => (a < b ? `${a}|${b}` : `${b}|${a}`);
  for (const [a, b, score] of similarPairs(texts, Math.min(0.3, cfg.nearDuplicate))) cosine.set(pairKey(a, b), score);

  const duplicates = new Set<string>();
  for (const [key, score] of cosine) {
    if (score < cfg.nearDuplicate) continue;
    duplicates.add(key);
    const [x, y] = key.split("|").map((i) => real[Number(i)]!) as [Note, Note];
    const detail = (other: Note) => `${Math.round(score * 100)}% similar to ${other.file}: merge, or state how they differ`;
    add(x, "duplicate.near", "warn", detail(y), { related: [y.file], data: { score } });
    add(y, "duplicate.near", "warn", detail(x), { related: [x.file], data: { score } });
  }

  // Two notes are about the same subject when they name the same rare things (a pull request, a
  // ticket, a commit, a file) or read alike. If neither cites the other, nothing guarantees they
  // agree: that pair is where a contradiction would hide. Deciding whether they do disagree takes
  // reading, so this check only nominates pairs.
  const entities = real.map((n) => new Set([...n.refs.prs.map((p) => `#${p}`), ...n.refs.tickets, ...n.refs.shas, ...n.refs.paths.filter((p) => p.includes("/") && p.length > 12)]));
  const owners = new Map<string, number[]>();
  entities.forEach((set, i) => {
    for (const e of set) owners.set(e, [...(owners.get(e) ?? []), i]);
  });
  const shared = new Map<string, string[]>();
  for (const [entity, list] of owners) {
    // An entity named by many notes says little about any two of them.
    if (list.length < 2 || list.length > 8) continue;
    for (let a = 0; a < list.length; a++) for (let b = a + 1; b < list.length; b++) shared.set(pairKey(list[a]!, list[b]!), [...(shared.get(pairKey(list[a]!, list[b]!)) ?? []), entity]);
  }
  const linked = (a: Note, b: Note) => [...a.mdLinks, ...a.wikiLinks].some((l) => resolve(l) === b) || [...b.mdLinks, ...b.wikiLinks].some((l) => resolve(l) === a);
  const candidates = [...shared.entries()]
    .filter(([key]) => !duplicates.has(key))
    .map(([key, common]) => {
      const [i, j] = key.split("|").map(Number) as [number, number];
      const [a, b] = [real[i]!, real[j]!];
      const union = new Set([...entities[i]!, ...entities[j]!]).size;
      const jaccard = common.length / Math.max(1, union);
      const cos = cosine.get(key) ?? 0;
      const gap = Math.abs(daysBetween(lastTouched(a), lastTouched(b)));
      const corrects = CORRECTION.test(a.body) || CORRECTION.test(b.body);
      const sameSubject = (cos >= 0.4 && common.length >= 1) || (common.length >= 2 && jaccard >= 0.25) || common.length >= 4;
      return { a, b, common, jaccard, cos, gap, corrects, sameSubject, rank: cos * 2 + jaccard * 2 + Math.min(common.length, 5) * 0.2 + (gap >= 14 ? 0.5 : 0) + (corrects ? 0.5 : 0) };
    })
    .filter((c) => c.sameSubject && !linked(c.a, c.b))
    .sort((x, y) => y.rank - x.rank);
  const partners = new Map<string, number>();
  for (const c of candidates) {
    // Cap partners per note so one hub note does not flood the queue.
    if ((partners.get(c.a.file) ?? 0) >= 2 || (partners.get(c.b.file) ?? 0) >= 2) continue;
    partners.set(c.a.file, (partners.get(c.a.file) ?? 0) + 1);
    partners.set(c.b.file, (partners.get(c.b.file) ?? 0) + 1);
    const [older, newer] = lastTouched(c.a) <= lastTouched(c.b) ? [c.a, c.b] : [c.b, c.a];
    // Written far apart, or one of them records a changed belief: the likelier place for old and new to disagree.
    const severity: Severity = c.gap >= 14 || c.corrects ? "warn" : "info";
    const what = `same subject as %s (${c.common.slice(0, 4).join(", ")}${c.cos >= 0.3 ? `; ${Math.round(c.cos * 100)}% similar wording` : ""}), ${c.gap} days apart, neither cites the other`;
    const data = { shared: c.common, rank: Math.round(c.rank * 100) / 100, cosine: Math.round(c.cos * 100) / 100 };
    add(newer, "contradiction.candidate", severity, `${what.replace("%s", older.file)}: read both; if they disagree, fix the older or flag both`, { related: [older.file], data });
    add(older, "contradiction.candidate", severity, `${what.replace("%s", newer.file)}: the newer note may supersede this one`, { related: [newer.file], data });
  }

  return findings;
}

/** Days from the note's last touch to `now`. */
export const noteAge = (n: Note, now: Date): number => daysBetween(lastTouched(n), now);
export const today = (now: Date): string => isoDay(now);
