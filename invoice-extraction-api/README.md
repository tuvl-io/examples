# Invoice Extraction API

Paste raw invoice text at `POST /api/invoices/extract` and get back a validated, persisted, structured invoice. A model extracts; deterministic code verifies.

Built with [tuvl](https://tuvl.io) 2.0 — try it without installing at
[try.tuvl.online](https://try.tuvl.online).

## What it demonstrates

- An `llm` agent (`extract`) returning typed, optional fields.
- A `code` agent (`verify_totals`, `agents/verify_totals.py`) with **per-signal outputs**: `valid`
  and `mismatch` produce an invoice, `incomplete` only a verification report.
- Two `tool: db` writers routing to different named ends (`default`, `rejected`), `duplicate` (409)
  on a unique-number conflict, and `failed` (422).
- A `secure: true` field (`vendor_tax_id`) that is stored but never returned or logged.

## Spec, tests and the CI gate

The intent lives in [`specs/invoice-extraction.md`](specs/invoice-extraction.md). Its task plan (`*.tasks.yaml`) is written by the coding agent from the checked spec (`tuvl lint spec`), and its `tuvl-example` blocks are the tests in `tests/` (`tuvl generate code`). All
of it runs offline:

```bash
tuvl lint spec && tuvl lint project --strict && tuvl generate code --check && tuvl verify lock && tuvl run tests --strict && tuvl verify spec --strict && tuvl list tasks --strict
```

## Run it

Prerequisites: [tuvl](https://tuvl.dev/getting-started/installation/) 2.3.0b7
(`uv tool install "tuvl[standard]==2.3.0b7"`), PostgreSQL 15+ with a `tuvl_invoices` database, and a model key
(`GEMINI_API_KEY` by default — any `provider/model` that tuvl supports works; edit `llms/*.yaml`).

```bash
cp .env.example .env          # Postgres settings and GEMINI_API_KEY
tuvl dev --auto-login         # Insight at http://localhost:8885/insight
```

```bash
curl -s -X POST localhost:8885/api/invoices/extract -H 'content-type: application/json' \
  -d '{"raw_text": "ACME CORP\nInvoice #INV-1001\nDate: 2026-06-01\nSubtotal: 100.00 USD\nTax: 8.50 USD\nTotal: 108.50 USD\nTax ID: US-99-1234567"}'
# totals that don't add up → status "rejected"; text with no invoice → 422
```

## The page

`ui/` is one small page: pick or paste an invoice, extract it, and see the fields with exact amounts, plus what the
account has extracted before. `config.yaml` names it (`spec.ui.dir`), so a bundle carries it and the engine serves
it at `/`:

```bash
tuvl ship --format bundle --sign-key <your Ed25519 key> --encrypt-to <the recipient's public key>
```

`python scripts/seed_demo.py` creates the demo account (`finance@demo.test` / `demo-pass-1`, no rights beyond
signing in) and two stored invoices. It reads `TUVL_URL`, `TUVL_ADMIN_EMAIL` and `TUVL_ADMIN_PASSWORD`; its
docstring says what the server has to expose while it runs.

Every extraction is a model call, and the engine accepts request bodies up to 1 MiB. Where people you do not know
can sign in, set `TUVL_MAX_BODY_BYTES=32768` when you deploy: a larger request is refused with 413.

Open **Workflows** in Insight to see the graph, **Runs** to follow a run's journal, and pin a run
as a test fixture.
