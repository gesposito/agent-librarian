import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expandHome, HOME, isDir, listDir } from "./util.ts";

export type NoteType = "user" | "feedback" | "project" | "reference";

/** `match` is a case-insensitive regex over "name description". `kind` limits the rule to one kind of tool. */
export type IntentRule = { intent: string; match: string; kind?: string };

const SHELL_UTILITIES =
  "head|tail|grep|egrep|fgrep|sed|awk|cat|ls|cut|wc|sort|uniq|tr|tee|nl|paste|comm|cmp|diff|find|xargs|mkdir|rmdir|rm|cp|mv|ln|touch|chmod|chown|stat|du|df|date|sleep|seq|pwd|which|whereis|type|basename|dirname|realpath|readlink|base64|shasum|sha256sum|md5|md5sum|tar|gzip|gunzip|zip|unzip|ps|pgrep|pkill|kill|lsof|top|sysctl|uname|whoami|id|hostname|env|printenv|printf|bash|zsh|sh|perl|python|python3(?:\\.\\d+)?|ruby|open|file|less|more|column|fold|rev|tac|yes|true|false|test|time|mdfind|pmset|sw_vers|osascript|pbcopy|pbpaste|nc|dig|ping|say|uptime|od|strings|mktemp|patch|hexdump|xxd";

/** Generic intent groups, first match wins. Org-specific tools belong in the machine config, not here. */
export const DEFAULT_INTENTS: IntentRule[] = [
  { intent: "shell-utility", kind: "cli", match: `^(?:${SHELL_UTILITIES})(?:\\s|$)` },
  { intent: "shell-utility", kind: "builtin", match: "^Bash(?:\\s|$)" },
  { intent: "understand-code", kind: "builtin", match: "^(?:Read|Grep|Glob|LSP)(?:\\s|$)" },
  { intent: "change-code", kind: "builtin", match: "^(?:Edit|Write|MultiEdit|NotebookEdit)(?:\\s|$)" },
  { intent: "docs-lookup", kind: "builtin", match: "^(?:WebFetch|WebSearch)(?:\\s|$)" },
  { intent: "meta-agent", kind: "builtin", match: "." },
  { intent: "meta-agent", kind: "agent", match: "." },
  { intent: "memory-knowledge", match: "librarian|\\bmemory\\b|handoff" },
  { intent: "incident", match: "incident|pagerduty|on-?call|postmortem" },
  { intent: "browser", match: "chrome|browser|playwright|puppeteer|selenium|webdriver|wdio" },
  { intent: "flags-experiments", match: "feature.?(?:flag|gate)|launchdarkly|experiment" },
  { intent: "observe", match: "observab|grafana|\\blogs?\\b|\\btraces?\\b|\\bmetrics?\\b|\\balerts?\\b|sentry|datadog|telemetry|\\bapm\\b|dashboard" },
  { intent: "security", match: "secur|supply.?chain|lockfile|vulnerab|\\bcve\\b|socket" },
  { intent: "env-secrets", match: "^(?:mise|asdf|nvm|fnm|direnv|doppler|op|vault|dotenv|brew)(?:\\s|$)|secrets? manag" },
  { intent: "perf", match: "perf|bench|\\bheap\\b|profil|flame" },
  { intent: "version-control", match: "^(?:git|gh|hub|glab)(?:\\s|$)|pull request|\\bprs?\\b|pr-|commit|worktree|rebase|renovate|backport" },
  { intent: "data", match: "prisma|migration|postgres|psql|\\bsql\\b|redis|database|sqlite" },
  { intent: "deploy-cloud", match: "kubectl|kustomize|\\bhelm\\b|\\baws\\b|gcloud|terraform|deploy|rollout|\\bcloud\\b|docker|firebase" },
  { intent: "build-test", match: "jest|vitest|\\btest|lint|eslint|prettier|typecheck|^tsc|\\bnx\\b|\\bbuild\\b|compile|^(?:yarn|pnpm|npm|npx|bun|bunx|node|deno|make|cargo|go|tsx|ts-node|shellcheck|shfmt)(?:\\s|$)|upgrade|dependenc" },
  { intent: "docs-lookup", match: "context7|ctx7|find-docs|\\bdocs?\\b|documentation" },
  { intent: "understand-code", match: "ast-grep|^(?:sg|rg|jq|yq|fd|tree|bat)(?:\\s|$)|outline|explore" },
  { intent: "plan-design", match: "\\bplan|\\bdesign\\b|openspec|\\bspecs?\\b|architect|standards|pattern|invariant" },
  { intent: "comms-tracking", match: "slack|linear|notion|gmail|calendar|drive|meeting|jira|asana|intercom|ticket" },
  { intent: "ui-design", match: "figma|framer|design-system|\\bcomponents?\\b|\\bui\\b" },
  { intent: "meta-agent", match: "skill|\\bagents?\\b|workflow|quota|\\bllm\\b|claude|codex|cursor|devin|\\bmcp\\b" },
  { intent: "change-code", match: "refactor|codemod" },
  { intent: "network", kind: "cli", match: "^(?:curl|wget|http|ssh|scp|rsync)(?:\\s|$)" },
  { intent: "media", kind: "cli", match: "^(?:ffmpeg|ffprobe|sips|magick|convert|exiftool)(?:\\s|$)" },
  { intent: "project-rules", kind: "rule", match: "." },
  { intent: "meta-agent", kind: "hook", match: "." },
];

export type Config = {
  /** Machine-local output: index, session digests, decision log, reports, archive. Holds private content. */
  dataDir: string;
  claudeHome: string;
  /** Claude project key (folder name under <claudeHome>/projects) -> repo root. Auto-resolved when absent. */
  projects: Record<string, { repo?: string }>;
  /** Extra folders of executables to list in the tool catalog. */
  scriptDirs: Array<{ scope: string; path: string }>;
  /** Folders inside a repo that hold machine-local files kept out of git, relative to the repo root. */
  localDirs: string[];
  /** A note older than this many days since its last touch is due for review. */
  staleDays: Record<NoteType | "default", number>;
  /** Limits of the injected index (MEMORY.md): what the harness loads at session start. */
  indexBudget: { bytes: number; lines: number };
  /** Notes larger than this are flagged as candidates to split or distil. */
  oversizedBytes: number;
  /** Ordered: first match wins. Rules from the machine config run before the built-in ones. */
  intents: IntentRule[];
  /** Cosine similarity at or above which two notes count as near-duplicates. */
  nearDuplicate: number;
  /**
   * Tool name -> the command, or commands, that print its help. Options a note quotes for the tool are
   * checked against that text. Each command is split on spaces and run without a shell.
   */
  toolHelp: Record<string, string | string[]>;
  /**
   * A command that prints the state of one ticket on its first line of output. `{id}` is replaced by the
   * ticket's id; without it the id is added as the last argument. Run only by `scan --tickets`. Empty: no lookup.
   */
  ticketCommand: string;
  /** Case-insensitive regex over that state: a match means the ticket is closed. */
  ticketClosed: string;
};

export const DEFAULTS: Config = {
  dataDir: "~/.local/share/agent-librarian",
  claudeHome: "~/.claude",
  projects: {},
  scriptDirs: [],
  localDirs: [],
  staleDays: { project: 45, reference: 180, feedback: 365, user: 365, default: 180 },
  indexBudget: { bytes: 25_000, lines: 200 },
  oversizedBytes: 12_000,
  intents: [],
  nearDuplicate: 0.6,
  toolHelp: {},
  ticketCommand: "",
  ticketClosed: "^(?:done|closed|resolved|completed?|cancell?ed|shipped|released|merged|duplicate|won'?t[ -]?(?:do|fix)|rejected|obsolete)\\b",
};

export function configPath(): string {
  return expandHome(process.env.AGENT_LIBRARIAN_CONFIG ?? "~/.config/agent-librarian/config.json");
}

export function loadConfig(overrides: Partial<Config> = {}): Config {
  let file: Partial<Config> = {};
  const p = configPath();
  if (existsSync(p)) {
    try {
      file = JSON.parse(readFileSync(p, "utf8"));
    } catch (e) {
      throw new Error(`Cannot parse config at ${p}: ${(e as Error).message}`);
    }
  }
  const merged: Config = {
    ...DEFAULTS,
    ...file,
    ...overrides,
    staleDays: { ...DEFAULTS.staleDays, ...file.staleDays, ...overrides.staleDays },
    indexBudget: { ...DEFAULTS.indexBudget, ...file.indexBudget, ...overrides.indexBudget },
    projects: { ...file.projects, ...overrides.projects },
    toolHelp: { ...file.toolHelp, ...overrides.toolHelp },
    scriptDirs: [...(file.scriptDirs ?? []), ...(overrides.scriptDirs ?? [])],
    // Machine rules run first so they can claim org-specific names before the generic ones.
    intents: [...(overrides.intents ?? []), ...(file.intents ?? []), ...DEFAULT_INTENTS],
  };
  if (process.env.AGENT_LIBRARIAN_DATA) merged.dataDir = process.env.AGENT_LIBRARIAN_DATA;
  if (process.env.AGENT_LIBRARIAN_CLAUDE_HOME) merged.claudeHome = process.env.AGENT_LIBRARIAN_CLAUDE_HOME;
  merged.dataDir = expandHome(merged.dataDir);
  merged.claudeHome = expandHome(merged.claudeHome);
  for (const s of merged.scriptDirs) s.path = expandHome(s.path);
  for (const k of Object.keys(merged.projects)) {
    const r = merged.projects[k]?.repo;
    if (r) merged.projects[k] = { repo: expandHome(r) };
  }
  return merged;
}

export function ensureDataDir(cfg: Config): string {
  mkdirSync(cfg.dataDir, { recursive: true });
  return cfg.dataDir;
}

export const projectsDir = (cfg: Config): string => join(cfg.claudeHome, "projects");
export const memoryDir = (cfg: Config, project: string): string => join(projectsDir(cfg), project, "memory");

/**
 * Claude names a project folder after its working directory with every "/" and "." turned into "-".
 * That is lossy, so walk the filesystem and take the first path whose segments rebuild the key.
 */
export function resolveProjectPath(key: string, root = "/"): string | undefined {
  const parts = key.replace(/^-/, "").split("-");
  const seen = new Set<string>();
  const visit = (dir: string, i: number): string | undefined => {
    if (i >= parts.length) return dir;
    const memo = `${dir}|${i}`;
    if (seen.has(memo)) return undefined;
    seen.add(memo);
    const entries = new Set(listDir(dir));
    for (let j = parts.length; j > i; j--) {
      const joined = parts.slice(i, j);
      const candidates = new Set<string>([joined.join("-"), joined.join("."), joined.join("_")]);
      // An empty segment comes from a leading dot: "/.config" becomes "--config".
      if (joined[0] === "" && joined.length > 1) candidates.add("." + joined.slice(1).join("-"));
      for (const name of candidates) {
        if (!name || !entries.has(name)) continue;
        const next = join(dir, name);
        if (!isDir(next)) continue;
        const hit = visit(next, j);
        if (hit) return hit;
      }
    }
    return undefined;
  };
  return visit(root, 0);
}

export function projectRepo(cfg: Config, project: string): string | undefined {
  const configured = cfg.projects[project]?.repo;
  if (configured) return isDir(configured) ? configured : undefined;
  return resolveProjectPath(project);
}

export function listProjects(cfg: Config): string[] {
  return listDir(projectsDir(cfg)).filter((n) => isDir(join(projectsDir(cfg), n)));
}

export { HOME };
