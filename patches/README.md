# Persian/Jalali Grist Core overlay

`grist-core-fa-v1.7.23.patch` targets Grist Core v1.7.23 (`b6eb2f03fe4e9c04d4b17a68c041d429474a92bb`). It is based on the consolidated `AliMalakoo/grist-core-fa` commit `99685bf19c4b51738d32d36074d0d467934bbdd8` on `arena/afb19075-grist-core-fa`. The source overlay was recorded against Core `6346baffa20fb2be715a4b2d800a51170167f522`; its 586 files were applied there and transferred with a three-way merge to v1.7.23. The source commit is pinned by the `fa-overlay` submodule and recorded in the sources manifest.

The patch also retains four desktop-specific paths from v0.17.0: the Vazirmatn theme font stacks, generated asset ignore rules, and two date regression tests. The consolidated localization file includes the desktop default-locale hook. Desktop native menus, dialogs and defaults remain in `ext/app/electron`.

The 590 patch paths and their expected bytes are listed in `.files.txt` and `.sha256`. `scripts/apply-fa-overlay.sh` checks the pins, applies the patch, and verifies every hash. The Windows workflow checks the overlay before and after building, inspects packaged assets and runtime hooks, silently installs the installer, and tests the installed application. Only application files from the source overlay are packaged; source repository documentation and maintenance scripts are not runtime assets.
