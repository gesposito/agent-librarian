import { Database } from "bun:sqlite";
import { join } from "node:path";
import { ensureDataDir, type Config } from "./config.ts";
import type { Digest } from "./transcripts.ts";

/**
 * The index is derived: notes, findings and the catalog are rebuilt on every scan. Session digests are
 * the exception. They are kept after the harness deletes a transcript, so they are the durable part.
 */
const SCHEMA = `
CREATE TABLE IF NOT EXISTS digests (
  path TEXT PRIMARY KEY, project TEXT NOT NULL, session TEXT NOT NULL, agent TEXT,
  size INTEGER NOT NULL, mtime INTEGER NOT NULL, first_ts TEXT, last_ts TEXT,
  json TEXT NOT NULL, present INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS digests_session ON digests(session);
CREATE TABLE IF NOT EXISTS prompts (session TEXT, project_path TEXT, ts TEXT, text TEXT, correction INTEGER, durable INTEGER);
CREATE INDEX IF NOT EXISTS prompts_session ON prompts(session, ts);
CREATE INDEX IF NOT EXISTS prompts_project ON prompts(project_path, ts);
CREATE VIRTUAL TABLE IF NOT EXISTS prompts_fts USING fts5(session UNINDEXED, project_path UNINDEXED, ts UNINDEXED, text, tokenize='porter unicode61');
CREATE TABLE IF NOT EXISTS notes (
  project TEXT NOT NULL, file TEXT NOT NULL, kind TEXT, name TEXT, description TEXT, type TEXT,
  bytes INTEGER, touched TEXT, born TEXT, hash TEXT, depth INTEGER, score REAL, action TEXT,
  provenance TEXT, body TEXT, PRIMARY KEY (project, file)
);
CREATE VIRTUAL TABLE IF NOT EXISTS notes_fts USING fts5(project UNINDEXED, file UNINDEXED, name, description, body, tokenize='porter unicode61');
CREATE TABLE IF NOT EXISTS findings (project TEXT, file TEXT, check_id TEXT, severity TEXT, detail TEXT, related TEXT, data TEXT);
CREATE INDEX IF NOT EXISTS findings_note ON findings(project, file);
CREATE TABLE IF NOT EXISTS tools (id TEXT PRIMARY KEY, kind TEXT, intent TEXT, json TEXT NOT NULL);
CREATE VIRTUAL TABLE IF NOT EXISTS tools_fts USING fts5(id UNINDEXED, name, description, intent, tokenize='porter unicode61');
CREATE TABLE IF NOT EXISTS pr_states (repo TEXT, number INTEGER, state TEXT, merged_at TEXT, fetched TEXT, PRIMARY KEY (repo, number));
CREATE TABLE IF NOT EXISTS ticket_states (id TEXT PRIMARY KEY, state TEXT, closed INTEGER, fetched TEXT);
CREATE TABLE IF NOT EXISTS tool_help (tool TEXT, command TEXT, text TEXT, fetched TEXT, PRIMARY KEY (tool, command));
CREATE TABLE IF NOT EXISTS store_notes (store TEXT NOT NULL, id TEXT NOT NULL, name TEXT, description TEXT, body TEXT, touched TEXT, PRIMARY KEY (store, id));
CREATE VIRTUAL TABLE IF NOT EXISTS store_notes_fts USING fts5(store UNINDEXED, id UNINDEXED, name, description, body, tokenize='porter unicode61');
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT);
`;

export type Store = Database;

export function openStore(cfg: Config, opts: { readonly?: boolean } = {}): Store {
  const path = join(ensureDataDir(cfg), "index.sqlite");
  const db = new Database(path, opts.readonly ? { readonly: true } : { create: true });
  if (!opts.readonly) {
    db.run("PRAGMA journal_mode = WAL");
    db.run(SCHEMA);
  }
  return db;
}

export const setMeta = (db: Store, key: string, value: unknown): void => {
  db.run("INSERT INTO meta(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", [key, JSON.stringify(value)]);
};

export const getMeta = <T>(db: Store, key: string): T | undefined => {
  const row = db.query("SELECT value FROM meta WHERE key = ?").get(key) as { value: string } | null;
  return row ? (JSON.parse(row.value) as T) : undefined;
};

export type DigestRow = { path: string; project: string; session: string; agent: string | null; size: number; mtime: number; present: number; digest: Digest };

export function allDigests(db: Store): DigestRow[] {
  return (db.query("SELECT path, project, session, agent, size, mtime, present, json FROM digests").all() as any[]).map((r) => ({
    ...r,
    digest: JSON.parse(r.json) as Digest,
  }));
}

/** Quote a free-text query for FTS5: every word must match, the last one as a prefix. */
export function ftsQuery(q: string): string {
  const words = q.toLowerCase().match(/[a-z0-9_]{2,}/g) ?? [];
  if (!words.length) return '""';
  return words.map((w, i) => (i === words.length - 1 ? `"${w}"*` : `"${w}"`)).join(" ");
}

/** A looser form for ranking: any word may match. */
export function ftsAny(q: string): string {
  const words = [...new Set(q.toLowerCase().match(/[a-z0-9_]{3,}/g) ?? [])].slice(0, 40);
  if (!words.length) return '""';
  return words.map((w) => `"${w}"`).join(" OR ");
}
