---
name: fix
description: Short path for a fault inside approved behaviour. Reproduce it, write a failing test, fix, then independent review, QA and security.
argument-hint: "[what is wrong]"
disable-model-invocation: true
---

Fault: $ARGUMENTS

You are the coordinator (rules 1, 5 to 9 of the `feature` skill apply; read `.claude/skills/feature/SKILL.md`). Talk to the leader in Arabic.

1. **Is it a fault?** Find the requirement or document that says what should happen. If none does, or the behaviour was approved, it is a feature: stop and say so.
2. **Reproduce** it. Give the exact steps and the real output. If you cannot, say what you tried and stop.
3. **Cause.** Explain why it happens, with file and line, and where else the same cause exists. Do not fix a symptom.
4. **Stop.** Show the leader the cause, the size of the fix and the risk. Continue after his yes.
5. Branch `fix/short-name`. The right developer writes a test that **fails because of the fault**, then the fix.
6. `node scripts/check.mjs`, then write the diff to `.claude/work/fix.diff`.
7. `code-reviewer`, then `qa-engineer` (the fault, its neighbours, the regression), then `security-engineer` when it touches data, access, money or files.
8. If wrong data was already written, say how to find and correct it. That is a separate decision of the leader.
9. Report: cause, change, evidence, what was not checked. Propose one rule, test or check that would have caught it. The leader merges.
