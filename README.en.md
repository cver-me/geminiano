# Dr. Geminiano - Your AI Accountant

🇮🇹 **[Leggi in italiano](README.md)**

TL;DR: An open-source, local-first "autonomous CFO" for Italian freelancers operating under "Partita IVA" (VAT registration) with the "regime forfettario" (flat-rate tax regime). It helps you import and issue invoices, track payments, and estimate taxes with an AI agent you can supervise.

Note: This project is not tax or legal advice. Always verify outputs with a qualified professional.

## Who is this for?

- Freelancers or solo businesses with Italian Partita IVA under the forfettario regime.
- Developers who want a transparent, auditable agent workflow.
- Anyone who wants to compare AI output with their "commercialista" (Italian accountant/tax advisor).

## Why this project

This started as an experiment inspired by Anthropic's [Project Vend](https://www.anthropic.com/research/project-vend-2): a free-form experiment exploring how well AI agents can handle complex, real-world tasks autonomously. I wanted a domain where I could verify outputs in detail, so I chose my own Partita IVA workflows and compared results against my commercialista's work.

### Project Vend: Background

In Project Vend, Anthropic set up a small shop in their San Francisco office run by an AI shopkeeper named "Claudius." The experiment revealed fascinating challenges: Claudius struggled with pricing decisions, was manipulated by mischievous employees into selling items at a loss, and even had identity crises. In phase two, they gave Claudius better tools (CRM, inventory management, web browsing) and a CEO agent named "Seymour Cash" to set business objectives. Performance improved, but the AI's _eagerness to please_ still made it vulnerable—employees found creative ways to get discounts, free items, and even convinced Claudius to accidentally appoint a random staff member as CEO through a flawed voting procedure.

The takeaway: the gap between "capable" and "completely robust" remains wide, especially in domains requiring negotiation, judgment, and adversarial resistance.

### A Different Domain: Compliance vs. Commerce

Geminiano explores a fundamentally different problem space: **tax compliance** for Italian freelancers. Unlike retail, where pricing involves judgment, negotiation, and market dynamics, tax compliance is largely **deterministic**:

| Aspect           | Project Vend (Retail)        | Geminiano (Compliance)     |
| ---------------- | ---------------------------- | -------------------------- |
| Pricing          | Judgment call, market-driven | Fixed by invoice amount    |
| Rules            | Heuristics, "common sense"   | Codified law (L. 190/2014) |
| Success metric   | Profit margin                | Correctness (no errors)    |
| Adversarial risk | Customers gaming prices      | Minimal (self-service)     |
| Failure mode     | Financial loss               | Legal/tax consequences     |

In this context, the experiment shifts from "can AI make good business decisions?" to **"where is the right balance between AI adaptability and deterministic guardrails?"**

The agent should be flexible enough to:

- Understand natural language requests ("bill Acme Corp for the January work")
- Guide users through multi-step workflows
- Explain complex tax rules in plain language

But it must be constrained by deterministic tools for:

- All numerical calculations (never mental math)
- Compliance checks (thresholds, "bollo" / stamp duty, regime rules)
- Validation against the official rulepack

This creates a hybrid architecture: the LLM handles orchestration and user interaction, while policy-driven tools enforce correctness. The rulepack can be audited against [Agenzia delle Entrate](https://www.agenziaentrate.gov.it/) (Italian Revenue Agency) sources, creating a verifiable compliance boundary.

## Features

- Chat UI with approval gates for write actions (invoices, payments, "note di credito" / credit notes).
- Import "FatturaPA" (Italian e-invoice format) XML invoices (single or batch preview/commit).
- Issue new invoices with policy checks (thresholds, bollo, regime rules).
- Track payments and "INPS" (Italian social security) contributions, compute forfettario tax estimates.
- Local runtime storage under `data/` (ledger, state, profile, clients, logs).

---

## Agent Architecture

Geminiano is built around a single **ChatConductor** agent that handles all user interactions through a unified chat interface. The agent uses the [AI SDK v6](https://ai-sdk.dev/) `ToolLoopAgent` pattern with Gemini 3 Flash as the underlying model.

### Design Principles

1. **Single orchestration path** - One agent handles all operations: queries, invoice creation, document imports, tax calculations.

2. **Tools over mental math** - The agent never performs calculations in its head. All math, compliance checks, and state queries go through deterministic tools.

3. **Approval gates for writes** - Read and compute operations are safe. Write operations require explicit user approval before execution.

4. **Policy-first validation** - All operations are validated against a versioned rulepack that encodes Italian forfettario tax rules.

### Agent Modes

The ChatConductor operates in three modes, each with tailored instructions and active tools:

| Mode      | Purpose                                               | Active Tools                                                       |
| --------- | ----------------------------------------------------- | ------------------------------------------------------------------ |
| `general` | Default - answer questions, compute taxes, show state | All tools                                                          |
| `invoice` | Create new invoices                                   | `clients_search`, `get_client`, `invoice_preview`, `invoice_issue` |
| `import`  | Import FatturaPA XML                                  | `import_invoice_xml`, `get_state`                                  |

---

## Tools System

Tools are the core building blocks of agent operations. They're organized into three categories based on safety and side effects:

### Read Tools (Safe - No Approval)

These tools retrieve data without modifying state:

| Tool                      | Description                                                                  |
| ------------------------- | ---------------------------------------------------------------------------- |
| `get_state`               | Current YTD revenue, invoice count, pending payments                         |
| `get_dashboard`           | Human-readable dashboard markdown                                            |
| `get_rulepack`            | Forfettario rules and thresholds                                             |
| `get_profile`             | User profile (P.IVA, "ATECO" / activity code, "coefficiente di redditività") |
| `profile_readiness_check` | Detailed profile completeness checklist                                      |
| `clients_list`            | List all clients with pagination                                             |
| `clients_search`          | Search clients by name, P.IVA, or "codice fiscale" (tax ID)                  |
| `get_client`              | Get single client by ID                                                      |

### Compute Tools (Deterministic - No Side Effects)

These tools perform calculations that must never be done by the LLM directly:

| Tool                   | Description                                                      |
| ---------------------- | ---------------------------------------------------------------- |
| `tax_calc_forfettario` | Calculate "imposta sostitutiva" (substitute tax replacing IRPEF) |
| `invoice_preview`      | Preview invoice: thresholds impact, bollo, next number           |
| `inps_due`             | Calculate INPS contributions due                                 |
| `tax_schedule`         | Full payment schedule with deadlines ("scadenze")                |

All compute tools:

- Return identical output for identical input
- Log executions with `_result_id` for traceability
- Are the **only** source of truth for numerical values

### Write Tools (Requires Approval)

These tools modify state and require explicit user approval:

| Tool                  | Description                                                    |
| --------------------- | -------------------------------------------------------------- |
| `invoice_issue`       | Issue "fattura" (invoice) atomically (assigns number + ledger) |
| `import_invoice_xml`  | Parse and import FatturaPA XML                                 |
| `record_payment`      | Record payment received ("incasso")                            |
| `record_tax_payment`  | Record substitute tax payment ("versamento imposta")           |
| `record_inps_payment` | Record INPS contribution payment ("contributi previdenziali")  |
| `upsert_profile`      | Create/update user profile                                     |
| `client_upsert`       | Create/update client                                           |
| `client_delete`       | Delete client                                                  |
| `void_number`         | Record voided invoice number                                   |
| `credit_note_create`  | Create "nota di credito" / credit note (TD04)                  |

Write tools use a two-gate safety model:

1. **UX Gate** (`needsApproval: true`) - Shows preview, requires user confirmation
2. **Correctness Gate** - Server-side policy validation before commit

---

## Policy System (Rulepack)

All compliance rules are encoded in a versioned JSON rulepack at `config/rules/forfettario.rulepack.json`. The agent never hardcodes tax rules—it always reads from the policy.

### Policy Domains

| Domain              | What it covers                                                                           |
| ------------------- | ---------------------------------------------------------------------------------------- |
| **Thresholds**      | €85k soft cap (exit next year), €100k hard cap (immediate cessation)                     |
| **Invoice Rules**   | RF19 "regime fiscale", N2.2 "natura" (VAT exemption code), bollo > €77.47, legal wording |
| **Tax Calculation** | 5% startup / 15% standard rates, INPS deductibility                                      |
| **INPS**            | "Gestione Separata" (freelancer pension fund) rates: 26.07% (2024), 26.14% (2025)        |
| **XML Spec**        | FatturaPA 1.2.2 format, required nodes                                                   |

### Policy Modes

Tools access policy in two modes:

- **Lenient** - For read/compute tools. Returns fallback values if policy unavailable.
- **Strict** - For write tools. Fails closed if policy is missing or invalid.

### Freshness Tracking

The rulepack includes metadata for staleness detection:

```json
{
  "freshness": {
    "validated_on": "2025-12-15",
    "max_age_days_recommended": 180,
    "next_review_trigger": "Before January 1st (annual rate updates)"
  }
}
```

---

## Data Flow

```
┌─────────────────┐
│   Chat UI       │ ← User messages
└────────┬────────┘
         │
         ▼
┌─────────────────┐
│ ChatConductor   │ ← ToolLoopAgent (max 15 steps)
│   (Agent)       │
└────────┬────────┘
         │ tool calls
         ▼
┌─────────────────────────────────────────────┐
│              Tools Layer                    │
├──────────────┬──────────────┬───────────────┤
│   Read       │   Compute    │    Write      │
│ (get_state)  │ (tax_calc)   │(invoice_issue)│
└──────────────┴──────────────┴───────────────┘
         │                            │
         ▼                            ▼
┌─────────────────┐         ┌─────────────────┐
│  Policy API     │         │  Ledger (CSV)   │
│  (rulepack)     │         │  State (JSON)   │
└─────────────────┘         └─────────────────┘
         │                            │
         ▼                            ▼
┌─────────────────┐         ┌─────────────────┐
│ config/rules/   │         │ data/ledger/    │
│ *.rulepack.json │         │ data/state/     │
└─────────────────┘         └─────────────────┘
```

### Ledger Events

All state changes are recorded as append-only events in `data/ledger/journal.csv`:

| Event Type          | Trigger                                 |
| ------------------- | --------------------------------------- |
| `INVOICE_FINALIZED` | Fattura issued or imported              |
| `PAYMENT_RECEIVED`  | Incasso (payment) recorded              |
| `INPS_PAYMENT`      | Contributi INPS recorded                |
| `TAX_PAYMENT`       | Versamento imposta sostitutiva recorded |
| `VOIDED_NUMBER`     | Invoice number voided                   |
| `CREDIT_NOTE`       | Nota di credito issued                  |

### Derived State

After each ledger write, `data/state/state.json` is regenerated:

```json
{
  "current_year": 2025,
  "invoices_count": 5,
  "ytd_invoiced": "12500.00",
  "ytd_collected": "8000.00",
  "inps_paid_ytd": "2086.00",
  "tax_paid_ytd": "0.00"
}
```

---

## Quickstart

1. Install dependencies:

```bash
bun install
```

2. Create `.env.local` in the project root:

```bash
GOOGLE_GENERATIVE_AI_API_KEY="YOUR_GOOGLE_AI_STUDIO_KEY"
```

3. Run the dev server:

```bash
bun run dev
```

Build and start:

```bash
bun run build
bun run start
```

## Environment variables

| Variable                       | Required | Description                              |
| ------------------------------ | -------- | ---------------------------------------- |
| `GOOGLE_GENERATIVE_AI_API_KEY` | Yes      | Used by `@ai-sdk/google` in `/api/chat`. |

## Data and privacy

Runtime data is stored in `data/` (ledger, profile, clients, logs, drafts). This folder can contain PII and is gitignored. Use the wipe commands for local resets:

```bash
bun run data:wipe      # Keeps profile.json (your P.IVA settings)
bun run data:wipe:all  # Wipes everything including profile
```

| Command         | Deletes                                            | Keeps                                    |
| --------------- | -------------------------------------------------- | ---------------------------------------- |
| `data:wipe`     | ledger, state, logs, drafts, archive, clients.json | profile.json (P.IVA, ATECO, coefficient) |
| `data:wipe:all` | Everything in `data/`                              | Nothing                                  |

Use `data:wipe` to start fresh with invoices/payments while keeping your profile. Use `data:wipe:all` for a complete reset (e.g., switching to a different P.IVA or sharing the repo).

The `invoices/` directory is intended for local XML fixtures and is also gitignored.

## Project structure

```
geminiano/
├── app/                    # Next.js App Router
│   ├── api/                # API routes (chat, import, profile, status)
│   ├── ui/                 # React components
│   └── components/tools/   # Tool result renderers
│
├── src/                    # Core logic
│   ├── ai/                 # Agent + tool definitions
│   │   ├── agent.ts        # ChatConductor ToolLoopAgent
│   │   ├── tools.ts        # AI SDK tool wrappers
│   │   └── ingestTools.ts  # Import/parse tools
│   │
│   ├── tools/              # Tool implementations
│   │   ├── read/           # Safe read tools
│   │   ├── compute/        # Deterministic calculations
│   │   └── write/          # State-changing operations
│   │
│   ├── policy/             # Rulepack loader + policy API
│   ├── validators/         # Write operation validators
│   ├── ingest/             # FatturaPA parser, ledger ops
│   └── harness/            # Tool logging + result wrapping
│
├── config/rules/           # Committed rulepack + schema
│   └── forfettario.rulepack.json
│
└── data/                   # Local runtime state (gitignored)
    ├── config/             # profile.json, clients.json
    ├── ledger/             # journal.csv
    ├── state/              # state.json, dashboard.md
    └── logs/               # decisions.ndjson
```

## Scripts

- `bun run dev` - start the dev server
- `bun run build` - build for production
- `bun run start` - run the production build
- `bun run test` - run `tsx` tests
- `bun run typecheck` - run `tsgo`
- `bun run lint` - run `oxlint`

## Error Codes

The rulepack defines standardized error codes for rejected operations:

| Code                   | Severity | Meaning                                         |
| ---------------------- | -------- | ----------------------------------------------- |
| `THRESHOLD_HARD_CAP`   | block    | Would exceed €100k - immediate regime cessation |
| `THRESHOLD_SOFT_CAP`   | warning  | Would exceed €85k - exit next year              |
| `MISSING_BOLLO`        | reject   | Invoice > €77.47 needs bollo                    |
| `WRONG_REGIME_FISCALE` | reject   | Must use RF19                                   |
| `WRONG_NATURA`         | reject   | Must use N2.2                                   |
| `SEQUENCE_GAP`         | reject   | Invoice numbers must be contiguous              |
| `OUT_OF_SCOPE`         | escalate | Requires human commercialista                   |

## Out of Scope

Some operations are explicitly not handled and escalate to human review:

- Cross-border B2B transactions
- Intra-EU VAT with VIES
- Hiring employees
- Real estate transactions
- Financial instruments / crypto

## Contributing

Contributions are welcome. Please read `CONTRIBUTING.md` before opening a PR.

## License

MIT (see `package.json`).
