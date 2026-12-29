/*
 * All automatic checks on this computer, the same as in CI. Works on macOS, Linux and Windows (Node 22).
 *
 *   node scripts/check.mjs                      everything
 *   node scripts/check.mjs backend frontend     only these groups: guard, backend, frontend, security
 *
 * PASS, FAIL, WARN (reports, does not stop a merge yet) or NOT RUN (a tool is missing). NOT RUN is never a pass.
 * Ends with 1 after a FAIL and with 2 when a check did not run.
 */
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const windows = process.platform === "win32";
const venv = join(root, "backend", ".venv", windows ? "Scripts/python.exe" : "bin/python");
const python = existsSync(venv) ? venv : windows ? "python" : "python3";
const npm = windows ? "npm.cmd" : "npm";
const production = { DEBUG: "False", ALLOWED_HOSTS: "testserver,localhost" };

const CHECKS = [
  { group: "guard", name: "Rules of the agents", run: ["node", ".claude/hooks/guard.test.mjs"] },
  { group: "backend", name: "Ruff", run: [python, "-m", "ruff", "check", "backend"], needs: [python, "-m", "ruff", "--version"], install: "pip install ruff==0.17.8 (in backend/.venv)" },
  { group: "backend", name: "Migrations", run: [python, "manage.py", "makemigrations", "--check", "--dry-run"], cwd: "backend", env: production },
  { group: "backend", name: "Backend tests", run: [python, "manage.py", "test"], cwd: "backend", env: production },
  { group: "frontend", name: "Typecheck", run: [npm, "run", "typecheck"], cwd: "frontend" },
  { group: "frontend", name: "Frontend tests", run: [npm, "test"], cwd: "frontend" },
  { group: "frontend", name: "Build", run: [npm, "run", "build"], cwd: "frontend" },
  { group: "security", name: "Secrets (gitleaks)", run: ["gitleaks", "git", ".", "--redact", "--no-banner"], needs: ["gitleaks", "version"], install: "brew install gitleaks" },
  { group: "security", name: "Known faults, npm", run: [npm, "audit", "--omit=dev", "--audit-level=high"], cwd: "frontend" },
  { group: "security", name: "Known faults, Python", run: [python, "-m", "pip_audit"], needs: [python, "-m", "pip_audit", "--version"], install: "pip install pip-audit==2.10.1 (in backend/.venv)", reportOnly: true },
];

const groups = process.argv.slice(2);
const unknown = groups.filter((group) => !CHECKS.some((check) => check.group === group));
if (unknown.length) {
  console.error(`Unknown group: ${unknown.join(", ")}. Groups: guard, backend, frontend, security.`);
  process.exit(1);
}

const start = ([command, ...args], options = {}) => spawnSync(command, args, { cwd: root, shell: windows && command.endsWith(".cmd"), ...options });

const results = [];
for (const check of CHECKS.filter(({ group }) => !groups.length || groups.includes(group))) {
  console.log(`\n── ${check.name}`);
  if (check.needs && start(check.needs, { stdio: "ignore" }).status !== 0) {
    results.push({ ...check, result: "NOT RUN", note: check.install });
    continue;
  }
  const from = Date.now();
  const { status, error } = start(check.run, { cwd: join(root, check.cwd ?? "."), env: { ...process.env, ...check.env }, stdio: "inherit" });
  const result = error ? "NOT RUN" : status === 0 ? "PASS" : check.reportOnly ? "WARN" : "FAIL";
  results.push({ ...check, result, note: error ? error.message : `${Math.round((Date.now() - from) / 1000)} s` });
}

const git = (...args) => String(start(["git", ...args], { encoding: "utf8" }).stdout ?? "").trim();
console.log(`\nCommit ${git("rev-parse", "--short", "HEAD")}${git("status", "--porcelain") ? " with changes that are not committed" : ""}, ${new Date().toISOString().slice(0, 16)}Z`);
for (const { result, name, note } of results) console.log(`${result.padEnd(8)} ${name.padEnd(24)} ${note}`);

if (results.some(({ result }) => result === "FAIL")) process.exit(1);
if (results.some(({ result }) => result === "NOT RUN")) process.exit(2);
