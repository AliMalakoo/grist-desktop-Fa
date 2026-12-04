#!/usr/bin/env bash

set -eEu -o pipefail

PROJECT=""
WEBPACK_MODE="--mode production"
MODE="${1:-}"
if [[ -e ext/app ]]; then
  PROJECT="tsconfig-ext.json"
  echo "Using extra app directory"
elif [[ "${MODE}" == "prod" ]]; then
  PROJECT="tsconfig-prod.json"
  echo "Building for production"
else
  WEBPACK_MODE="--mode development"
  echo "No extra app directory found"
fi

WEBPACK_CONFIG=buildtools/webpack.config.js
if [[ -e ext/buildtools/webpack.config.js ]]; then
  # Allow webpack config file to be replaced (useful
  # for grist-static)
  WEBPACK_CONFIG=ext/buildtools/webpack.config.js
fi

# Records the build's version, channel, and git commit in app/common/version.ts, overriding the
# stub in stubs/. channel is "release" only for a clean checkout of a release tag (or when
# GRIST_BUILD_CHANNEL is set, e.g. in Docker, where no .git is present). This is currently used
# to gate the "Switch to full edition" button on release builds of Grist.
build_version_file() {
  local out=app/common/version.ts
  local tmp="${out}.tmp"
  local version commit channel
  version=$(node -p "require('./package.json').version")
  commit="${GRIST_BUILD_COMMIT:-}"
  channel="${GRIST_BUILD_CHANNEL:-}"
  if git rev-parse --git-dir >/dev/null 2>&1; then
    local dirty=""
    git diff --quiet HEAD 2>/dev/null || dirty="M"
    : "${commit:=$(git rev-parse --short HEAD 2>/dev/null || echo unknown)${dirty}}"
    if [[ -z "$channel" ]]; then
      local tag
      tag=$(git describe --tags --exact-match HEAD 2>/dev/null || true)
      if [[ -z "$dirty" && "$tag" == "v$version" ]]; then channel="release"; else channel="core"; fi
    fi
  fi
  : "${commit:=unknown}"
  : "${channel:=core}"
  mkdir -p app/common
  cat > "$tmp" <<EOF
export const version = "$version";
export const channel = "$channel";
export const gitcommit = "$commit";
EOF
  if cmp --silent "$tmp" "$out" 2>/dev/null; then rm "$tmp"; else mv "$tmp" "$out"; fi
}

build_version_file
set -x
node buildtools/sanitize_translations.js
if [[ -d ext/assets/locales ]]; then
  node buildtools/sanitize_translations.js ext/assets/locales
fi
tsc --build $PROJECT
node buildtools/write_static_locales.js assets/locales ext/assets/locales
buildtools/update_type_info.sh app
webpack --config $WEBPACK_CONFIG $WEBPACK_MODE
webpack --config buildtools/webpack.check.js $WEBPACK_MODE
webpack --config buildtools/webpack.api.config.js $WEBPACK_MODE
cat app/client/*.css app/client/*/*.css > static/bundle.css

# Two stylesheets are served to the client straight out of static/, where the repo keeps them as
# symlinks into node_modules: static/katex (KaTeX's whole dist, for math in Markdown cells and
# comments) and static/toastui-calendar.min.css (the calendar widget). A symlink survives a git
# checkout, but not every way of moving a tree does -- a ZIP download, a copy that drops or
# dereferences links -- and then the client asks for a file nothing serves. Write real copies
# alongside them, which loadCssFirstAvailable() in app/client/lib/imports.js falls back on. Only
# what the browser actually fetches is copied: the minified CSS, and KaTeX's woff2 fonts (every
# browser that can render the page at all supports woff2).
# The desktop build runs this script from core/ inside a yarn workspace, where the dependencies are
# hoisted to the repository root, so each package is looked for beside core first and one level up
# second; the first place it is found wins, exactly as in a plain core checkout.
for modules in node_modules ../node_modules; do
  if [[ -d $modules/katex/dist ]]; then
    mkdir -p static/katex-dist/fonts
    cp -L "$modules/katex/dist/katex.min.css" static/katex-dist/katex.min.css
    cp -L "$modules"/katex/dist/fonts/*.woff2 static/katex-dist/fonts/
    break
  fi
done
for modules in node_modules ../node_modules; do
  if [[ -f $modules/@toast-ui/calendar/dist/toastui-calendar.min.css ]]; then
    cp -L "$modules/@toast-ui/calendar/dist/toastui-calendar.min.css" static/toastui-calendar-dist.min.css
    break
  fi
done
