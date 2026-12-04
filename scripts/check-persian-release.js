// Dependency-free release checks: run before downloading or compiling dependencies.
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '..');
const layer = path.join(root, 'localization/grist-core-fa');
const overlay = path.join(layer, 'overlay');
const read = p => fs.readFileSync(p, 'utf8');
const sources = JSON.parse(read(path.join(layer, 'SOURCES.json')));
assert.equal(read(path.join(layer, 'REVISION')).trim(), sources.latest.commit);
assert.match(sources.preserved.commit, /^[a-f0-9]{40}$/);
const plugin = path.join(overlay, 'plugins/grist-widgets');
const widgets = JSON.parse(read(path.join(plugin, 'widgets.json')));
assert.equal(widgets.length, 40);
assert.equal(new Set(widgets.map(w => w.widgetId)).size, widgets.length, 'duplicate widget ids');
assert.equal(new Set(widgets.map(w => w.url)).size, widgets.length, 'duplicate widget URLs');
for (const w of widgets) {
  assert.ok(w.url.startsWith('./'), `remote catalog entry: ${w.widgetId}`);
  const dir = path.resolve(plugin, w.url);
  assert.ok(dir.startsWith(plugin + path.sep), `unsafe widget path: ${w.url}`);
  const entry = fs.statSync(dir).isDirectory() ? path.join(dir, 'index.html') : dir;
  assert.ok(fs.statSync(entry).isFile(), `missing widget entry point: ${entry}`);
}
for (const id of ['@grist-widgets/chart-builder/v0', '@grist-widgets/record-selector/v0']) {
  assert.ok(!widgets.some(w => w.widgetId === id), `duplicate SDK widget restored: ${id}`);
}
for (const w of sources.sdkWidgets) {
  assert.ok(widgets.some(item => item.widgetId === w.widgetId));
  const dir = path.join(plugin, w.slug, 'v0');
  assert.ok(fs.existsSync(path.join(dir, 'THIRD-PARTY-NOTICES.txt')));
  assert.ok(fs.existsSync(path.join(dir, 'licenses.json')));
}
// The older branches' additions must survive an update from the newest divergent branch.
for (const file of ['app/common/timeOfDay.ts', 'app/client/components/JalaliCalendar.ts',
  'sandbox/grist/functions/test_jalali_date.py', 'app/client/widgets/NumericEditor.ts',
  'app/client/lib/rtlPlacement.ts', 'test/common/persianCurrency.ts',
  // 0.10.0: popups clamped to the viewport, and the calendar stylesheet fallback the build needs.
  'app/client/lib/popupClamp.ts', 'app/client/components/CalendarWrapper.ts',
  // 0.11.0: the upstream calendar browser test, vendored as a modified file.
  'test/nbrowser/CalendarView.ts']) {
  assert.ok(fs.existsSync(path.join(overlay, file)), `lost previous feature: ${file}`);
}
// The behaviours each release is built on, checked in the files that implement them, so a
// future re-vendoring cannot quietly drop one while keeping the file.
const behaviours = [
  // 0.11.0: day/week display-only, month keeps editing; the read-only flag follows the doc.
  ['app/client/components/CalendarWrapper.ts', /_applyReadOnly\(\)/],
  ['app/client/components/CalendarWrapper.ts', /_docReadOnly/],
  ['app/client/components/CalendarWrapper.ts', /getViewName\(\) !== "month"/],
  // 0.11.0: the Jalali picker closes before the value is applied, and cannot be left behind.
  ['app/client/widgets/DateEditor.ts', /_closeJalaliPicker\(\);\s*\n\s*try \{/],
  ['app/client/ui/JalaliDatePicker.ts', /jjp-picker-root/],
  // 0.10.0: a created DateTime column falls back to UTC when the doc timezone is unusable.
  ['app/client/ui/CalendarConfigModal.ts', /moment\.tz\.zone\(docTz\)/],
];
for (const [file, pattern] of behaviours) {
  const text = read(path.join(overlay, file));
  assert.ok(pattern.test(text), `behaviour missing from ${file}: ${pattern}`);
}
console.log(`Persian release checks passed: ${widgets.length} unique local widgets, all source branches recorded.`);
