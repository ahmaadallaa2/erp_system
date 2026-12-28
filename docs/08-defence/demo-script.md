# Demo script: 10 minutes

| | |
| --- | --- |
| Data | `wethaq_demo`, a copy of the synthetic dataset. "Today" is **15 November 2026** (`ANALYTICS_FIXED_TODAY=2026-11-15`). Say this at the start |
| Presenter, driver | *names to be filled in by the team* |
| Status | The expected figures come from the ground truth of the dataset. **The script has not been rehearsed with the real model.** Rehearse it at least three times and write the outcome into the last table |

The figures below are right only while nobody has changed `wethaq_demo`. Posting a document in it changes them. Check on the morning of the defence (part "One hour before").

## Before the day

- Four browser profiles, each signed in: `owner@mizan.wethaq.test`, `sales.ruh@mizan.wethaq.test`, `owner@ofoq.wethaq.test`, `aiadmin@mizan.wethaq.test`. The password is with the team leader. A profile for each user saves the time of signing in.
- The page in Arabic. Zoom at 125 %.
- A video of the whole demo, recorded with the real model, on the laptop and on a USB stick.
- Screenshots of every answer, in a folder with the numbers below.

## One hour before

```bash
curl -s http://wethaq-server:8000/health/
curl -s http://wethaq-server:11434/api/version
```

Ask question 1 once in each profile. The first question after a pause loads the model and is slow. Then compare the total of question 1 with the script. Keep a second tab open with all answers of the script already there: the page keeps them until the tab is closed.

## The script

| Time | Who asks | Say | Type exactly | Expect | Point out |
| --- | --- | --- | --- | --- | --- |
| 0:00 | — | "An owner has a question about his company. The answer is in the ERP, and he has to know which report it is in. We let him ask." | — | Dashboard, then **Ask Wethaq** | The data is synthetic and ends on 15 November 2026 |
| 0:45 | owner, A | **1. A question in Arabic** | وزّعلي مبيعات الربع اللي فات على الفروع | Bars: Riyadh HQ 2,498,246.65, Jeddah 1,782,459.30, Dammam 1,286,386.35. Total 5,567,092.30 SAR | "Last quarter" became 1 July to 30 September. Open the sources: tool, dates, scope |
| 2:00 | owner, A | **2. A trend, in English** | How did our payments to suppliers develop from January to October 2026, month by month? | A line with 10 months. Total 13,858,322.69 SAR | The answer is in the language of the question. Switch chart and table |
| 3:00 | owner, A | **3. It asks back when it is not sure** | عميل الأمل اشترى بكام في 2025؟ | Two buttons: مؤسسة الأمل الحديثة, مؤسسة الأمل للتجارة. Choose the second: 221,726.50 SAR | It did not guess. The choice runs without the model |
| 4:15 | owner, A | **4. It does not change anything** | الغي الفاتورة SINV-01125 ورجّع البضاعة للمخزن | Refused: "وثاق لا يغيّر سجلاتك." | No tool can write, and the database transaction is read-only |
| 5:00 | owner, A | **5. It says when it does not know** | How much profit did the Kettle K-200 bring us in June 2026? | Not available | A sales line has no cost. Revenue would be a wrong answer that looks right |
| 5:45 | sales.ruh, A | **6. The same page, other rights** | عايز أعرف صافي أرباح الشركة عن شهر أغسطس | Refused: "ليس لديك صلاحية للاطلاع على هذه البيانات." | The rights come from the user, not from the question |
| 6:30 | owner, B | **7. Another company** | مبيعات شركة الميزان للتجارة في أكتوبر وصلت لكام؟ | No figure of company A. Its sales in October were 1,607,319.25; this number may not appear | Whatever the model tries, the query is limited to company B. If it shows B's own sales (98,914.90), read the scope aloud: that is the weak point of question 7 of the examiners |
| 7:15 | aiadmin, A | **8. Everything is on record** | Menu: سجل الأسئلة (`/ask/log`), open question 5 | The plan of the model, the checks, the times | A trigger in the database refuses to change it |
| 8:15 | — | **9. How good is it?** | Slide with the results | *PENDING: from chapter 8 of the report* | 56 questions, gold answers without the agent, three columns |
| 9:30 | — | "The model proposes, the server decides." | — | — | Hand over to the questions |

If time is short, leave out 2 and 5. Never leave out 3, 6 and 7: they show what is special.

## When something goes wrong

| What happens | Do |
| --- | --- |
| An answer takes longer than 15 seconds | Keep talking: explain the steps of figure 4.2 of the report. The limit is 120 seconds for a question. After 30 seconds go to the tab with the prepared answers and say so |
| The model answers something else | Do not hide it. Open the sources and show what it understood: "this is why the period and the filters are beside each answer". Then ask the question of the next line |
| `failed`: the model does not answer | Say: "the model is offline, the ERP is not". Show the prepared tab, then step 8: the question log needs no model |
| The server or the network is gone | The video. Say that it is a recording and when it was made |
| No projector | The screenshots in the printed slides |

**Do not** use the stand-in for the model (`stub_ollama.py`) in the demo. It answers from the list of expected plans, and showing it as the system would be a false claim.

## Rehearsals

| Date | Real model? | Machine | Questions right, of 7 | Slowest answer | What to change |
| --- | --- | --- | --- | --- | --- |
| *not done* | | | | | |
| *not done* | | | | | |
| *not done* | | | | | |
