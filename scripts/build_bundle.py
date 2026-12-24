#!/usr/bin/env python3
"""
Reproducible bundler for TUNER.FM.

Builds a single self-contained HTML file (no ES module imports, no fetch() calls)
so TUNER.FM can run cleanly by double-clicking standalone.html over file://.
Writes:
  - /home/antigravity/tuner-fm/standalone.html
  - /home/antigravity/tuner-fm-standalone.html
  - /home/antigravity/tuner-fm.zip
"""

from __future__ import annotations

import re
import zipfile
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WORKSPACE_ROOT = ROOT.parent

MODULE_FILES = [
    "core/constants.js",
    "core/scoring.js",
    "core/storage.js",
    "adapters/musicSourceAdapter.js",
    "adapters/mockYtMusicAdapter.js",
    "components/rotaryDial.js",
    "components/snapshotBar.js",
    "components/audioPlayer.js",
    "components/trackList.js",
    "components/exportDrawer.js",
    "app.js",
]

DUPLICATE_EXPORT_DRAWER_ESCAPE = '''function escapeHtml(str) {
  return String(str ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}'''


def strip_module_syntax(src: str) -> str:
    # Remove single-line and multi-line import statements
    src = re.sub(
        r"^\s*import\s+[\s\S]*?from\s+['\"][^'\"]+['\"];?\s*$",
        "",
        src,
        flags=re.MULTILINE,
    )
    # Remove export keywords before declarations
    src = re.sub(
        r"^(\s*)export\s+(default\s+)?(?=(async\s+)?(function|class|const|let|var)\b)",
        r"\1",
        src,
        flags=re.MULTILINE,
    )
    return src


def build() -> None:
    html = (ROOT / "index.html").read_text(encoding="utf-8")
    css = (ROOT / "styles.css").read_text(encoding="utf-8")
    catalog_json = (ROOT / "data/enriched_catalog.json").read_text(encoding="utf-8")
    seed_json = (ROOT / "data/seed_library.json").read_text(encoding="utf-8")

    chunks = [
        "// Inlined public catalog & seed library (generated from data/*.json)",
        f"const __INLINE_CATALOG__ = {catalog_json.strip()};",
        f"const __INLINE_SEED__ = {seed_json.strip()};",
    ]

    for rel in MODULE_FILES:
        code = (ROOT / rel).read_text(encoding="utf-8")
        code = strip_module_syntax(code)
        if rel == "components/exportDrawer.js":
            if DUPLICATE_EXPORT_DRAWER_ESCAPE not in code:
                raise RuntimeError("Expected duplicate escapeHtml helper in components/exportDrawer.js")
            code = code.replace(
                DUPLICATE_EXPORT_DRAWER_ESCAPE,
                "// (uses shared escapeHtml from components/trackList.js)",
                1,
            )
        if rel == "app.js":
            target = "const adapter = new MockYtMusicAdapter();"
            if target not in code:
                raise RuntimeError("Expected MockYtMusicAdapter instantiation in app.js")
            code = code.replace(
                target,
                "const adapter = new MockYtMusicAdapter({ catalogData: __INLINE_CATALOG__, seedData: __INLINE_SEED__ });",
                1,
            )
        chunks.append(f"\n// === {rel} ===\n{code}")

    bundled_js = "\n".join(chunks)

    # Assert no stray import/export lines or duplicate top-level declarations
    stray = re.findall(r"^\s*(?:import|export)\s+.*$", bundled_js, flags=re.MULTILINE)
    if stray:
        raise RuntimeError(f"Stray module syntax remaining: {stray[:5]}")

    decls = re.findall(
        r"^(?:async\s+)?(?:function|class|const|let|var)\s+([a-zA-Z0-9_$]+)",
        bundled_js,
        flags=re.MULTILINE,
    )
    dups = {name: count for name, count in Counter(decls).items() if count > 1}
    if dups:
        raise RuntimeError(f"Duplicate top-level declarations found in bundle: {dups}")

    # Escape </script> so inlined JSON/JS cannot terminate the script tag early
    safe_js = re.sub(r"</script", r"<\\/script", bundled_js, flags=re.IGNORECASE)

    css_tag = '<link rel="stylesheet" href="./styles.css" />'
    js_tag = '<script type="module" src="./app.js"></script>'
    if css_tag not in html:
        raise RuntimeError(f"Could not find {css_tag!r} in index.html")
    if js_tag not in html:
        raise RuntimeError(f"Could not find {js_tag!r} in index.html")

    out_html = html.replace(css_tag, f"<style>\n{css}\n</style>", 1)
    out_html = out_html.replace(
        js_tag,
        f"<script>\n(() => {{\n{safe_js}\n}})();\n</script>",
        1,
    )

    standalone_in_project = ROOT / "standalone.html"
    standalone_top = WORKSPACE_ROOT / "tuner-fm-standalone.html"
    standalone_in_project.write_text(out_html, encoding="utf-8")
    standalone_top.write_text(out_html, encoding="utf-8")

    # Rebuild zip archive including serve.py and standalone.html
    zip_path = WORKSPACE_ROOT / "tuner-fm.zip"
    with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for p in sorted(ROOT.rglob("*")):
            if p.is_file() and "__pycache__" not in p.parts:
                zf.write(p, arcname=str(Path("tuner-fm") / p.relative_to(ROOT)))

    print(f"Wrote {standalone_in_project} ({standalone_in_project.stat().st_size:,} bytes)")
    print(f"Wrote {standalone_top} ({standalone_top.stat().st_size:,} bytes)")
    print(f"Wrote {zip_path} ({zip_path.stat().st_size:,} bytes)")


if __name__ == "__main__":
    build()
