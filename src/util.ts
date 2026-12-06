import { createHash } from "node:crypto";
import { existsSync, readdirSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

/** The home folder everything is discovered under. Overridable so tests never read the real one. */
export const HOME = process.env.AGENT_LIBRARIAN_HOME ?? homedir();

export const expandHome = (p: string): string => (p === "~" || p.startsWith("~/") ? HOME + p.slice(1) : p);
export const tildify = (p: string): string => (p.startsWith(HOME) ? "~" + p.slice(HOME.length) : p);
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
