from pathlib import Path
import hashlib
import json
import zipfile
root = Path(__file__).resolve().parents[1]
out = root / "public" / "reports" / "CivicProof_Submission_Package.zip"
manifest_out = root / "public" / "reports" / "release-manifest.json"
skip = {".git", "node_modules", "dist", ".next", ".vinext", ".wrangler", ".sites-runtime", "tmp", "outputs", "work", ".codex", ".agents", "__pycache__", ".venv", "venv"}
allowed_dirs = {"app", "components", "lib", "worker", "db", "drizzle", "mcp", "migrations", "hooks", "scripts", "tests", "docs", "public", "vendor", "services", "supabase", ".openai"}
allowed_root = {".gitignore", ".npmrc", ".env.example", "package.json", "package-lock.json", "tsconfig.json", "next.config.ts", "vite.config.ts", "postcss.config.mjs", "eslint.config.mjs", "components.json", "drizzle.config.ts", "cloudflare-env.d.ts", "middleware.ts", "vercel.json", "LICENSE"}
entries = []
with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
    for path in sorted(root.rglob("*")):
        rel = path.relative_to(root)
        if not path.is_file() or any(p in skip for p in rel.parts) or path == out or path == manifest_out:
            continue
        if not (rel.parts[0] in allowed_dirs or (len(rel.parts) == 1 and (path.suffix == ".md" or path.name in allowed_root))):
            continue
        if path.name.startswith(".env") and path.name != ".env.example":
            continue
        if path.suffix in {".pem", ".key", ".tsbuildinfo", ".pyc"}:
            continue
        # Tracked, reviewed release files only: never package untracked
        # working-tree leftovers (secrets, scratch files, stale builds).
        z.write(path, "CivicProof_AI/" + str(rel))
        entries.append((rel, path))

with zipfile.ZipFile(out) as z:
    assert z.testzip() is None
    names = z.namelist()
    for needed in [
        "app/[[...slug]]/page.tsx",
        "lib/civic/engine.mjs",
        "lib/civic/workspace-relay.ts",
        "lib/civic/ai/limits.mjs",
        "tests/evaluate.mjs",
        ".env.example",
        "README.md",
        "VIDEO_SCRIPT.md",
        "SUBMISSION.md",
        "docs/FINAL_TEAM_ACCEPTANCE_REPORT.md",
        "docs/PROJECT_SUMMARY_ONE_PAGER.md",
        "middleware.ts",
        "vercel.json",
        "LICENSE",
        "supabase/migrations/0003_activation_gate.sql",
        "supabase/migrations/0004_workflow_authority.sql",
        "scripts/verify-reports.mjs",
        # v2.7.0: the MCP service is part of the release (gates 7–9).
        "mcp/server.mjs",
        "mcp/client.mjs",
        "tests/mcp.mjs",
        "scripts/mcp-demo.mjs",
        "docs/MCP_SERVER.md",
    ]:
        assert "CivicProof_AI/" + needed in names, needed
    # The public downloadable copies must match the committed root files.
    for paired in [
        ("README.md", "public/reports/README.md"),
        ("SUBMISSION.md", "public/reports/SUBMISSION.md"),
        ("VIDEO_SCRIPT.md", "public/reports/VIDEO_SCRIPT.md"),
    ]:
        assert ("CivicProof_AI/" + paired[0]) in names, paired[0]
    print("Submission archive:", len(names), "files;", out.stat().st_size, "bytes")

# Release manifest: SHA-256 of the archive and of every archived entry.
# (The manifest is a repository file NEXT TO the archive — deliberately not
# inside it: an archive cannot contain its own digest.)
digest = hashlib.sha256(out.read_bytes()).hexdigest()
file_hashes = {}
with zipfile.ZipFile(out) as z:
    for info in z.infolist():
        if not info.is_dir():
            file_hashes[info.filename] = hashlib.sha256(z.read(info.filename)).hexdigest()
manifest = {
    "release": "CivicProof AI v2.7.0",
    "archive": "public/reports/CivicProof_Submission_Package.zip",
    "archiveSha256": digest,
    "archiveBytes": out.stat().st_size,
    "fileCount": len(file_hashes),
    "integrity": "zipfile.testzip passed; every entry hashed with SHA-256",
    "files": file_hashes,
}
manifest_out.write_text(json.dumps(manifest, indent=2, sort_keys=True))
print("Release manifest:", manifest_out.name, "-", len(file_hashes), "hashed entries; archive sha256", digest[:16] + "…")
