// A minimal DOM for the client-side unit tests of the Persian layer.
//
// Most of the layer's unit tests are pure (app/common), but the Date-helpers menu test imports
// app/client/ui/GridViewMenusDateHelpers, which reaches app/client/ui2018/menus, which reads
// `document` while it is being loaded. Under plain mocha there is no document, so the import
// throws before a single assertion runs. jsdom is already a dev dependency of core, so nothing
// new is installed; this file only puts the few globals those modules touch on `globalThis`.
//
// Usage (from the repository root, with NODE_PATH pointing at core/_build as for the other tests):
//   node ./node_modules/mocha/bin/mocha.js --require ./scripts/mocha-dom.js <test file>

const { JSDOM } = require("jsdom");

const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost/" });

globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.navigator = dom.window.navigator;

for (const key of [
  "HTMLElement", "Element", "Node", "Event", "MouseEvent", "CustomEvent",
  "getComputedStyle", "requestAnimationFrame", "cancelAnimationFrame",
]) {
  if (dom.window[key]) { globalThis[key] = dom.window[key]; }
}
