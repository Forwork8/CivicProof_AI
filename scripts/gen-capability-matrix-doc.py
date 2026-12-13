#!/usr/bin/env python3
"""Regenerate ONLY docs/FINAL_CAPABILITY_MATRIX.md from the current
public/reports/capability-matrix.json (which tests/evaluate.mjs generates
from the registry). Kept standalone so the other hand-maintained release
docs are never overwritten by the older full generator."""
import json
import pathlib

ROOT = pathlib.Path(__file__).resolve().parents[1]
caps = json.loads((ROOT / "public" / "reports" / "capability-matrix.json").read_text())
rows = "\n".join(
    "| {title} | {imp} | {rt} | {ve} | {lim} |".format(
        title=c["title"], imp=c["implementation"], rt=c["runtime"],
        ve=(c.get("verifiedAt") or "—") + " " + (c.get("verifiedEnv") or ""),
        lim="; ".join(c["limitations"][:2]))
    for c in caps["capabilities"])
text = f"""# CivicProof AI — Final Capability Matrix (generated from lib/civic/capabilities/registry.mjs)

**Generated:** 2026-12-13 · {len(caps['capabilities'])} capabilities · implemented {caps['implemented']} · planned {caps['planned']} · runtime-verified {caps['runtimeVerified']} · local-only {caps['localOnly']} · not-configured {caps['notConfigured']}

Rule: implementation, local tests, deployment configuration and runtime verification are SEPARATE facts. No global "implemented" badge exists. Consumers render from the registry; the machine-readable copy is public/reports/capability-matrix.json. Evidence-bearing strings are guarded against drift by the SYNC-01..03 checks in the offline suite, and every generated report carries a reproducible source fingerprint (scripts/verify-reports.mjs).

| Capability | Implementation | Runtime | Verified | Key limitations |
| --- | --- | --- | --- | --- |
{rows}

This matrix is the ceiling for every submission claim.
"""
(ROOT / "docs" / "FINAL_CAPABILITY_MATRIX.md").write_text(text)
print("FINAL_CAPABILITY_MATRIX.md regenerated:", len(caps["capabilities"]), "capabilities")
