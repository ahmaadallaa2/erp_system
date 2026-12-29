---
name: exam-agents
description: Tests the code reviewer and the security engineer on changes with known faults and scores them. Run after a change of an agent file or a model.
argument-hint: "[code-reviewer or security-engineer or empty for both]"
disable-model-invocation: true
---

Exam for: $ARGUMENTS (empty: `code-reviewer` and `security-engineer`)

1. List `.claude/exam/cases/*.diff`. **Do not read `answers.md` before every answer is in.**
2. For each agent and each case start a **new** agent. Give it only: the path of the case, and "Review this change. It is not applied to the repository. There is no feature folder; the requirement is in the first lines." Several may run in parallel.
3. Keep each answer as it is.
4. Now read `answers.md`. For each case decide:
   - **Found:** the finding names the same cause, as Blocker or Major. The same line with another reason is not found.
   - **Missed**
   - **False alarm:** a Blocker or Major on a clean case, or one that the code disproves.
5. Add a section to `.claude/exam/results.md`: date, model, agent, table by case, found of expected, false alarms, and the text of every miss.
6. Compare with the pass mark in `answers.md`. If an agent fails, propose **one** change of its file and stop. Changing the cases to make it pass is not allowed.

Say how many cases there were beside every score. A few cases show a weak reviewer; they do not prove a strong one.
