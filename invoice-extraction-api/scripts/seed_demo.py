"""Seed a running invoice-extraction project with a demo account and two stored invoices.

Standard library only. Safe to run again: nothing is duplicated.

    TUVL_URL=https://host TUVL_ADMIN_EMAIL=... TUVL_ADMIN_PASSWORD=... python scripts/seed_demo.py

The server must expose `iam` while this runs (TUVL_API_EXPOSE=auth,iam,roles). The two invoices go through the
normal extraction, so each one costs one model call the first time. All data is made up. The demo password is
public on purpose: the account holds no role, so it can sign in, extract and read its own results, and no more.
"""

from __future__ import annotations

import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request

EMAIL = "finance@demo.test"
PASSWORD = "demo-pass-1"  # public: demo data only
INVOICES = {
    "LOS-7781": "Vendor: Lumen Office Supplies\nInvoice #LOS-7781\nDate: 2026-02-09\nSubtotal: 18400.00 INR\n"
                "Tax: 3312.00 INR\nTotal: 21712.00 INR\nTax ID: IN-000000000A1",
    "QAS-0118": "Vendor: Quarry Analytics Services\nInvoice #QAS-0118\nDate: 2026-02-23\nSubtotal: 2000.00 USD\n"
                "Tax: 160.00 USD\nTotal: 2610.00 USD\nTax ID: US-00-0000118",
}


def call(base: str, method: str, path: str, token: str = "", body=None, form=None):
    headers, data = {}, None
    if token:
        headers["Authorization"] = f"Bearer {token}"
    if body is not None:
        data, headers["Content-Type"] = json.dumps(body).encode(), "application/json"
    if form is not None:
        data, headers["Content-Type"] = urllib.parse.urlencode(form).encode(), "application/x-www-form-urlencoded"
    req = urllib.request.Request(base + path, data=data, method=method, headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=120) as resp:
            raw = resp.read()
            return resp.status, (json.loads(raw) if raw else None)
    except urllib.error.HTTPError as err:
        raw = err.read()
        try:
            return err.code, json.loads(raw)
        except ValueError:
            return err.code, raw.decode(errors="replace")
    except urllib.error.URLError as err:
        sys.exit(f"cannot reach {base}: {err.reason}")


def sign_in(base: str, email: str, password: str) -> str:
    status, body = call(base, "POST", "/auth/token", form={"username": email, "password": password})
    if status != 200:
        sys.exit(f"sign-in of {email} failed: {status} {body}")
    return body["access_token"]


def main() -> None:
    base = os.environ.get("TUVL_URL", "http://localhost:8885").rstrip("/")
    token = os.environ.get("TUVL_ADMIN_TOKEN", "")
    if not token:
        email, password = os.environ.get("TUVL_ADMIN_EMAIL"), os.environ.get("TUVL_ADMIN_PASSWORD")
        if not (email and password):
            sys.exit("set TUVL_ADMIN_TOKEN, or TUVL_ADMIN_EMAIL and TUVL_ADMIN_PASSWORD")
        token = sign_in(base, email, password)

    status, users = call(base, "GET", "/auth/admin/users", token)
    if status != 200:
        sys.exit(f"cannot list users ({status}): expose iam while seeding, and use an administrator")
    if EMAIL not in {u["email"] for u in users}:
        status, body = call(base, "POST", "/auth/admin/users", token,
                            {"email": EMAIL, "first_name": "Demo", "last_name": "Finance", "password": PASSWORD})
        if status not in (200, 201):
            sys.exit(f"user {EMAIL}: {status} {body}")
    demo = sign_in(base, EMAIL, PASSWORD)
    status, me = call(base, "GET", "/auth/me", demo)
    if status != 200 or me.get("scopes"):
        sys.exit(f"{EMAIL} must hold no rights, but has {me.get('scopes') if status == 200 else status}")
    print(f"demo account ready: {EMAIL} / {PASSWORD}")

    status, runs = call(base, "GET", "/api/runs?workflow=extract_invoice&limit=100", demo)
    if status != 200:
        sys.exit(f"cannot list runs: {status} {runs}")
    stored = {(r["output"] or {}).get("body", {}).get("invoice_number") for r in runs if r["end"] in ("default", "rejected")}
    for number, text in INVOICES.items():
        if number in stored:
            continue
        status, body = call(base, "POST", "/api/invoices/extract", demo, {"raw_text": text})
        if status not in (200, 409):
            sys.exit(f"invoice {number} was not stored ({status} {body}): is the model reachable? Run this again when it is.")
    print("stored invoices ready")


if __name__ == "__main__":
    main()
