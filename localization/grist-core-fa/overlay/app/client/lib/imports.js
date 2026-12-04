/**
 *
 * Dynamic imports from js work fine with webpack; from typescript we need to upgrade
 * our "module" setting, which has a lot of knock-on effects.  To work around that for
 * the moment, importing can be done from this js file.
 *
 */
/* global document */

exports.loadAccountPage = () => import("app/client/ui/AccountPage" /* webpackChunkName: "AccountPage" */);
exports.loadActivationPage = () => import("app/client/ui/ActivationPage" /* webpackChunkName: "ActivationPage" */);
exports.loadAirtableImportUI = () => import("app/client/lib/imports/airtable/AirtableImportUI" /* webpackChunkName: "AirtableImport" */);
exports.loadAuditLogsPage = () => import("app/client/ui/AuditLogsPage" /* webpackChunkName: "AuditLogsPage" */);
exports.loadBillingPage = () => import("app/client/ui/BillingPage" /* webpackChunkName: "BillingModule" */);
exports.loadBootPage = () => import("app/client/ui/BootPage" /* webpackChunkName: "BootPage" */);
exports.loadAdminPanel = () => import("app/client/ui/AdminPanel" /* webpackChunkName: "AdminPanel" */);
exports.loadGristDoc = () => import("app/client/components/GristDoc" /* webpackChunkName: "GristDoc" */);
// When importing this way, the module is under the "default" member, not sure why (maybe
// esbuild-loader's doing).
exports.loadAce = () => import("ace-builds")
  .then(async (m) => {
    await Promise.all([
      import("ace-builds/src-noconflict/ext-static_highlight"),
      import("ace-builds/src-noconflict/mode-python"),
      import("ace-builds/src-noconflict/theme-chrome"),
      import("ace-builds/src-noconflict/theme-dracula"),
    ]);

    return m.default;
  });
exports.loadEmojiPicker = () => import("app/client/ui/EmojiPicker" /* webpackChunkName: "emojipicker" */);
// Resolves to the KaTeX-based marked extension, including mhchem extension and KaTeX stylesheets.
exports.loadMarkedKatex = () => Promise.all([
  import("marked-katex-extension" /* webpackChunkName: "katex" */),
  import("katex/contrib/mhchem" /* webpackChunkName: "katex" */),
  // The stylesheet only dresses the math up: without it a formula still renders, in plain fonts.
  // So a failure to fetch it must not reject this promise -- rejecting turns every comment save
  // and every Markdown cell into an "Unexpected error" toast ("Failed to load
  // katex/katex.min.css") for something that is cosmetic. static/katex is a symlink into
  // node_modules, which not every packaged tree keeps, so the real-file copy that build.sh makes
  // is tried as well.
  loadCssFirstAvailable(["katex/katex.min.css", "katex-dist/katex.min.css"]),
]).then(([m]) => m.default);
exports.loadMomentTimezone = () => import("moment-timezone").then(m => m.default);
exports.loadPlotly = () => import("plotly.js-basic-dist" /* webpackChunkName: "plotly" */);
// Toast UI Calendar, used by the native CalendarView. Its stylesheet is served from static/ (a
// symlink into node_modules, as swagger-ui.css is) and loaded as a <link>, so it stays out of the
// bundle. The whole loader is memoized so concurrent mounts share the same in-flight promise (no
// double <link>, no race).
let _toastUICalendarPromise = null;
exports.loadToastUICalendar = () => {
  if (!_toastUICalendarPromise) {
    _toastUICalendarPromise = Promise.all([
      import("@toast-ui/calendar" /* webpackChunkName: "toastui-calendar" */),
      // Same reasoning as for KaTeX above: the stylesheet is not worth failing the whole widget
      // over, and there is a real-file copy to fall back on.
      loadCssFirstAvailable(["toastui-calendar.min.css", "toastui-calendar-dist.min.css"]),
    ]).then(([mod]) => ({Calendar: mod.default, TZDate: mod.TZDate}));
    // If loading fails (offline, chunk error), drop the memo so a later mount can retry instead of
    // being stuck with the rejected promise forever.
    _toastUICalendarPromise.catch(() => { _toastUICalendarPromise = null; });
  }
  return _toastUICalendarPromise;
};
exports.loadSearch = () => import("app/client/ui2018/search" /* webpackChunkName: "search" */);
exports.loadUserManager = () => import("app/client/ui/UserManager" /* webpackChunkName: "usermanager" */);
exports.loadViewPane = () => import("app/client/components/ViewPane" /* webpackChunkName: "viewpane" */);

// Adds a stylesheet from static/ once, and resolves when the browser has applied it. Reusing an
// existing <link> matters because a failed load leaves no memo to stop a second attempt.
function loadCss(fileName) {
  return new Promise((resolve, reject) => {
    const existing = document.querySelector(`link[data-grist-css="${fileName}"]`);
    if (existing) { return resolve(); }
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = fileName;
    link.dataset.gristCss = fileName;
    link.onload = () => resolve();
    link.onerror = () => {
      // Drop the failed <link>: leaving it in place would make every later attempt find it by its
      // data-grist-css marker and report success for a stylesheet that never loaded.
      link.remove();
      reject(new Error(`Failed to load ${fileName}`));
    };
    document.head.appendChild(link);
  });
}

/**
 * Loads the first stylesheet of the list that the server actually has, and resolves either way.
 *
 * These are the stylesheets Grist serves out of static/ as symlinks into node_modules (KaTeX's,
 * the calendar's). A tree that lost its symlinks -- a ZIP download, a copy that did not keep
 * links -- has nothing to serve there, and the caller would otherwise fail for want of cosmetics:
 * an unstyled formula or calendar is a far better outcome than an "Unexpected error" toast on
 * every save. Hence the warnings rather than a rejection, and hence build.sh also writes real
 * copies of these files into static/ (the "-dist" names) for this function to fall back on.
 */
async function loadCssFirstAvailable(fileNames) {
  for (const fileName of fileNames) {
    try {
      return await loadCss(fileName);
    } catch (err) {
      console.warn(`Grist: ${err.message}`);
    }
  }
  return undefined;
}
