import { createHash } from "node:crypto";
import { existsSync, readdirSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join, sep } from "node:path";

/** The home folder everything is discovered under. Overridable so tests never read the real one. */
export const HOME = process.env.AGENT_LIBRARIAN_HOME ?? homedir();

export const expandHome = (p: string): string => (p === "~" || p.startsWith("~/") ? HOME + p.slice(1) : p);
export const tildify = (p: string): string => (p.startsWith(HOME) ? "~" + p.slice(HOME.length) : p);
/** A folder named after a version: `1.4.5`, `v22.3.0`. A version manager removes it when the runtime is upgraded. */
const VERSION_SEGMENT = /^v?\d+\.\d+(?:\.\d+)?(?:[-+][\w.]+)?$/;

/**
 * The path to print for the runtime in an entry that outlives this process: a schedule, a hook. Where the
 * running file sits in a folder named after its version, a link named `latest` or `current` beside that
 * folder, or the runtime found on the PATH, is used when it leads to the same file. `pinned` says none did:
 * the entry then stops working when that version is removed.
 */
export function stableRuntime(execPath: string = process.execPath, onPath: string | null = Bun.which("bun")): { path: string; pinned: boolean } {
  const hasVersion = (p: string) => p.split(sep).some((s) => VERSION_SEGMENT.test(s));
  if (!hasVersion(execPath)) return { path: execPath, pinned: false };
  const real = (p: string): string | undefined => {
    try {
      return realpathSync(p);
    } catch {
      return undefined;
    }
  };
  const target = real(execPath);
  const parts = execPath.split(sep);
  const i = parts.findIndex((s) => VERSION_SEGMENT.test(s));
  const links = ["latest", "current"].map((name) => [...parts.slice(0, i), name, ...parts.slice(i + 1)].join(sep));
  for (const c of [...links, ...(onPath ? [onPath] : [])]) if (!hasVersion(c) && target && real(c) === target) return { path: c, pinned: false };
  return { path: execPath, pinned: true };
}

/** Said next to a printed entry whose runtime path will not survive an upgrade. */
export const RUNTIME_PINNED = "The runtime's path names a version, and no path without one leads to the same file. This entry stops working when that version is removed: print it again after an upgrade.";

export const sha = (s: string): string => createHash("sha1").update(s).digest("hex").slice(0, 12);

export const isoDay = (d: Date | string | number): string => new Date(d).toISOString().slice(0, 10);
export const daysBetween = (from: Date | string | number, to: Date | string | number): number =>
  Math.floor((+new Date(to) - +new Date(from)) / 86_400_000);

export function listDir(dir: string): string[] {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
}

export function isDir(p: string): boolean {
  try {
    return statSync(p).isDirectory();
  } catch {
    return false;
  }
}

/** Depth-limited walk that yields files matching `match`. Symlinked directories are followed once. */
export function* walk(root: string, maxDepth: number, match: (name: string, path: string) => boolean): Generator<string> {
  const stack: Array<[string, number]> = [[root, 0]];
  while (stack.length) {
    const [dir, depth] = stack.pop()!;
    for (const name of listDir(dir)) {
      if (name === "node_modules" || name === ".git") continue;
      const p = join(dir, name);
      let st;
      try {
        st = statSync(p);
      } catch {
        continue;
      }
      if (st.isDirectory()) {
        if (depth < maxDepth) stack.push([p, depth + 1]);
      } else if (match(name, p)) yield p;
    }
  }
}

const STOP = new Set(
  "the and for that this with from have has had not are was were but you your our its into than then they them their there here what when where which while will would can could should may might also just only more most some any all each per via about over under after before been being does did done use used using new old one two see etc non yes".split(
    " ",
  ),
);

/** Lowercased word tokens used for similarity. Keeps identifiers and ticket-like tokens whole. */
export function tokens(text: string): string[] {
  const out: string[] = [];
  for (const raw of text.toLowerCase().match(/[a-z][a-z0-9_]{2,}(?:-[a-z0-9]+)*/g) ?? []) {
    if (!STOP.has(raw)) out.push(raw);
  }
  return out;
}

export function fmtBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(1)} GB`;
}

export const exists = existsSync;

export function pick<T>(xs: T[], n: number): T[] {
  return xs.length <= n ? xs : xs.slice(0, n);
}

export function countBy<T>(xs: Iterable<T>, key: (x: T) => string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const x of xs) {
    const k = key(x);
    out[k] = (out[k] ?? 0) + 1;
  }
  return out;
}
