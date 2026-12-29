# The AI engineering team: how we build software

| | |
| --- | --- |
| Document | Roles, stages, gates and standards for building with AI agents under a human engineer |
| Version | 0.2 |
| Date | 2026-12-29 |
| Owner | Ahmed Alaa (Team Leader) |
| Status | **Built on 2026-12-29, not tried yet.** Version 1.0 comes after the exam of the agents and the first feature through the full cycle |
| Applies to | Work that starts after it is merged. It does not describe how earlier work was done |

---

## 1. Principles

1. **No code without an approved idea.** Requirements come first, then design, then code.
2. **The engineer decides, the agents work.** An agent proposes, writes, tests and reports. It never approves a stage, merges, or changes the scope.
3. **Specialists, not one agent that does everything.** Each role has its own instructions, inputs, outputs and tools.
4. **Whoever made it does not judge it.** Review, QA and security start in a fresh context. They get the requirements, the design and the diff, not the story of the developer.
5. **Evidence, not claims.** "It works" needs the command that was run and its output. What was not checked is written down.
6. **Everything can be traced.** Requirement → design → pull request → test → result.

---

## 2. The team

| # | Role | Delivers | Must not |
| --- | --- | --- | --- |
| | **Discovery** | | |
| 1 | Business Analyst | Client interview, problem, users, business rules, requirements with acceptance criteria | Propose a technical solution |
| | **Design** | | |
| 2 | Solution Architect | C4 diagrams, module boundaries, API contract, quality requirements, ADRs | Write product code |
| 3 | Database Designer | ERD, tables, constraints, indexes, migration and rollback plan | Rely on the application alone for a rule the database can hold |
| 4 | UX Designer | User flows, screen map, wireframes, every state of a screen (empty, loading, error, no permission) | Choose colours and visual style |
| 5 | UI Designer | Final screens, components, design tokens, Arabic RTL and English, accessibility | Change the approved flow |
| | **Build** | | |
| 6 | Backend Developer | API, services, migrations, automated tests | Change the contract or the schema without going back to design |
| 7 | Frontend Developer | Web pages from the approved design, automated tests | Invent an endpoint or a permission rule |
| 8 | Mobile Developer (Flutter) | Mobile app. Called only when a project has one | Same as frontend |
| 9 | AI Engineer | Prompts, tools, models, evaluation sets. Called only when a feature uses AI | Quote an accuracy that was not measured on separate data |
| | **Verification** | | |
| 10 | Code Reviewer | Findings by severity: correctness, design, readability, performance, tests | Edit the code |
| 11 | QA Engineer | Test cases, results per acceptance criterion, regression, exploratory testing | Pass a criterion that was not run |
| 12 | Security Engineer | Threat model at design time, final security review | Edit the code |
| | **Release** | | |
| 13 | DevOps and Release Engineer | CI, build, deployment, rollback plan, monitoring | Deploy without the leader's approval |
| 14 | Technical Writer | Documents that match the merged code, change log | Describe something that is not in the code |

The files of the roles are in `.claude/agents/`. The main session is the **coordinator**. It calls the roles in order, passes the documents between them and stops at each gate. It is not a role that approves.

---

## 3. The cycle

| Stage | Who | Output | Gate |
| --- | --- | --- | --- |
| **1. Discovery** | Business Analyst with the client and the leader | `requirements.md` | **G1** Is this the right problem? |
| **2. Architecture** | Solution Architect. Then the Security Engineer writes the threat model | `architecture.md`, ADRs | **G2** Is this the right structure? |
| **3. Detailed design** | Database Designer and UX Designer in parallel, then the UI Designer | `database.md`, `ux.md`, final screens | **G3** Is the design complete and consistent? |
| **4. Planning** | Coordinator with the leader. QA writes the test cases from the acceptance criteria | `plan.md`, `test-plan.md` | **G4** Is it ready to build? |
| **5. Build** | Backend, frontend, mobile and AI, as needed | Small pull requests with tests, CI green | Automatic: CI |
| **6. Code review** | Code Reviewer | Findings | No open Blocker or Major |
| **7. QA** | QA Engineer | Result per acceptance criterion | Every criterion passed, with evidence |
| **8. Security** | Security Engineer | Final security review | No open Blocker or Major |
| **9. Acceptance** | The client or a real user tries it on staging | What they said, on which version | **G5** Merge and release |
| **10. Release** | DevOps prepares, Technical Writer updates the documents, the leader merges and deploys | Merged code, release notes | Health check after the release |

**Order of verification.** Review, then QA, then security last, so that security sees the code that will really ship. If a security fix changes the code, review and QA are repeated for the changed part.

**Why QA and security also appear early.** A test case written before the code tests the requirement. Written after it, it tends to repeat what the code does. In the same way, a missing company boundary costs minutes in a design and days in a finished feature. So both roles appear twice, and their final checks stay at the end.

**Going back.** A finding returns to the stage that caused it: a wrong requirement goes to stage 1, not to the developer. After two failed attempts at the same finding, the agents stop and the leader decides.

---

## 4. The work of the human engineer

This is what separates engineering from accepting generated code.

| Gate | The leader does this himself |
| --- | --- |
| **G1** | Talks to the client. Confirms the problem, the priorities and what is out of scope |
| **G2** | **Writes his own choice and reason first (3 to 5 lines), before reading the architect's recommendation.** Then compares, decides, and signs the ADR |
| **G3** | Walks through the ERD with real documents and through the flow with a real user |
| **G4** | Sets the order, the limits and the parts he writes by hand |
| **G5** | Reads the diff, runs the feature, and explains the change without help. **What he cannot explain is not merged** |

- Each gate leaves a record in `decisions.md`: date, decision, reason, what was rejected. The leader writes the reason in his own words.
- The use of AI is declared as it is (report, chapter 10; defence, question 5). The answer to "did AI build this?" is the record of the decisions, not a denial.

---

## 5. Standards per stage

**Requirements**
- Every requirement has an ID, a priority, a source (who asked for it) and an acceptance criterion in the form *Given / When / Then*.
- Business rules, exceptions, permissions and out-of-scope items are written.
- Facts from the client, assumptions and open questions are kept apart.

**Architecture**
- At least two options with their costs. One ADR per significant decision.
- Quality requirements have numbers, for example response time with a stated amount of data.
- Every failure of an outside service has a defined behaviour.

**Database**
- Rules live in constraints where possible: keys, unique, check, not null.
- Money is decimal, never float. Every business table carries its company.
- An index has a query that needs it. A migration states its lock risk and how to undo it.

**UX and UI**
- Flows before screens. All states are designed, not only the full one.
- Arabic RTL and English, phone and desktop, keyboard, WCAG 2.1 AA contrast.
- Components and tokens are reused. A new one needs a reason.

**Code**
- One pull request has one purpose. The aim is under 400 changed lines, without generated files.
- Business logic is in services, not in views or components.
- A bug fix starts with a test that fails.

**Verification**

| Severity | Meaning | Effect |
| --- | --- | --- |
| Blocker | Wrong money, data loss, data of another company, security hole | Stops the merge |
| Major | A requirement is not met, or a likely failure | Stops the merge |
| Minor | Small fault with a workaround | Fixed, or recorded as an issue |
| Note | Suggestion | The developer chooses |

A finding needs a file and line, and an input that makes it fail.

**Automatic checks**
- `node scripts/check.mjs` runs on the computer what CI runs: rules of the agents, Ruff, migrations, backend tests, typecheck, frontend tests, build, secrets, known faults in packages.
- A check that did not run is `NOT RUN`, never a pass.
- `ruff.toml` holds only rules the code already follows. A new rule comes with its correction.

---

## 6. Ready and done

**Ready to build (G4)**
- [ ] Requirements approved, no open question that changes the design
- [ ] Architecture, database and screens approved
- [ ] API contract written
- [ ] Test cases written
- [ ] Work divided into small pull requests

**Done (G5)**
- [ ] Every acceptance criterion passed, with evidence
- [ ] CI green, or the same checks run by hand with the output attached
- [ ] No open Blocker or Major from review, QA or security
- [ ] Migration and rollback tried
- [ ] Documents updated in the same change
- [ ] What was **not** checked is listed
- [ ] The leader has explained the change and merged it

---

## 7. Which path a change takes

The path follows the risk, not the number of lines.

| Path | For | Stages |
| --- | --- | --- |
| **Full** (default) | New feature, money, permissions, database, outside service, AI behaviour | 1 to 10 |
| **Fix** | A fault inside approved behaviour | Failing test, build, review, QA, security if it touches data or access, G5 |
| **Light** | Text, documents, style without a change of behaviour | Build, review, G5 |

When in doubt: full.

---

## 8. Where the work is kept

One folder per feature in [`docs/05-features/`](../05-features/README.md), which also holds the list of features and engineering tasks.

```text
docs/05-features/FEAT-001-short-name/
├── requirements.md     stage 1
├── architecture.md     stage 2, with the threat model; links to ADRs
├── database.md         stage 3
├── ux.md, ui.md        stage 3, with mockups/
├── plan.md             stage 4
├── test-plan.md        stage 4, results added in stage 7
├── verification.md     checks, stages 6 to 9
└── decisions.md        G1 to G5, by the leader
```

A stage that does not apply has no file, and `plan.md` says why. When the feature is merged, lasting facts move to the main documents and the feature folder links to them.

IDs: `FEAT-001` → `FEAT-001-R03` (requirement) → `FEAT-001-T07` (test case). A pull request names the requirements it covers.

---

## 9. How it runs in Claude Code

| Command | Use |
| --- | --- |
| `/feature <description or FEAT-nnn>` | The full cycle. Continues after the last approved gate |
| `/fix <what is wrong>` | A fault inside approved behaviour |
| `/verify <PR number>` | Review, QA and security of a change that exists. Changes nothing |
| `/exam-agents` | Tests the reviewer and the security engineer |
| `claude --agent business-analyst` | A long interview with a client, in its own session |

- An agent cannot ask a person. It returns its questions; the coordinator asks and sends the answers back.
- Each role is a file in the repository and is reviewed like code. A change of a role or a model is followed by the exam.
- The reviewer and the security engineer have tools for reading only. The coordinator writes the diff to `.claude/work/` for them. This folder is not committed.
- Design, review, security and AI work use a stronger model than building does. A second review by a tool with another model is advised for money and permissions, because one model tends to miss the same fault twice.
- One task has one writer at a time, whether that is Claude Code, Cursor or a person. The guard below works in Claude Code only.

### What is enforced, not only written

`.claude/hooks/guard.mjs` looks at each tool call, also inside the agents. Its tests: `node .claude/hooks/guard.test.mjs`.

| Refused | |
| --- | --- |
| Product code on a branch `feat/FEAT-nnn-…` | until G4 is `Approved` in `decisions.md` |
| A role that writes outside its part | the analyst in code, the backend developer in the frontend, QA in anything but the test plan |
| Merge, commit on `main`, push to `main`, force push, `--no-verify` | the leader merges |
| Push and pull request by an agent | the coordinator does it |
| Opening or printing a `.env` file | |

| Asks the leader first | |
| --- | --- |
| A change of `decisions.md` | the words must be his |
| Frozen dataset, gold answers, results of the evaluation, `ai_assistant` | |
| Deleting data or work, Docker services, the server, publishing a tag | |

It works after the folder is trusted in Claude Code (the question at the first start).

**Limits.** It is a guard rail, not a wall. A shell command can be written in a way it does not recognise, and it does nothing on a computer without Node. A branch without `FEAT-nnn` is not held at G4. Protection of `main` on GitHub (ENG-04) and the leader's own reading stay necessary.

### The exam of the agents

`.claude/exam/` holds nine small changes: seven with a known fault, two without one. The two show whether an agent raises false alarms. The pass mark is written before the first run. A fault that passes a real review becomes a new case.

---

## 10. Measuring the process

Recorded per feature, looked at once a month:

| Measure | Question it answers |
| --- | --- |
| Faults found after the merge | Does verification work? |
| Stage in which each fault was found | Do we find them early enough? |
| Requirements changed after G4 | Is discovery good enough? |
| Returns from verification to build | Is the design clear enough? |
| Days from G1 to G5 | Where do we wait? |

After each feature: one short retrospective. A fault that happens twice becomes a rule in `CLAUDE.md`, a test or a CI check. No process makes software faultless; this one makes faults cheaper, earlier and traceable.

---

## 11. State of the environment

| Part | State |
| --- | --- |
| Roles, commands, templates | Built. Claude Code 2.1.358 finds all 14 roles. **No agent was run yet** |
| Guard | Built, tested with its own tests. Not tried inside a session of Claude Code |
| Checks on the computer and in CI | Built. CI does not start (ENG-03) |
| Exam | Built. **No run yet** |
| Staging, backup, monitoring, browser tests | Not built. They need a decision or a new package, so they go through this process: ENG-05 to ENG-08 |

**First steps, in this order:** the exam; `/verify` on a real pull request; `/fix` for ENG-01; then the first feature.

**During an evaluation run** no backend is built on the server until its results are saved ([runbook](evaluation-runbook.md)).

---

## 12. Open decisions

| # | Decision | Proposal |
| --- | --- | --- |
| 1 | Do the other three members hold gates or only the leader? | The leader holds G2 and G5. A second person checks G3, because one person misses his own mistakes |
| 2 | Who is the client in stage 1 for Wethaq? | A real owner, accountant and sales rep of a trading company, not the team |
| 3 | Is this only for Wethaq, or for every project? | It is written for Wethaq. After the first feature the general part can move to a plugin for every project |
| 4 | Which feature goes first through the full cycle? | The WhatsApp balance message, after the defence |
