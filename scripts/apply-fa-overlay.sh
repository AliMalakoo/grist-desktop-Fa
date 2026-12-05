#!/usr/bin/env bash
# Apply the complete, merged Persian/Jalali overlay to the pinned Grist Core checkout.
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CORE_DIR="$ROOT_DIR/core"
OVERLAY_DIR="$ROOT_DIR/fa-overlay"
PATCH_FILE="$ROOT_DIR/patches/grist-core-fa-v1.7.23.patch"
VERIFY_SCRIPT="$ROOT_DIR/scripts/verify-fa-overlay-output.py"
EXPECTED_CORE_COMMIT="b6eb2f03fe4e9c04d4b17a68c041d429474a92bb"
EXPECTED_OVERLAY_COMMIT="99685bf19c4b51738d32d36074d0d467934bbdd8"

if [[ ! -f "$PATCH_FILE" ]]; then
  echo "Merged Persian Grist patch is missing: $PATCH_FILE" >&2
  exit 1
fi
if [[ ! -f "$VERIFY_SCRIPT" ]]; then
  echo "Overlay verification script is missing: $VERIFY_SCRIPT" >&2
  exit 1
fi

if ! ACTUAL_OVERLAY_COMMIT="$(git -C "$OVERLAY_DIR" rev-parse --verify HEAD 2>/dev/null)"; then
  echo "Persian overlay submodule is not initialized. Run: git submodule update --init fa-overlay" >&2
  exit 1
fi
if [[ "$ACTUAL_OVERLAY_COMMIT" != "$EXPECTED_OVERLAY_COMMIT" ]]; then
  echo "Expected latest selected Persian overlay snapshot $EXPECTED_OVERLAY_COMMIT," >&2
  echo "but fa-overlay is at $ACTUAL_OVERLAY_COMMIT." >&2
  exit 1
fi

if ! ACTUAL_CORE_COMMIT="$(git -C "$CORE_DIR" rev-parse --verify HEAD 2>/dev/null)"; then
  echo "Grist Core is not initialized at $CORE_DIR. Run: git submodule update --init core" >&2
  exit 1
fi
if [[ "$ACTUAL_CORE_COMMIT" != "$EXPECTED_CORE_COMMIT" ]]; then
  echo "Persian overlay expects Grist Core v1.7.23 ($EXPECTED_CORE_COMMIT)," >&2
  echo "but core is at $ACTUAL_CORE_COMMIT. Update the pin and patch together." >&2
  exit 1
fi

# Validate the patch, full merged path list, SHA-256 manifest, and the latest upstream
# submodule snapshot before touching Core.
python "$VERIFY_SCRIPT" --metadata-only

# Re-running setup is safe: reverse-check the entire patch before deciding to apply it.
if git -C "$CORE_DIR" apply --unidiff-zero --whitespace=nowarn --reverse --check "$PATCH_FILE" >/dev/null 2>&1; then
  echo "Merged Persian/Jalali overlay is already applied."
else
  if ! git -C "$CORE_DIR" apply --unidiff-zero --whitespace=nowarn --check "$PATCH_FILE"; then
    echo "Could not apply the complete Persian/Jalali overlay to Grist Core." >&2
    echo "Restore core to the pinned v1.7.23 commit before applying the overlay." >&2
    exit 1
  fi
  git -C "$CORE_DIR" apply --unidiff-zero --whitespace=nowarn "$PATCH_FILE"
  echo "Applied the complete merged Persian/Jalali overlay."
fi

python "$VERIFY_SCRIPT" --core "$CORE_DIR"
