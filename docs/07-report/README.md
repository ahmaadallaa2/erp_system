# 07 — Final report (draft)

| | |
| --- | --- |
| Document | Graduation project report, draft 1 |
| Date | 2026-12-28 |
| Submission | 20 January 2027 |
| Status | **Draft for the team.** The results are PENDING: the benchmark has not been run with the real model |

| Chapter | File |
| --- | --- |
| Title page and abstract | [00-front-matter.md](00-front-matter.md) |
| 1 Introduction | [01-introduction.md](01-introduction.md) |
| 2 Related work | [02-related-work.md](02-related-work.md) |
| 3 Requirements | [03-requirements.md](03-requirements.md) |
| 4 Design | [04-design.md](04-design.md) |
| 5 Implementation | [05-implementation.md](05-implementation.md) |
| 6 Data | [06-data.md](06-data.md) |
| 7 Evaluation method | [07-evaluation-method.md](07-evaluation-method.md) |
| 8 Results | [08-results.md](08-results.md) |
| 9 Limitations and threats to validity | [09-limitations.md](09-limitations.md) |
| 10 Ethics, privacy and academic honesty | [10-ethics.md](10-ethics.md) |
| 11 Conclusion | [11-conclusion.md](11-conclusion.md) |
| References | [12-references.md](12-references.md) |
| Appendix A: where each statement is proven | [13-evidence.md](13-evidence.md) |

## The university's template

**The template of the faculty is not in the repository and not in the project files.** This draft uses a standard structure: introduction, related work, requirements, design, implementation, evaluation, limitations, conclusion. Decision D9 of the proposal says that the report follows the faculty's template once it is provided. Until then, page size, fonts, the cover, the declaration page, the citation style and the order of the chapters are open. Citations are in APA, as in the proposal.

## What the team still has to do

1. Get the template and the plagiarism procedure from the faculty (D9).
2. Run the benchmark ([runbook](../06-dev/evaluation-runbook.md)) and fill in chapter 8 with one command:

   ```bash
   python -m evaluation.harness.report_tables evaluation/results/run1 ../docs/07-report/08-results.md --latency evaluation/results/latency1
   ```

   Then delete the note "PENDING" at the top of that chapter.

3. Write the paragraphs marked **TO WRITE AFTER THE RUN**: the abstract, 8.9, and 11.2.
4. Check every chapter as its author. The text was drafted by an AI assistant from the code and the documents (chapter 10.4). The people who defend it have to be able to explain each sentence.
5. Fill in who did what (1.6).

## Rules of this draft

- A statement about the system is checked against the code; Appendix A says where. When code and text differ, the code is right and the text has to change.
- No result is written by hand into chapter 8.
- The existing ERP is prior work and is never called a contribution (1.5).
