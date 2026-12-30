<div align="center">

# وثاق | Wethaq

**An ERP for trading companies, with an assistant that answers questions from your own figures.**

Arabic and English · Multi-company and multi-branch · Runs on your own server

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/dashboard-dark.webp">
  <img src="docs/images/dashboard-light.webp" alt="The Wethaq dashboard: a year of sales in columns, with purchases, profit and cash below" width="860">
</picture>

</div>

## About

Wethaq is an AI Engineering graduation project at New Mansoura University. Its core is **Ask Wethaq**, a conversational analytics agent on top of a working ERP: you ask a business question in Arabic or English, and get an answer with a chart.

The language model never writes SQL and is never the source of a figure:

```mermaid
flowchart LR
    Q[Question] --> M[Local model<br/>picks a tool]
    M --> V[Server checks<br/>the plan]
    V --> T[Read-only tool<br/>reads the ERP]
    T --> A[Answer and chart]
    U[Signed-in user<br/>company, branch, role] --> V
    U --> T
```

- The model (`qwen3:8b`, run locally by Ollama) only proposes a tool and its parameters. The server validates them.
- Every figure comes from a tool, and the text of the answer is checked against those figures.
- What a user may see comes from their session, never from the question.

The evaluation of the agent is not finished, so no accuracy is stated here.

## What it does

| Area | Features |
| --- | --- |
| Ask Wethaq | Questions in Arabic and English, 13 read-only tools, automatic charts, a log of every answer |
| Purchase decisions | What to buy within a budget, with ranges, and the real outcome afterwards |
| Sales and purchases | Invoices, quotations, purchase orders, returns, credit limits, VAT and discounts, ZATCA e-invoices |
| Inventory | Warehouses, transfers with approval, stock counts, import from Excel |
| Accounting | Journal entries, payments, expenses, financial reports, ageing, closing a period |
| People and owners | Payroll and advances, owners' shares and dividing the profit, with approval |
| Everywhere | Roles and permissions, activity log, notifications, files, Excel export and printing, light and dark |

ZATCA was tested against a stand-in only, not against the servers of ZATCA.

## Run it

You need Docker. This starts the database, the API and Ollama:

```bash
cp .env.example .env          # set DB_PASSWORD and SECRET_KEY
docker compose up -d --build
curl http://localhost:9000/health/
```

Then the web app, with Node 22:

```bash
cd frontend
npm ci
npm run dev                   # http://localhost:5173
```

There is no default user. How to make one, or to fill the system with synthetic data: [run the frontend with the backend](frontend/docs/run-with-backend.md). To develop without Docker, or on the shared server: [development environment](docs/06-dev/dev-environment.md).

## Technology

| Part | Built with |
| --- | --- |
| Backend | Python 3.12, Django 6, Django REST Framework, PostgreSQL 16 |
| Frontend | React 19, TypeScript, Vite, three.js, GSAP |
| AI | Ollama with `qwen3:8b`, JSON Schema and Pydantic for its plans |
| Quality | Django tests, Vitest, GitHub Actions |

## Where things are

```text
backend/apps/analytics_agent/      Ask Wethaq (graduation work)
backend/apps/purchase_decisions/   purchase decisions (graduation work)
backend/evaluation/                synthetic data, its ground truth, and the trial of the model
backend/apps/                      the ERP: sales, purchases, inventory, accounting, payroll, and more
frontend/                          the web app
brand/                             the brand: guidelines, logo, colours, templates, print
docs/                              all documents
```

| To read | Document |
| --- | --- |
| What was promised | [Graduation proposal](docs/00-proposal/graduation-proposal.md) |
| What it must do | [Requirements](docs/02-requirements/srs.md) and [tool catalog](docs/02-requirements/tool-catalog.md) |
| How it is built | [Architecture](docs/04-design/architecture.md) and [decisions](docs/adr/README.md) |
| The API | [API reference](docs/03-as-is/api-reference.md), or `/api/docs/` on a running server |
| How Wethaq looks and speaks | [Brand](brand/README.md), with guidelines in Arabic and English |
| The data behind the evaluation | [Dataset card](backend/evaluation/datasets/wethaq-syn-v1/DATASET_CARD.md) |

## Team

Ahmed Alaa Mahmoud Abdeldayem (leader), Ahmed Tamer Eldeeb, Abdelrahman Gamal Abdelmenam Ismail and Amr Gabr Mohamed Ahmed. Supervised by Dr. Hesham Elkady.
