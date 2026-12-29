/*
 * The rules of the AI engineering team that must not depend on a prompt.
 * Runs before each tool call of Claude Code, in the main session and in every agent.
 * Rules and reasons: docs/06-dev/ai-engineering-team.md, section 9. Tests: node .claude/hooks/guard.test.mjs
 *
 * This is a guard rail, not a wall: a shell command can be written in ways it does not recognise.
 * Branch protection on GitHub and the leader's review stay necessary.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";

/** Where each role may write. A role that is not listed (a plugin's, the main session) has no limit here. */
export const WRITES = {
  "business-analyst": [/^docs\//],
  "solution-architect": [/^docs\//],
  "database-designer": [/^docs\//],
  "ux-designer": [/^docs\//],
  "ui-designer": [/^docs\//],
  "backend-developer": [/^backend\//, /^docs\/03-as-is\//],
  "frontend-developer": [/^frontend\//],
  "mobile-developer": [/^mobile\//],
  "ai-engineer": [/^backend\/apps\/(analytics_agent|purchase_decisions)\//, /^backend\/evaluation\//],
  "code-reviewer": [],
  "qa-engineer": [/^docs\/05-features\/[^/]+\/test-plan\.md$/],
  "security-engineer": [],
  "devops-engineer": [/^\.github\//, /^scripts\//, /^docker-compose[^/]*$/, /^backend\/Dockerfile$/, /^ruff\.toml$/, /^\.gitleaksignore$/, /^docs\/06-dev\//],
  "technical-writer": [/^docs\//, /^[^/]+\.md$/, /^(backend|frontend)\/.*\.md$/],
};

const PRODUCT_CODE = /^(backend\/(apps|config)|frontend\/(src|shared)|mobile)\//;
const FROZEN = /^backend\/evaluation\/(datasets\/wethaq-syn-v1|benchmark\/gold|results)\/|^backend\/evaluation\/benchmark\/benchmark\.json$/;
const SECRET_FILE = /^\.env(\.(?!example$).+)?$/;
const EXAM_KEY = /(^|\/)\.claude\/exam(\/(answers|results)\.md)?\/?$/;

const deny = (reason) => ({ decision: "deny", reason });
const ask = (reason) => ({ decision: "ask", reason });

function git(cwd, ...args) {
  try {
    return execFileSync("git", ["-C", cwd, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return "";
  }
}

/** The nearest folder that exists, with links resolved, so a new file can be placed too. */
function realOf(path) {
  let folder = path;
  const rest = [];
  while (!existsSync(folder) && dirname(folder) !== folder) {
    rest.unshift(basename(folder));
    folder = dirname(folder);
  }
  return join(realpathSync(folder), ...rest);
}

/** Path from the root of its repository with "/", or null outside `project` and its worktrees. */
function locate(path, cwd, project) {
  const full = realOf(isAbsolute(path) ? path : resolve(cwd, path));
  let folder = dirname(full);
  while (!existsSync(folder)) folder = dirname(folder);
  const root = git(folder, "rev-parse", "--show-toplevel") || project;
  const common = (at) => git(at, "rev-parse", "--path-format=absolute", "--git-common-dir");
  if (root !== project && common(root) !== common(project)) return null;
  const rel = relative(realOf(root), full).split(sep).join("/");
  return rel.startsWith("..") ? null : { rel, root };
}

/** On a branch feat/FEAT-nnn-…, product code waits for gate G4 in decisions.md. */
export function gateProblem(root, branch) {
  const id = /^feat\/(FEAT-\d{3})(-|$)/.exec(branch)?.[1];
  if (!id) return null;
  const features = join(root, "docs", "05-features");
  const folder = existsSync(features) && readdirSync(features).find((name) => name === id || name.startsWith(`${id}-`));
  const file = folder && join(features, folder, "decisions.md");
  if (!file || !existsSync(file)) return `${id} has no decisions.md in docs/05-features/. No code without an approved idea.`;
  const approved = /^\|\s*\**G4\**\s*\|\s*\**Approved\**\s*\|/im.test(readFileSync(file, "utf8"));
  return approved ? null : `${id}: gate G4 (ready to build) is not approved in ${folder}/decisions.md.`;
}

function checkFile(input, project) {
  const { tool_name: tool, tool_input: args = {}, agent_type: role, cwd = project } = input;
  const path = args.file_path ?? args.notebook_path ?? args.path;
  if (!path) return null;
  const secret = SECRET_FILE.test(basename(path));
  if (secret) return deny("Files with secrets are not opened or changed by an agent. Use the .env.example file.");

  const place = locate(path, cwd, project);
  if (!place) return null;
  const { rel, root } = place;

  if (["Read", "Grep", "Glob"].includes(tool)) {
    return role && EXAM_KEY.test(rel) ? deny("The answers of the exam are for the coordinator only.") : null;
  }

  if (role in WRITES && !WRITES[role].some((allowed) => allowed.test(rel))) {
    return deny(`The role ${role} does not write to ${rel}. Return the finding or the question instead.`);
  }
  if (PRODUCT_CODE.test(rel)) {
    const problem = gateProblem(root, git(root, "branch", "--show-current"));
    if (problem) return deny(problem);
  }
  if (/^docs\/05-features\/(?!_template\/)[^/]+\/decisions\.md$/.test(rel)) return ask("This is the leader's record of decisions. Check that the words are yours.");
  if (FROZEN.test(rel)) return ask("This file belongs to the frozen evaluation (dataset, gold answers or results).");
  if (rel.startsWith("backend/apps/ai_assistant/")) return ask("CLAUDE.md: backend/apps/ai_assistant/ is not modified.");
  return null;
}

function checkCommand(input, project) {
  const command = String(input.tool_input?.command ?? "");
  const role = input.agent_type;
  const cwd = input.cwd ?? project;
  const has = (pattern) => pattern.test(command);
  const gitDo = (verb) => new RegExp(`\\bgit\\s+(-C\\s+\\S+\\s+|-c\\s+\\S+\\s+)*${verb}\\b`);

  if (has(/\b(cat|less|more|head|tail|grep|rg|sed|awk|bat|strings|xxd|base64|cut|sort)\b[^|;&\n]*(^|[\s'"/=<])\.env(\.(?!example\b)[\w-]+)?(?=$|[\s'"|;&)])/m)) {
    return deny("Files with secrets are not printed. Use the .env.example file.");
  }
  if (has(/\bgh\s+pr\s+merge\b/) || has(/\bgh\s+api\b[^|;&\n]*\/merge\b/)) return deny("Gate G5: only the leader merges.");
  if (has(/--no-verify\b/) && has(gitDo("(commit|push)"))) return deny("Checks are not skipped.");

  if (role in WRITES && (has(gitDo("(push|commit|merge|rebase|tag|reset|checkout|switch|stash|clean)")) || has(/\bgh\s+(pr|release|api)\b/))) {
    if (!(role.endsWith("-developer") || role === "ai-engineer") || !has(gitDo("commit")) || has(gitDo("(push|merge|rebase|tag|reset|checkout|switch|stash|clean)"))) {
      return deny(`The role ${role} does not change branches or publish. The coordinator does it after the gate.`);
    }
  }

  const branch = git(cwd, "branch", "--show-current");
  const leavesMain = has(gitDo("(checkout\\s+-[bB]|switch\\s+(-c|-C|--create))"));
  if (has(gitDo("commit")) && branch === "main" && !leavesMain) return deny("Never commit to main. Create a branch first.");
  if (has(gitDo("push"))) {
    if (has(/\s(--force(?!-with-lease)|-f)(\s|$)/)) return deny("No force push.");
    const push = /\bgit\b[^|;&\n]*\bpush\b([^|;&\n]*)/.exec(command)?.[1] ?? "";
    if (/(^|[\s:/])main(\s|$)/.test(push) || (branch === "main" && !leavesMain && !/\S+\s+\S+/.test(push.replace(/\s-\S+/g, "").trim()))) {
      return deny("Never push to main. Open a pull request.");
    }
    if (has(/\s--tags\b/) || /\sv?\d+\.\d|evaluation-v|dataset-v/.test(push)) return ask("Publishing a tag is the leader's decision.");
  }

  if (has(/docs\/05-features\/[^\s'"]*decisions\.md/) && has(/(>|\btee\b|\bsed\s+-i|\bmv\b|\bcp\b|\bpython3?\b|\bnode\b|\bperl\b)/)) {
    return ask("This changes the leader's record of decisions.");
  }
  if (role && has(/\.claude\/exam\/(answers|results)\.md/)) return deny("The answers of the exam are for the coordinator only.");
  if (has(gitDo("(reset\\s+--hard|clean\\s+-\\w*f\\w*|branch\\s+-D|stash\\s+(drop|clear))"))) return ask("This throws work away.");
  if (has(/\bmanage\.py\s+(flush|reset_db)\b/) || has(/\b(dropdb|DROP\s+(DATABASE|TABLE|SCHEMA)|TRUNCATE)\b/i) || has(/generate_synthetic_data[^|;&\n]*--reset/)) {
    return ask("This deletes data. Which database is it?");
  }
  if (has(/\bdocker\s+(compose\b[^|;&\n]*\b(up|down|build|restart|rm)|volume\s+(rm|prune)|system\s+prune)\b/) || has(/\bssh\s+\S*wethaq-server\b/)) {
    return ask("This changes running services. During an evaluation run nothing is built on the server.");
  }
  return null;
}

export function check(input, project) {
  const root = realOf(project);
  return input.tool_name === "Bash" ? checkCommand(input, root) : checkFile(input, root);
}

function main() {
  let result;
  try {
    const input = JSON.parse(readFileSync(0, "utf8"));
    result = check(input, process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd());
  } catch (error) {
    result = ask(`The guard failed (${error.message}). Look at the action before you allow it.`);
  }
  if (!result) return;
  process.stdout.write(JSON.stringify({
    hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: result.decision, permissionDecisionReason: result.reason },
  }));
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) main();
