import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import type { NoteType } from "./config.ts";
import { parseFrontmatter } from "./frontmatter.ts";
import { listDir, sha } from "./util.ts";

export type Refs = {
  prs: number[];
  tickets: string[];
  shas: string[];
  /** Backticked path-like tokens. Classified against a repo later, in the checks. */
  paths: string[];
  urls: string[];
  /** Absolute dates written in the body, ISO form. */
  dates: string[];
};

export type Note = {
  project: string;
  file: string;
  path: string;
  kind: "index-root" | "index" | "note";
  hasFrontmatter: boolean;
  name?: string;
  description?: string;
  type?: NoteType;
  /** Where the type came from: nested metadata (current format), a top-level key (legacy), or the filename. */
  typeSource: "metadata" | "top-level" | "filename" | "none";
  originSessionId?: string;
  /** `modified` from frontmatter when present. */
  modified?: string;
  bytes: number;
  mtime: string;
  birthtime: string;
  hash: string;
  body: string;
  bodyOffset: number;
  mdLinks: string[];
  wikiLinks: string[];
  refs: Refs;
};

const TYPES = new Set(["user", "feedback", "project", "reference"]);
/** Prefixes that look like ticket keys but are standards, encodings or hashes. */
const NOT_TICKET = new Set(["UTF", "SHA", "ISO", "RFC", "HTTP", "TLS", "AES", "ES", "MD", "CVE", "GPT", "V", "P", "H", "X", "IPV", "OAUTH", "ECMA", "COVID", "UTC"]);

const uniq = <T>(xs: T[]): T[] => [...new Set(xs)];

export function extractRefs(body: string): Refs {
  const prs = uniq([
    ...[...body.matchAll(/(?<![\w/&])#(\d{3,6})\b/g)].map((m) => Number(m[1])),
    ...[...body.matchAll(/\/pull\/(\d{1,6})\b/g)].map((m) => Number(m[1])),
  ]);
  const tickets = uniq(
    [...body.matchAll(/\b([A-Z][A-Z0-9]{1,7})-(\d{1,6})\b/g)].filter((m) => !NOT_TICKET.has(m[1]!)).map((m) => m[0]),
  );
  const ticks = [...body.matchAll(/`([^`\n]{2,200})`/g)].map((m) => m[1]!.trim());
  const shas = uniq(ticks.filter((t) => /^[0-9a-f]{7,40}$/.test(t) && /\d/.test(t) && /[a-f]/.test(t)));
  const paths = uniq(
    ticks
      .map((t) => t.replace(/:\d+(?:[-:]\d+)?$/, "").replace(/[.,;]+$/, ""))
      .filter((t) => /^(?:~\/|\.{0,2}\/)?[\w.@+-]+(?:\/[\w.@+\[\]()-]+)+\/?$/.test(t) && !/^\d+\/\d+/.test(t)),
  );
  const urls = uniq([...body.matchAll(/https?:\/\/[^\s)>\]`"']+/g)].map((m) => m[0].replace(/[.,;]+$/, "")));
  const dates = uniq(
    [...body.matchAll(/\b(20\d{2})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])\b/g)].map((m) => m[0]),
  ).sort();
  return { prs, tickets, shas, paths, urls, dates };
}

export function extractLinks(body: string): { mdLinks: string[]; wikiLinks: string[] } {
  const mdLinks = uniq(
    [...body.matchAll(/\]\(([^)\s]+?\.md)(?:#[^)]*)?\)/g)].map((m) => m[1]!).filter((l) => !/^https?:/.test(l)),
  );
  const wikiLinks = uniq([...body.matchAll(/\[\[([^\]|\n]+)(?:\|[^\]]*)?\]\]/g)].map((m) => m[1]!.trim()));
  return { mdLinks, wikiLinks };
}

/** Body text that is mostly a list of links is an index, whatever its filename says. */
function looksLikeIndex(file: string, body: string, hasFrontmatter: boolean): boolean {
  if (/^index[_-]/i.test(file)) return true;
  if (hasFrontmatter) return false;
  const lines = body.split("\n").filter((l) => l.trim());
  if (lines.length < 3) return false;
  const linkLines = lines.filter((l) => /\]\([^)]+\.md\)/.test(l)).length;
  return linkLines / lines.length > 0.6;
}

export function loadNote(project: string, dir: string, file: string): Note {
  const path = join(dir, file);
  const text = readFileSync(path, "utf8");
  const st = statSync(path);
  const fm = parseFrontmatter(text);
  const meta = typeof fm.data.metadata === "object" && fm.data.metadata ? fm.data.metadata : {};

  let type: NoteType | undefined;
  let typeSource: Note["typeSource"] = "none";
  const prefix = file.match(/^(user|feedback|project|reference)[_-]/)?.[1];
  if (TYPES.has(meta.type)) [type, typeSource] = [meta.type, "metadata"];
  else if (TYPES.has(fm.data.type)) [type, typeSource] = [fm.data.type, "top-level"];
  else if (prefix) [type, typeSource] = [prefix as NoteType, "filename"];

  const kind: Note["kind"] = file === "MEMORY.md" ? "index-root" : looksLikeIndex(file, fm.body, fm.has) ? "index" : "note";

  return {
    project,
    file,
    path,
    kind,
    hasFrontmatter: fm.has,
    name: typeof fm.data.name === "string" ? fm.data.name : undefined,
    description: typeof fm.data.description === "string" ? fm.data.description : undefined,
    type,
    typeSource,
    originSessionId: meta.originSessionId ?? fm.data.originSessionId,
    modified: meta.modified ?? fm.data.modified,
    bytes: st.size,
    mtime: st.mtime.toISOString(),
    birthtime: (st.birthtimeMs > 0 ? st.birthtime : st.mtime).toISOString(),
    hash: sha(text),
    body: fm.body,
    bodyOffset: fm.bodyOffset,
    ...extractLinks(fm.body),
    refs: extractRefs(fm.body),
  };
}

export function loadNotes(project: string, dir: string): Note[] {
  return listDir(dir)
    .filter((f) => f.endsWith(".md"))
    .sort()
    .map((f) => loadNote(project, dir, f));
}

/** Normal form used to match a [[wiki link]] to a note by its name or its filename. */
export const slug = (s: string): string =>
  s
    .toLowerCase()
    .replace(/\.md$/, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

export type Resolver = (link: string) => Note | undefined;

export function buildResolver(notes: Note[]): Resolver {
  const byFile = new Map<string, Note>();
  const bySlug = new Map<string, Note>();
  for (const n of notes) {
    byFile.set(n.file, n);
    const stem = n.file.replace(/\.md$/, "");
    for (const key of [stem, stem.replace(/^(user|feedback|project|reference)[_-]/, ""), n.name ?? ""]) {
      const s = slug(key);
      if (s && !bySlug.has(s)) bySlug.set(s, n);
    }
  }
  return (link) => {
    const base = decodeURIComponent(link.split("/").pop() ?? link);
    return byFile.get(base) ?? byFile.get(base + ".md") ?? bySlug.get(slug(base));
  };
}

/** The moment a note was last known to be touched: frontmatter `modified` when present, else file mtime. */
export const lastTouched = (n: Note): string => {
  const m = n.modified && !Number.isNaN(+new Date(n.modified)) ? new Date(n.modified).toISOString() : undefined;
  return m && m > n.mtime ? m : n.mtime;
};
