# Bundled custom widgets — sources and licenses

This plugin serves two upstream widget collections offline. They are vendored
builds, repackaged so Grist serves them itself (no network access needed at
runtime); `widgets.json` is the list the widget gallery reads. Grist replaces
any `grist-plugin-api.js` URL with this app's own copy automatically.

## gristlabs/grist-widget (Apache-2.0)
https://github.com/gristlabs/grist-widget
The contents of each widget directory, as of v1.7.22's submodule pointers,
plus the three external widgets upstream allows in its official gallery:

- `chart/` — github.com/gristlabs/custom-charts-widget (gh-pages build,
  `@gristlabs/widget-chart`, Grist Labs maintained)
- `vibe-view/` — github.com/gristlabs/vibe-view-widget (`@gristlabs/vibe-view`)
- `varamil/simplefilter/` — github.com/Varamil/grist-widget (`@varamil/widget-simplefilter`,
  isGristLabsMaintained: false)

Not included: `jupyterlite` (a full Jupyter runtime, ~36 MB; excluded deliberately)
and the widgets upstream itself does not publish (`memes`, `stock-monitor` —
files are present but they are not listed in widgets.json, matching upstream).
The four widgets upstream leaves unpublished are listed as such (skipped here
too): exoplanet, inspect#columns, pedigree, timeline.

## ArthurBlanchon/grist-widget-sdk (MIT)
https://github.com/ArthurBlanchon/grist-widget-sdk
Released, immutable builds from the `widgets-dist` branch, bundled under
`<slug>/v0/` (the major-channel install URL upstream publishes to Grist's
widget list). Catalog ids: `@grist-widgets/<slug>/v0`.
Also bundled in 0.9.0: `map` and `mail-merge` from the latest Persian layer.
Bundled: attachment-viewer, bulk-editor, document-template,
duplicate-finder, file-uploader, gantt, grouped-view, kanban-board,
mermaid-diagram, record-editor, schema-viewer, signature-pad.
Immutable source versions are recorded in ../../../../SOURCES.json.
The stable <slug>/v0 paths are retained for compatibility with existing documents.

Deliberately removed duplicates (Persian fork): `chart-builder` (SDK) and
`record-selector` (SDK) — they duplicate the official gristlabs gallery widgets
`chart` (@gristlabs/widget-chart) and `drop-down` (@gristlabs/widget-drop-down),
respectively. The official widgets are kept.
Each widget keeps its own THIRD-PARTY-NOTICES.txt and licenses.json.

## Runtime network use
The Grist plugin API itself works offline here (Grist serves its own copy).
Some official widgets still load their own CDN dependencies in the browser
(vue, moment, leaflet, CodeMirror, easymde, ...) or talk to third-party APIs
(dropbox-embed, map, rendervideo, stock-monitor) — those need network access
to those services at runtime, exactly as they do in upstream's hosted gallery.
The grist-widget-sdk widgets are self-contained and need none.

## Updating
Re-run the bundling procedure (see docs/UPSTREAM.md, «ویجت‌های bundleشده»):
refresh the official set and the `widgets-dist` builds, regenerate widgets.json,
and re-record the overlay. Do not hand-edit the widget builds.
