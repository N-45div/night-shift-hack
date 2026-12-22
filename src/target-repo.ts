import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

export function command(cwd: string, program: string, args: string[], env = process.env) {
  const result = spawnSync(program, args, { cwd, env, shell: false, encoding: "utf8", windowsHide: true,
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
  // Inheriting NODE_TEST_CONTEXT makes a nested node --test silently skip the suite.
  const { PATH, SystemRoot, TEMP, TMP, HOME } = process.env;
  const output = command(dir, process.execPath, ["--test", "--test-reporter=tap", "server.test.mjs"],
    { PATH, SystemRoot, TEMP, TMP, HOME });
  const total = /^# tests (\d+)\s*$/m.exec(output)?.[1];
  if (!Number(total) || total !== /^# pass (\d+)\s*$/m.exec(output)?.[1]) {
    throw new Error("LedgerFlow unit test run was empty or incomplete");
  }
  return output;
}
