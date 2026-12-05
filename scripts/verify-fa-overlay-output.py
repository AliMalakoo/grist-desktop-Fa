#!/usr/bin/env python3
"""Check that the merged Persian overlay patch is complete and present in Grist Core."""
from __future__ import annotations

import argparse
import hashlib
import re
import subprocess
import sys
from pathlib import Path
from typing import NoReturn

ROOT = Path(__file__).resolve().parents[1]
SOURCE_DIR = ROOT / "fa-overlay"
SOURCE_COMMIT = "e22bcbe1f493e0b189dc6fc3f5b1bbf25aa2e7b7"
EXPECTED_SOURCES = [
    "AliMalakoo/grist-core-fa arena/6e8fef8a-grist-core-fa 0675a35630aaa611921a8afa10ae8a79b1e5ed3d",
    "AliMalakoo/grist-core-fa arena/5e4dcaa4-grist-core-fa e6605bbad90e59160f1a969e4a548ead3206dd49",
    "AliMalakoo/grist-core-fa arena/f4d4ddb2-grist-core-fa 72dcb30b55cbcfbc5ebe6351d671532663284212",
    "AliMalakoo/grist-core-fa arena/841565e7-grist-core-fa 32d99c2df8e5f30f88d3824bb529c4396494c354",
    "AliMalakoo/grist-core-fa arena/799df675-grist-core-fa e22bcbe1f493e0b189dc6fc3f5b1bbf25aa2e7b7",
]
# Desktop-specific hooks, outside the Core overlay: the Vazirmatn typography from
# arena/176071af-grist-desktop-fa, and the default-locale read in detectCurrentLang that makes a
# fresh install open in Persian (preload exposes window.gristDesktopDefaultLocale).
# Rebuilding the patch from the fa-overlay snapshot alone silently drops them, and the Windows
# package verifier only notices after a full build, so pin them here.
DESKTOP_HOOK_PATHS = [
    "app/common/themes/Base.ts",
    "app/client/lib/localization.ts",
]
DESKTOP_HOOK_MARKERS = {
    "app/common/themes/Base.ts": "Vazirmatn",
    "app/client/lib/localization.ts": "gristDesktopDefaultLocale",
}
PATCH = ROOT / "patches/grist-core-fa-v1.7.23.patch"
PATHS_FILE = ROOT / "patches/grist-core-fa-v1.7.23.files.txt"
HASHES_FILE = ROOT / "patches/grist-core-fa-v1.7.23.sha256"
SOURCES_FILE = ROOT / "patches/grist-core-fa-v1.7.23.sources.txt"


def fail(message: str) -> "NoReturn":
    print(f"Persian overlay verification failed: {message}", file=sys.stderr)
    raise SystemExit(1)


def read_paths(path: Path) -> list[str]:
    if not path.is_file():
        fail(f"missing manifest: {path}")
    rows = [line.strip() for line in path.read_text(encoding="utf-8").splitlines() if line.strip()]
    if len(rows) != len(set(rows)):
        fail(f"duplicate paths in {path}")
    for row in rows:
        p = Path(row)
        if p.is_absolute() or ".." in p.parts or "\\" in row:
            fail(f"unsafe manifest path in {path}: {row!r}")
    return rows


def check_desktop_hook_markers() -> None:
    """Fail when the patch no longer carries a desktop hook's edit.

    Checked against the patch itself rather than the working tree: --metadata-only runs before
    Core has been patched, and a marker missing from the patch is the mistake this exists to
    catch. Sections are split on "diff --git a/<path>" so a marker only counts inside its own
    file.
    """
    text = PATCH.read_text(encoding="utf-8", errors="replace")
    sections = {}
    current = None
    for line in text.splitlines():
        if line.startswith("diff --git a/"):
            current = line[len("diff --git a/"):].split(" b/", 1)[0]
            sections[current] = []
        elif current is not None:
            sections[current].append(line)
    for hook_path, marker in DESKTOP_HOOK_MARKERS.items():
        section = sections.get(hook_path)
        if section is None:
            fail(f"merged patch does not touch the desktop hook {hook_path}")
        if not any(line.startswith("+") and marker in line for line in section):
            fail(f"merged patch lost the desktop hook {marker!r} in {hook_path}")

def check_source_pin() -> list[str]:
    try:
        actual = subprocess.check_output(
            ["git", "-C", str(SOURCE_DIR), "rev-parse", "--verify", "HEAD"],
            text=True,
            stderr=subprocess.DEVNULL,
        ).strip()
    except (OSError, subprocess.CalledProcessError):
        fail("fa-overlay submodule is not initialized")
    if actual != SOURCE_COMMIT:
        fail(f"expected fa-overlay {SOURCE_COMMIT}, found {actual}")

    source_manifest = read_paths(SOURCE_DIR / "patch/files.txt")
    tracked = subprocess.check_output(
        ["git", "-C", str(SOURCE_DIR), "ls-tree", "-r", "--name-only", "HEAD", "overlay"],
        text=True,
    ).splitlines()
    source_tree = sorted(path.removeprefix("overlay/") for path in tracked)
    if sorted(source_manifest) != source_tree:
        fail("fa-overlay/patch/files.txt does not enumerate every tracked overlay file")
    return source_manifest


def check_hash_manifest(paths: list[str]) -> dict[str, str]:
    if not HASHES_FILE.is_file():
        fail(f"missing output hash manifest: {HASHES_FILE}")
    expected: dict[str, str] = {}
    for line in HASHES_FILE.read_text(encoding="utf-8").splitlines():
        if not line:
            continue
        match = re.fullmatch(r"([0-9a-f]{64})  (.+)", line)
        if not match:
            fail(f"malformed SHA-256 manifest line: {line!r}")
        digest, path = match.groups()
        if path in expected:
            fail(f"duplicate SHA-256 entry for {path}")
        expected[path] = digest
    if sorted(expected) != sorted(paths):
        fail("output SHA-256 manifest does not cover exactly the merged file list")
    return expected


def check_metadata() -> tuple[list[str], dict[str, str]]:
    if not PATCH.is_file():
        fail(f"missing combined patch: {PATCH}")
    if not SOURCES_FILE.is_file():
        fail(f"missing source-commit record: {SOURCES_FILE}")
    recorded_sources = [
        line.strip()
        for line in SOURCES_FILE.read_text(encoding="utf-8").splitlines()
        if line.strip() and not line.lstrip().startswith("#")
    ]
    if recorded_sources != EXPECTED_SOURCES:
        fail("source commit record does not match the approved overlay snapshots")

    paths = read_paths(PATHS_FILE)
    source_paths = check_source_pin()
    missing_desktop = sorted(set(DESKTOP_HOOK_PATHS) - set(paths))
    if missing_desktop:
        fail(f"merged patch omits approved desktop-specific Core hooks: {missing_desktop[:10]}")
    # This is a union of four selected overlay snapshots; the pinned latest snapshot is only one
    # subset, so earlier selected snapshots legitimately contribute additional manifest paths.
    missing_latest = sorted(set(source_paths) - set(paths))
    if missing_latest:
        fail(f"merged patch omits paths from the latest source snapshot: {missing_latest[:10]}")

    check_desktop_hook_markers()

    patch_paths: list[str] = []
    with PATCH.open(encoding="utf-8", errors="replace") as stream:
        for line in stream:
            if line.startswith("diff --git "):
                match = re.fullmatch(r"diff --git a/(.+) b/(.+)\n?", line)
                if not match:
                    fail(f"unparseable diff header: {line.rstrip()!r}")
                old, new = match.groups()
                if old != new:
                    fail(f"rename detected in patch (not supported by the file manifest): {line.rstrip()!r}")
                patch_paths.append(new)
    patch_paths = sorted(patch_paths)
    if patch_paths != sorted(paths):
        fail(
            f"patch covers {len(patch_paths)} paths but merged manifest has {len(paths)}; "
            "the path sets differ"
        )

    hashes = check_hash_manifest(paths)
    print(
        f"Overlay metadata verified: {len(paths)} merged Core paths; "
        f"{len(source_paths)} paths in the latest upstream snapshot."
    )
    return paths, hashes


def verify_output(core_dir: Path, paths: list[str], expected_hashes: dict[str, str]) -> None:
    if not core_dir.is_dir():
        fail(f"Core directory does not exist: {core_dir}")
    failures: list[str] = []
    for rel, expected in expected_hashes.items():
        target = core_dir / rel
        if not target.is_file():
            failures.append(f"missing: {rel}")
            continue
        digest = hashlib.sha256()
        with target.open("rb") as stream:
            for chunk in iter(lambda: stream.read(1024 * 1024), b""):
                digest.update(chunk)
        if digest.hexdigest() != expected:
            failures.append(f"hash mismatch: {rel}")
    if failures:
        for failure in failures[:30]:
            print(failure, file=sys.stderr)
        fail(f"{len(failures)} of {len(paths)} merged overlay files differ in Core")
    print(f"Verified all {len(paths)} merged overlay files in {core_dir}")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--core", type=Path, help="also verify these files inside a Core checkout")
    parser.add_argument("--metadata-only", action="store_true", help="skip checking a Core worktree")
    args = parser.parse_args()
    paths, hashes = check_metadata()
    if args.core is not None:
        verify_output(args.core.resolve(), paths, hashes)
    elif not args.metadata_only:
        verify_output(ROOT / "core", paths, hashes)


if __name__ == "__main__":
    main()
