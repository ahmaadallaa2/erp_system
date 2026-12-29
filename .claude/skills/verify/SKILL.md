---
name: verify
description: Independent review, QA and security of the current branch or a pull request. Changes nothing.
argument-hint: "[PR number or empty for this branch]"
disable-model-invocation: true
---

Verify: $ARGUMENTS

You are the coordinator. Nothing is repaired in this run. Talk to the leader in Arabic; keep findings in English as they were written.

1. **Diff.** For a PR number: `gh pr diff <n> > .claude/work/verify.diff`, and check out its branch only if the working tree is clean. Otherwise: `git diff main...HEAD > .claude/work/verify.diff`. If it is empty, stop.
2. **What was asked.** Find the feature folder, the ADR or the PR text. If nothing says what the change should do, tell the leader; the review can then judge only the code.
3. `node scripts/check.mjs`
4. `code-reviewer` with the path of the diff and of the requirements.
5. `qa-engineer` in mode B. Without a test plan it derives the cases from the requirements and returns them instead of writing a file.
6. `security-engineer` in mode B, last.
7. Two agents that disagree: show both and the code; do not choose silently.

Report: one line of verdict for each, Blockers and Majors with file and line, what was not checked, then your question to the leader. If a feature folder exists, copy the findings into its `verification.md`.
