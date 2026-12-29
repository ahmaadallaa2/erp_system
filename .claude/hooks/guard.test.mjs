/* node .claude/hooks/guard.test.mjs — builds small repositories in the temporary folder and tries the guard on them. */
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { check, WRITES } from "./guard.mjs";

const here = dirname(fileURLToPath(import.meta.url));

function repo(branch = "main", files = {}) {
  const root = mkdtempSync(join(tmpdir(), "guard-"));
  const git = (...args) => execFileSync("git", ["-C", root, "-c", "user.name=t", "-c", "user.email=t@t", ...args], { stdio: "ignore" });
  git("init", "-b", "main");
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  git("commit", "--allow-empty", "-m", "start");
  if (branch !== "main") git("checkout", "-b", branch);
  return root;
}

const run = (root, tool_name, tool_input, agent_type) => check({ tool_name, tool_input, agent_type, cwd: root }, root)?.decision ?? "none";
const bash = (root, command, role) => run(root, "Bash", { command }, role);
const write = (root, path, role) => run(root, "Write", { file_path: join(root, path) }, role);

test("product code of a feature waits for G4", () => {
  const code = "backend/apps/sales/x.py";
  const gate = (state) => ({ "docs/05-features/FEAT-007-x/decisions.md": `| Gate | Decision |\n| --- | --- |\n| G3 | Approved |\n| G4 | ${state} | 2026 |\n` });
  assert.equal(write(repo("feat/FEAT-007-x"), code), "deny");
  assert.equal(write(repo("feat/FEAT-007-x", gate("Pending")), code), "deny");
  assert.equal(write(repo("feat/FEAT-007-x", gate("Not approved")), code), "deny");
  assert.equal(write(repo("feat/FEAT-007-x", gate("Approved")), code), "none");
  assert.equal(write(repo("feat/FEAT-007-x", gate("Pending")), "docs/05-features/FEAT-007-x/requirements.md"), "none");
  assert.equal(write(repo("fix/total"), code), "none");
  assert.equal(write(repo("feat/company-currency"), code), "none");
});

test("each role writes only in its own part", () => {
  const root = repo("fix/x");
  assert.equal(write(root, "backend/apps/sales/x.py", "business-analyst"), "deny");
  assert.equal(write(root, "docs/05-features/FEAT-001-a/requirements.md", "business-analyst"), "none");
  assert.equal(write(root, "frontend/src/x.ts", "backend-developer"), "deny");
  assert.equal(write(root, "backend/apps/sales/x.py", "backend-developer"), "none");
  assert.equal(write(root, "backend/apps/sales/x.py", "qa-engineer"), "deny");
  assert.equal(write(root, "docs/05-features/FEAT-001-a/test-plan.md", "qa-engineer"), "none");
  assert.equal(write(root, "docs/x.md", "code-reviewer"), "deny");
  assert.equal(write(root, "docs/x.md", "security-engineer"), "deny");
  assert.equal(write(root, ".github/workflows/ci.yml", "devops-engineer"), "none");
  assert.equal(write(root, "backend/apps/sales/models.py", "ai-engineer"), "deny");
  assert.equal(write(root, "backend/apps/sales/x.py"), "none");
  assert.equal(write(root, "backend/apps/sales/x.py", "some-plugin:helper"), "none");
});

test("a path cannot leave its part with ..", () => {
  assert.equal(write(repo("fix/x"), "docs/../backend/apps/x.py", "business-analyst"), "deny");
});

test("a worktree follows the same rules", () => {
  const root = repo("main");
  const tree = join(mkdtempSync(join(tmpdir(), "guard-tree-")), "w");
  execFileSync("git", ["-C", root, "worktree", "add", "-b", "feat/FEAT-009-y", tree], { stdio: "ignore" });
  assert.equal(check({ tool_name: "Write", tool_input: { file_path: join(tree, "backend/apps/a.py") }, cwd: tree }, root)?.decision, "deny");
});

test("secrets stay closed, templates open", () => {
  const root = repo("fix/x");
  for (const name of ["backend/.env", ".env.local-backup"]) assert.equal(run(root, "Read", { file_path: join(root, name) }), "deny");
  assert.equal(run(root, "Read", { file_path: join(root, "backend/.env.example") }), "none");
  for (const command of ["cat backend/.env", "grep KEY .env", "head -5 ./backend/.env.local-backup | wc"]) assert.equal(bash(root, command), "deny");
  for (const command of ["cp .env.example .env", "cat .env.example", "grep -rn environment docs"]) assert.equal(bash(root, command), "none");
});

test("main and merging belong to the leader", () => {
  const main = repo("main");
  const work = repo("fix/x");
  for (const command of ["git commit -m x", "git add . && git commit -m x", "git push", "git push origin main", "git push -u origin main", "git push origin HEAD:main", "gh pr merge 12 --squash", "gh api -X PUT repos/a/b/pulls/1/merge"]) assert.equal(bash(main, command), "deny", command);
  for (const command of ["git checkout -b fix/y && git commit -m x", "git status", "git log main", "git push -u origin fix/y"]) assert.equal(bash(main, command), "none", command);
  for (const command of ["git commit -m 'main fix'", "git push -u origin fix/x", "git push", "gh pr create --fill --base main", "git push origin fix/main-menu"]) assert.equal(bash(work, command), "none", command);
  for (const command of ["git push --force", "git push origin fix/x:main", "git commit --no-verify -m x", "git push -f origin fix/x"]) assert.equal(bash(work, command), "deny", command);
  assert.equal(bash(work, "git push --force-with-lease origin fix/x"), "none");
  assert.equal(bash(work, "git push origin evaluation-v2"), "ask");
});

test("agents do not publish", () => {
  const root = repo("fix/x");
  assert.equal(bash(root, "git push -u origin fix/x", "backend-developer"), "deny");
  assert.equal(bash(root, "git commit -m x", "backend-developer"), "none");
  assert.equal(bash(root, "git commit -m x && git push", "backend-developer"), "deny");
  assert.equal(bash(root, "git commit -m x", "qa-engineer"), "deny");
  assert.equal(bash(root, "git checkout main", "qa-engineer"), "deny");
  assert.equal(bash(root, "gh pr create --fill", "frontend-developer"), "deny");
  assert.equal(bash(root, "git diff main...HEAD", "qa-engineer"), "none");
});

test("what throws away work or data asks first", () => {
  const root = repo("fix/x");
  for (const command of ["git reset --hard HEAD~1", "git clean -fd", "python manage.py flush", "psql -c 'DROP TABLE x'", "python manage.py generate_synthetic_data --profile ci --reset", "docker compose up -d --build", "docker compose -f a.yml down", "docker volume rm x", "ssh ahmed@wethaq-server ls"]) assert.equal(bash(root, command), "ask", command);
  for (const command of ["docker compose ps", "docker ps", "python manage.py test apps.sales", "npm run build"]) assert.equal(bash(root, command), "none", command);
});

test("the leader's record, the frozen evaluation and the document assistant ask first", () => {
  const root = repo("fix/x");
  for (const path of ["docs/05-features/FEAT-001-a/decisions.md", "backend/evaluation/benchmark/gold/a.json", "backend/evaluation/datasets/wethaq-syn-v1/x.csv", "backend/apps/ai_assistant/x.py"]) assert.equal(write(root, path), "ask", path);
  assert.equal(write(root, "docs/05-features/_template/decisions.md"), "none");
  assert.equal(bash(root, "echo '| G4 | Approved |' >> docs/05-features/FEAT-001-a/decisions.md"), "ask");
  assert.equal(bash(root, "cat docs/05-features/FEAT-001-a/decisions.md"), "none");
});

test("the exam does not show its answers to an agent", () => {
  const root = repo("fix/x");
  const read = (path, role) => run(root, "Read", { file_path: join(root, path) }, role);
  assert.equal(read(".claude/exam/answers.md", "code-reviewer"), "deny");
  assert.equal(read(".claude/exam/cases/01.diff", "code-reviewer"), "none");
  assert.equal(read(".claude/exam/answers.md"), "none");
  assert.equal(run(root, "Grep", { pattern: "x", path: join(root, ".claude/exam") }, "code-reviewer"), "deny");
});

test("every role with a limit has its file, and the other way round", async () => {
  const { readdirSync, readFileSync } = await import("node:fs");
  const files = readdirSync(join(here, "..", "agents")).filter((name) => name.endsWith(".md"));
  assert.deepEqual(files.map((name) => name.slice(0, -3)).sort(), Object.keys(WRITES).sort());
  for (const file of files) assert.match(readFileSync(join(here, "..", "agents", file), "utf8"), new RegExp(`^---\\nname: ${file.slice(0, -3)}\\n`));
});

test("as Claude Code calls it", () => {
  const root = repo("main");
  const call = (input) => spawnSync("node", [join(here, "guard.mjs")], { input, encoding: "utf8", env: { ...process.env, CLAUDE_PROJECT_DIR: root } });
  const denied = call(JSON.stringify({ tool_name: "Bash", tool_input: { command: "git commit -m x" }, cwd: root }));
  assert.equal(JSON.parse(denied.stdout).hookSpecificOutput.permissionDecision, "deny");
  assert.equal(call(JSON.stringify({ tool_name: "Bash", tool_input: { command: "ls" }, cwd: root })).stdout, "");
  assert.equal(JSON.parse(call("not json").stdout).hookSpecificOutput.permissionDecision, "ask");
});
