#!/usr/bin/env bun
/**
 * Put the kit to work on this machine. Safe to run twice. It makes three things and registers nothing:
 *   1. a link to the skill in the harness's skill folder,
 *   2. a `librarian` command in ~/.local/bin,
 *   3. an empty machine config, if there is none.
 * The MCP server is the user's choice, so its registration command is printed, not run.
 *
 *   bun bin/install.ts [--dry-run] [--uninstall]
 */
import { chmodSync, existsSync, lstatSync, mkdirSync, readlinkSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { configPath, loadConfig } from "../src/config.ts";
import { HOME, tildify } from "../src/util.ts";

const kit = resolve(import.meta.dir, "..");
const dryRun = process.argv.includes("--dry-run");
const uninstall = process.argv.includes("--uninstall");
const cfg = loadConfig();

const say = (mark: string, text: string) => console.log(`${mark.padEnd(7)} ${text}`);
const act = (text: string, fn: () => void) => {
  if (dryRun) return say("would", text);
  fn();
  say("done", text);
};

/** Point `link` at `target`. A link that is already ours is left alone; anything else in the way is not touched. */
function link(target: string, at: string): void {
  let current: string | undefined;
  try {
    current = lstatSync(at).isSymbolicLink() ? resolve(dirname(at), readlinkSync(at)) : "(not a link)";
  } catch {
    current = undefined;
  }
  if (uninstall) {
    if (current === target) act(`remove link ${tildify(at)}`, () => unlinkSync(at));
    else say("skip", `${tildify(at)} is not this kit's link`);
    return;
  }
  if (current === target) return say("ok", `${tildify(at)} already points here`);
  if (current !== undefined) return say("STOP", `${tildify(at)} exists and is not this kit's link (${current}). Move it away and run again.`);
  act(`link ${tildify(at)} -> ${tildify(target)}`, () => {
    mkdirSync(dirname(at), { recursive: true });
    symlinkSync(target, at);
  });
}

link(join(kit, "skills", "librarian"), join(cfg.claudeHome, "skills", "librarian"));

const cli = join(kit, "src", "cli.ts");
if (!uninstall && !dryRun) chmodSync(cli, 0o755);
link(cli, join(HOME, ".local", "bin", "librarian"));

const config = configPath();
if (uninstall) say("kept", `${tildify(config)} and ${tildify(cfg.dataDir)} hold your settings and data; delete them yourself if you mean to`);
else if (existsSync(config)) say("ok", `machine config at ${tildify(config)}`);
else
  act(`write an empty machine config at ${tildify(config)}`, () => {
    mkdirSync(dirname(config), { recursive: true });
    writeFileSync(config, JSON.stringify({ projects: {}, scriptDirs: [], intents: [] }, null, 2) + "\n");
  });

if (!uninstall) {
  if (!(process.env.PATH ?? "").split(":").includes(join(HOME, ".local", "bin"))) say("note", "~/.local/bin is not on your PATH; add it, or call the kit with `bun run src/cli.ts`");
  console.log(`
Next:
  librarian doctor            check the setup
  librarian scan --gh         build the index (--gh looks up pull-request states; leave it out to stay offline)
  librarian audit             write the first report

Optional, for harnesses that cannot run shell commands. This registers the read-only MCP server for your user;
it is printed here and not run, because it changes your harness configuration:
  claude mcp add --scope user librarian -- bun run ${cli} mcp
`);
}
