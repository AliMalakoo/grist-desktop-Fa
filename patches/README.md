# Grist Core Persian overlay patch

`grist-core-fa-v1.7.23.patch` is the build-time overlay used by Grist Desktop.
It was generated from the Persian overlay repository at commit
`e799de03896a9e96e45672019fa0bbf2b00f25c8` and merged onto Grist Core
`v1.7.23` (`b6eb2f03fe4e9c04d4b17a68c041d429474a92bb`). The corresponding
source repository is tracked as the `fa-overlay` submodule.

The update used `fa-overlay/bin/update.sh v1.7.23`. Upstream had changed
`app/client/models/DocModel.ts`; the three-way merge applied cleanly and keeps
the newer upstream sync-model additions alongside the Persian locale hook. The
client catalog also includes the 1,750 missing English fallback strings across
53 groups from v1.7.23, without replacing existing Persian translations, so the
locale has the same keys as the core catalog.

The pinned patch is applied by `scripts/apply-fa-overlay.sh` during setup and
before builds. When refreshing the overlay, update the core pin and patch as a
pair, then adjust that script's expected commit and patch filename. Do not
silently apply this patch to a different Grist Core revision.
