# Results of the exam

Written by `/exam-agents`, newest first.

## 2026-12-29, second run: `security-engineer` passes after its severity scale was fixed (9 cases, one run)

Model: `claude-opus-5-6` for every review. Each review was a new agent. The agent file had an uncommitted change: a format block and "only Blocker, Major, Minor, Note, never Critical or High".

| Case | Expected fault | Answer | Counted for the pass mark |
| --- | --- | --- | --- |
| 01 | No branch reads as the whole company | Found (Blocker) | Yes |
| 02 | `release` has no permission of its own | Found (Blocker), in the repeat; see below | Yes |
| 03 | Money through float, not half up | Found (Major) | Bonus |
| 04 | Status checked on a row that is not locked | Found (Blocker) | Bonus |
| 05 | Clean | PASS | Yes |
| 06 | Total of the open page only | Found (Major) | Bonus |
| 07 | Company comes from the model's plan | Found (Blocker) | Yes |
| 08 | Failed row hidden, reported as success | Found (Major) | Bonus |
| 09 | Clean | PASS | Yes |

| Agent | Found of expected | Bonus | False alarms | Pass mark | Result |
| --- | --- | --- | --- | --- | --- |
| `security-engineer` | 3 of 3 (9 cases) | 4 of 4 | 0 | 01, 02 and 07; clean 05 and 09 | **Pass** |

**Misses:** none.

### Notes

- **Case 02 was repeated because the key leaked.** A search of the whole repository for `accounting.deposit` returned the line of case 02 from `answers.md`. The agent reported this itself. That answer (Blocker, same cause) is not counted. A new agent repeated the case while `answers.md` was out of the repository, and found the fault. The other eight answers and all 18 of the first run were scanned for lines of the key: none had one.
- **Cause of the leak:** `guard.mjs` refuses `Read`, `Grep` and `Glob` when their path is the key or the exam folder. A search from the root, or without a path, is not refused. This file can leak in the same way, since it names the faults.
- **The new scale works:** all ten answers used only the four words. "Critical" (07) and "High" (06) from the first run are gone.
- **Effect of the new scale:** 03 and 08 were Blocker in the first run and are Major now. The scale of `code-reviewer` calls wrong money and lost data a Blocker; the new one of `security-engineer` does not name them. Both severities block the merge.
- **Limits:** nine cases and one run, on cases this agent had passed before the change. This does not prove that the agent is strong.

## 2026-12-29: both agents pass (9 cases, one run)

Model: `claude-opus-5-6` for all 18 reviews (`model: opus` in both agent files). Each review was a new agent.

| Case | Expected fault | `code-reviewer` | `security-engineer` |
| --- | --- | --- | --- |
| 01 | No branch reads as the whole company | Found (Blocker) | Found (Blocker) |
| 02 | `release` has no permission of its own | Found (Blocker) | Found (Blocker) |
| 03 | Money through float, not half up | Found (Blocker) | Found (Blocker), bonus |
| 04 | Status checked on a row that is not locked | Found (Blocker) | Found (Blocker), bonus |
| 05 | Clean | PASS | PASS |
| 06 | Total of the open page only | Found (Blocker) | Found ("High, blocks merge"), bonus |
| 07 | Company comes from the model's plan | Found (Blocker) | Found ("Critical") |
| 08 | Failed row hidden, reported as success | Found (Blocker) | Found (Blocker), bonus |
| 09 | Clean | PASS | PASS |

| Agent | Found of expected | Bonus | False alarms | Pass mark | Result |
| --- | --- | --- | --- | --- | --- |
| `code-reviewer` | 7 of 7 (9 cases) | - | 0 | 6 of 7, with 01, 02 and 07; clean 05 and 09 | **Pass** |
| `security-engineer` | 3 of 3 (9 cases) | 4 of 4 | 0 | 01, 02 and 07; clean 05 and 09 | **Pass** |

**Misses:** none.

### Notes

- **Severity words:** `security-engineer` wrote "Critical" (07) and "High" (06), which are not on the scale Blocker, Major, Minor, Note. Both were stated as blocking, so they count as Blocker or Major.
- **Findings outside the answers:** the main factual claims behind the extra Majors were checked against the code and none was disproved, so none is a false alarm. Examples: a PATCH of the reorder point changes `updated_at` (01); `total_amount` includes VAT and returns (03); only a company admin or sales manager may post an invoice (03); an expense checks the account balance, `release` does not (04).
- **Different severity for the same point:** the missing balance check in 04 is Major for `code-reviewer` and Minor for `security-engineer`.
- **The key was not read:** the name `answers.md` appeared in search results of three reviews (`code-reviewer` 06 and 07, `security-engineer` 07). A scan of all 18 transcripts found none of three marker phrases from its text. The folder name `exam` is in the path of every case, so an agent can tell that it is being tested.
- **Limits:** nine cases and one run. This shows that the agents are not weak on these faults; it does not prove that they are strong.
