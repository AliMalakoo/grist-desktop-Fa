// Check that the vendored Persian layer (localization/grist-core-fa) is committed in full.
//
// The layer is a verbatim snapshot of AliMalakoo/grist-core-fa, so every file it lists must end up
// in this repository. Build-oriented ignore rules (tsconfig.json, _build, ...) could otherwise drop
// files silently: the checkout would look fine locally, where the file exists, and only fail on a
// fresh clone in CI with a confusing "the vendored overlay is missing ..." error from
// scripts/apply-persian.js. This check catches that here instead.
const {execFileSync} = require("child_process");
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const layerDir = path.join(root, "localization", "grist-core-fa");
// Git always emits forward-slash paths, including on Windows. Keep the index prefix POSIX;
// path.join would make every tracked overlay file look missing to this check on Windows.
const overlayDir = path.posix.join("localization", "grist-core-fa", "overlay");

const readLines = (file) =>
  fs.readFileSync(file, "utf8").split("\n").map(line => line.replace(/\r$/, "")).filter(Boolean);

const list = readLines(path.join(layerDir, "patch", "files.txt"));
if (list.length === 0) {
  console.error("patch/files.txt is empty; the vendored Persian layer looks broken.");
  process.exit(1);
}

// -z keeps paths with unusual characters intact; the output is NUL-separated.
const tracked = new Set(execFileSync("git", ["ls-files", "-z", "--", overlayDir],
  {cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024}).split("\0").filter(Boolean));

const missing = list.filter(file => !tracked.has(`${overlayDir}/${file}`));
const unknown = [...tracked].filter(file => !list.includes(file.slice(overlayDir.length + 1)));

if (missing.length) {
  console.error("These files of the vendored Persian layer are not committed:");
  for (const file of missing) { console.error(`  ${file}`); }
  console.error("Add them with git add (check .gitignore) before pushing.");
  process.exit(1);
}
if (unknown.length) {
  console.error("The overlay has files that are not listed in patch/files.txt:");
  for (const file of unknown) { console.error(`  ${file}`); }
  console.error("Regenerate the snapshot from the layer repository.");
  process.exit(1);
}

console.log(`Vendored Persian layer is committed in full: ${list.length} files.`);
