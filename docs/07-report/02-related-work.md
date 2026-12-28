# 2 Related work

*The sources in 2.1 to 2.4 are those of the approved proposal. Those marked † were added for this report and opened on 28 December 2026.*

## 2.1 Natural language interfaces to databases

Translating a question into SQL has a long history, and surveys describe how deep learning and then large language models changed it (Katsogiannis-Meimarakis & Koutrika, 2023; Shi et al., 2025; Liu et al., 2025). The field measures itself mostly by whether the generated query returns the right rows on a benchmark database.

For an ERP this measure is not enough. A query can return rows and still be wrong for the business: it counts drafts or cancelled invoices, it misses that a deleted document is only marked as deleted, or it reads the data of another company. These rules are not visible in a schema. In Wethaq they already exist, in the services that build the reports. This project therefore does not generate SQL. It asks the model to choose among operations that already apply the rules.

This narrows what can be asked. A Text-to-SQL system can try any question; our agent can only answer what one of its 13 tools covers, and has to say so otherwise. Chapter 9 returns to this price.

## 2.2 From natural language to charts

Research on natural language interfaces for visualization maps a question, or a question and a table, to a chart or to a specification of one (Shen et al., 2023; Luo et al., 2021; Narechania et al., 2021). Chat2VIS showed that general language models can write chart code from a prompt (Maddigan & Sušnjak, 2023). Zhang et al. (2024) treat querying and visualization together.

We take one idea from this work, a small specification between the answer and the drawing, and leave the choice of the chart to rules. The rules look at the shape of the facts: a single figure, a series over months, a ranking, the parts of a whole, or a detailed table. This makes the choice repeatable and testable. It is an application of known guidelines, not a new method.

## 2.3 Retrieval-augmented generation

Retrieval-augmented generation grounds a text in retrieved passages (Lewis et al., 2020). The document assistant that already existed in Wethaq works this way. Totals over invoices are a different problem: they have to be computed from all matching records, not from the passages that look most similar to the question. The two paths are therefore separate.

## 2.4 Agents that use tools

ReAct showed that a language model can alternate between reasoning and acting on an external source, and that the observations help against invented facts (Yao et al., 2023). Function calling in current model interfaces follows the same idea.

Wethaq uses a restricted form. There are at most three tool calls and three planning calls for a question. The plan is structured data, constrained by a JSON Schema while the model writes it; Ollama supports this through the `format` field of a request (Ollama, n.d.)†. The constraint makes the plan readable and says nothing about whether it is right, so the server checks every plan again.

## 2.5 Security of applications with language models

The OWASP list for applications with language models puts prompt injection first. It recommends, among other measures, least privilege, checking the output with ordinary code, and marking untrusted content, and it states that no fool-proof prevention is known (OWASP, 2025)†. The design in chapter 4 starts from the same assumption: a model may be talked into anything, so nothing dangerous may be reachable for it.

## 2.6 The model

`qwen3:8b` belongs to the Qwen3 family of open-weight models. Its report names 119 languages and dialects and a mode without extended reasoning, which we use because of its speed (Yang et al., 2025)†. The model runs on the team's own hardware, so no data leaves it. We make no claim that it is the best model for Arabic; section 9.2 says what was and was not compared.

## 2.7 Position of this work

| | General Text-to-SQL | BI tools with an assistant | Wethaq |
| --- | --- | --- | --- |
| Who writes the query | The model | The tool, over a prepared model of the data | Existing services, chosen by the model |
| Business rules (posted, deleted, branch) | In the prompt, if at all | In the prepared model | In the services |
| Access control | Outside the model's view | In the platform | From the signed-in user, for each tool |
| Questions covered | Open | What the data model covers | What 13 tools cover |

The contribution is an engineering design with its evaluation on one real code base: no new model, no new Text-to-SQL method and no replacement for a BI platform.
