import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

export function command(cwd: string, program: string, args: string[]) {
  const result = spawnSync(program, args, { cwd, shell: false, encoding: "utf8", windowsHide: true,
    timeout: 30_000, killSignal: "SIGKILL", maxBuffer: 4_194_304 });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(result.stderr || result.stdout || `${program} failed`);
  return result.stdout;
}

export function git(dir: string, ...args: string[]) {
  return command(dir, "git", ["-c", "user.name=SlowBleed", "-c", "user.email=crew@slowbleed.invalid",
    "-c", "core.autocrlf=false", "-c", "commit.gpgsign=false", ...args]);
}

export function materializeTargetGitRepo(destDir: string) {
  const root = resolve(destDir);
  mkdirSync(root, { recursive: true });
  if (readdirSync(root).length) throw new Error("Target destination must be empty");
  cpSync(fileURLToPath(new URL("../../examples/ledger-api/", import.meta.url)), root, { recursive: true });
  git(root, "init", "-b", "main");
  git(root, "add", ".");
  git(root, "commit", "-m", "LedgerFlow Invoice & Webhook API");
  return root;
}

export function runUnitTests(dir: string) {
  return command(dir, process.execPath, ["--test", "server.test.mjs"]);
}
