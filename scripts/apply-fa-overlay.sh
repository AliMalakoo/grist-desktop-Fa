#!/usr/bin/env bash
# Apply the checked-in Persian/Jalali overlay to the pinned Grist Core release.
# The patch is prepared from grist-core-fa@e799de03896a9e96e45672019fa0bbf2b00f25c8
# and merged against grist-core v1.7.23 (b6eb2f03...).
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CORE_DIR="$ROOT_DIR/core"
OVERLAY_DIR="$ROOT_DIR/fa-overlay"
OVERLAY_MANIFEST="$OVERLAY_DIR/patch/files.txt"
PATCH_FILE="$ROOT_DIR/patches/grist-core-fa-v1.7.23.patch"
EXPECTED_CORE_COMMIT="b6eb2f03fe4e9c04d4b17a68c041d429474a92bb"
EXPECTED_OVERLAY_COMMIT="e799de03896a9e96e45672019fa0bbf2b00f25c8"

if [[ ! -f "$PATCH_FILE" ]]; then
  echo "Persian Grist patch is missing: $PATCH_FILE" >&2
  exit 1
fi

if [[ ! -f "$OVERLAY_MANIFEST" ]]; then
  echo "Persian overlay submodule is missing. Run: git submodule update --init fa-overlay" >&2
  exit 1
fi

if ! ACTUAL_OVERLAY_COMMIT="$(git -C "$OVERLAY_DIR" rev-parse --verify HEAD 2>/dev/null)"; then
  echo "Persian overlay submodule is not initialized. Run: git submodule update --init fa-overlay" >&2
  exit 1
fi

if [[ "$ACTUAL_OVERLAY_COMMIT" != "$EXPECTED_OVERLAY_COMMIT" ]]; then
  echo "Patch was prepared from grist-core-fa $EXPECTED_OVERLAY_COMMIT," >&2
  echo "but fa-overlay is at $ACTUAL_OVERLAY_COMMIT. Refresh the patch and pin together." >&2
  exit 1
fi

# Guard against silently missing any file in the source overlay. The actual overlay tree, its
# manifest, and the checked-in patch must enumerate exactly the same paths before anything is applied.
OVERLAY_PATHS="$(sed '/^[[:space:]]*$/d' "$OVERLAY_MANIFEST" | sort)"
OVERLAY_TREE_PATHS="$(cd "$OVERLAY_DIR/overlay" && find . -type f -print | sed 's#^./##' | sort)"
PATCH_PATHS="$(awk '$1 == "diff" && $2 == "--git" { print substr($3, 3) }' "$PATCH_FILE" | sort)"
if [[ "$OVERLAY_PATHS" != "$OVERLAY_TREE_PATHS" ]]; then
  echo "fa-overlay/patch/files.txt does not list every file in fa-overlay/overlay." >&2
  exit 1
fi
if [[ "$OVERLAY_PATHS" != "$PATCH_PATHS" ]]; then
  echo "Persian patch paths do not match fa-overlay/patch/files.txt." >&2
  echo "Regenerate the patch so every overlay file is included." >&2
  exit 1
fi

if ! ACTUAL_CORE_COMMIT="$(git -C "$CORE_DIR" rev-parse --verify HEAD 2>/dev/null)"; then
  echo "Grist Core is not initialized at $CORE_DIR. Run: git submodule update --init core" >&2
  exit 1
fi

if [[ "$ACTUAL_CORE_COMMIT" != "$EXPECTED_CORE_COMMIT" ]]; then
  echo "Persian overlay expects Grist Core v1.7.23 ($EXPECTED_CORE_COMMIT)," >&2
  echo "but core is at $ACTUAL_CORE_COMMIT. Update the patch and core pin together." >&2
  exit 1
fi

# Setup and build both call this script. Treat a clean reverse-check as proof that the patch is
# already present, so repeated calls are safe and do not touch unrelated core files.
if git -C "$CORE_DIR" apply --unidiff-zero --reverse --check "$PATCH_FILE" >/dev/null 2>&1; then
  echo "Persian/Jalali Grist overlay is already applied."
  exit 0
fi

if ! git -C "$CORE_DIR" apply --unidiff-zero --check "$PATCH_FILE"; then
  echo "Could not apply the Persian/Jalali overlay to Grist Core." >&2
  echo "Restore core to the pinned v1.7.23 commit before applying the overlay." >&2
  exit 1
fi

git -C "$CORE_DIR" apply --unidiff-zero "$PATCH_FILE"
echo "Applied the Persian/Jalali Grist overlay."
