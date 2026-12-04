#!/usr/bin/env node
'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const FILES_MANIFEST = path.join(ROOT, 'patches', 'grist-core-fa-v1.7.23.files.txt');
const HASH_MANIFEST = path.join(ROOT, 'patches', 'grist-core-fa-v1.7.23.sha256');

function fail(message) {
  console.error(`Windows package verification failed: ${message}`);
  process.exit(1);
}

function loadAsar() {
  for (const base of [ROOT, path.join(ROOT, 'ext')]) {
    try {
      return require(require.resolve('@electron/asar', { paths: [base] }));
    } catch (_error) {
      // The workspace may hoist this electron-builder dependency at either level.
    }
  }
  fail('cannot load @electron/asar, which is required to inspect the built app archive');
}

function loadExpectedFiles() {
  if (!fs.existsSync(FILES_MANIFEST) || !fs.existsSync(HASH_MANIFEST)) {
    fail('the merged overlay file/hash manifests are missing');
  }
  const files = fs.readFileSync(FILES_MANIFEST, 'utf8')
    .split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const expected = new Map();
  for (const line of fs.readFileSync(HASH_MANIFEST, 'utf8').split(/\r?\n/)) {
    if (!line) { continue; }
    const match = /^([0-9a-f]{64})  (.+)$/.exec(line);
    if (!match) { fail(`malformed hash entry: ${line}`); }
    if (expected.has(match[2])) { fail(`duplicate hash entry for ${match[2]}`); }
    expected.set(match[2], match[1]);
  }
  if (new Set(files).size !== files.length || files.length !== expected.size ||
      files.some(file => !expected.has(file)) || [...expected.keys()].some(file => !files.includes(file))) {
    fail('the path list and SHA-256 manifest do not cover the same unique set of files');
  }
  return expected;
}

function sha256(data) {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function normalizeArchivePath(value) {
  return `/${value.replace(/\\/g, '/').replace(/^\/+/, '')}`;
}

function archiveFilePath(relativePath) {
  // @electron/asar's extractFile expects a path relative to the archive root (without a leading slash).
  return path.join('core', ...relativePath.split('/'));
}

function isPluginBuildOrDocumentationFile(relativePath) {
  if (!relativePath.startsWith('plugins/')) { return false; }
  const base = path.posix.basename(relativePath);
  return relativePath.endsWith('.map') || relativePath.endsWith('.ts') ||
    base === '.gitignore' || base === '.gitattributes' || base === 'icons.sh' ||
    base === 'yarn.lock' || base === 'pnpm-lock.yaml' ||
    base === 'package.json' || base.startsWith('tsconfig') && base.endsWith('.json') ||
    /^(CHANGELOG|README)\.md$/i.test(base);
}

function pluginBuildOrDocumentationPath(archivePath) {
  const prefix = '/core/plugins/';
  if (!archivePath.startsWith(prefix)) { return false; }
  return isPluginBuildOrDocumentationFile(archivePath.slice('/core/'.length));
}

function checkSourceHash(data, relativePath, expectedHashes) {
  const expected = expectedHashes.get(relativePath);
  const actual = sha256(data);
  if (actual !== expected) {
    fail(`installed runtime bytes for ${relativePath} differ from the merged overlay (expected ${expected}, got ${actual})`);
  }
}

function assertArchiveFile(asar, archivePath, label, archivePaths) {
  const key = normalizeArchivePath(archivePath);
  if (!archivePaths.has(key)) {
    fail(`${label} is missing from app.asar: ${key}`);
  }
  try {
    return asar.extractFile(archiveFile, archivePath);
  } catch (error) {
    fail(`could not read ${key} from app.asar: ${error.message}`);
  }
}

function assertArchiveContains(asar, archivePath, label, archivePaths, requiredText) {
  const data = assertArchiveFile(asar, archivePath, label, archivePaths);
  const text = data.toString('utf8');
  for (const expected of requiredText) {
    if (!text.includes(expected)) {
      fail(`${label} in app.asar does not contain ${JSON.stringify(expected)}`);
    }
  }
  return text;
}

function assertRequireOrder(source, archivePath, firstModule, secondModule) {
  const first = new RegExp(`require\\([\\"'](?:[^\\"']*\\/)?${firstModule}[\\"']\\)`);
  const second = new RegExp(`require\\([\\"']${secondModule}[\\"']\\)`);
  const firstIndex = source.search(first);
  const secondIndex = source.search(second);
  if (firstIndex < 0 || secondIndex < 0 || firstIndex >= secondIndex) {
    fail(`${archivePath} must require ${firstModule} before ${secondModule}`);
  }
}

const appRoot = process.argv[2] ? path.resolve(process.argv[2]) : null;
const CORE = process.argv[3] ? path.resolve(process.argv[3]) : path.join(ROOT, 'core');
if (!appRoot) {
  console.error('Usage: node scripts/verify-fa-windows-package.js <installed-app-directory> [core-source-directory]');
  process.exit(2);
}
const resources = path.join(appRoot, 'resources');
const archiveFile = path.join(resources, 'app.asar');
const unpackedRoot = path.join(resources, 'app.asar.unpacked');
if (!fs.statSync(appRoot, { throwIfNoEntry: false })?.isDirectory()) {
  fail(`application directory does not exist: ${appRoot}`);
}
if (!fs.statSync(archiveFile, { throwIfNoEntry: false })?.isFile()) {
  fail(`installed app archive does not exist: ${archiveFile}`);
}

const asar = loadAsar();
const expectedHashes = loadExpectedFiles();
const archivePaths = new Set(asar.listPackage(archiveFile).map(normalizeArchivePath));
let directChecks = 0;
let compiledChecks = 0;
let excludedChecks = 0;
const cssSources = [];

for (const [relativePath] of expectedHashes) {
  if (relativePath.startsWith('plugins/')) {
    if (isPluginBuildOrDocumentationFile(relativePath)) {
      const packagedPath = normalizeArchivePath(`/core/${relativePath}`);
      const unpackedFile = path.join(unpackedRoot, 'core', ...relativePath.split('/'));
      if (archivePaths.has(packagedPath) || fs.existsSync(unpackedFile)) {
        fail(`repository build/documentation file was packaged: ${relativePath}`);
      }
      excludedChecks += 1;
      continue;
    }
    const packagedPath = normalizeArchivePath(`/core/${relativePath}`);
    const target = path.join(unpackedRoot, 'core', ...relativePath.split('/'));
    if (!archivePaths.has(packagedPath) || !fs.statSync(target, { throwIfNoEntry: false })?.isFile()) {
      fail(`runtime widget asset is missing from the installed app: ${relativePath}`);
    }
    checkSourceHash(fs.readFileSync(target), relativePath, expectedHashes);
    directChecks += 1;
    continue;
  }

  if (relativePath.startsWith('sandbox/')) {
    const base = path.posix.basename(relativePath);
    if (base.startsWith('test_') && base.endsWith('.py')) {
      const packagedPath = normalizeArchivePath(`/core/${relativePath}`);
      if (archivePaths.has(packagedPath) || fs.existsSync(path.join(unpackedRoot, 'core', ...relativePath.split('/')))) {
        fail(`overlay test fixture was packaged as runtime Python: ${relativePath}`);
      }
      excludedChecks += 1;
      continue;
    }
    const target = path.join(unpackedRoot, 'core', ...relativePath.split('/'));
    if (!fs.statSync(target, { throwIfNoEntry: false })?.isFile()) {
      fail(`runtime Python overlay file is missing from the installed app: ${relativePath}`);
    }
    checkSourceHash(fs.readFileSync(target), relativePath, expectedHashes);
    directChecks += 1;
    continue;
  }

  if (relativePath.startsWith('assets/') || relativePath.startsWith('static/')) {
    const packaged = assertArchiveFile(asar, archiveFilePath(relativePath), relativePath, archivePaths);
    checkSourceHash(packaged, relativePath, expectedHashes);
    directChecks += 1;
    continue;
  }

  if (relativePath.startsWith('app/')) {
    if (relativePath.endsWith('.css')) {
      cssSources.push(relativePath);
      continue;
    }
    if (!/\.(?:tsx?|jsx?)$/.test(relativePath)) {
      fail(`no packaged-output mapping is defined for overlay source ${relativePath}`);
    }
    const compiled = relativePath.replace(/\.(?:tsx?|jsx?)$/, '.js');
    assertArchiveFile(asar, archiveFilePath(`_build/${compiled}`), relativePath, archivePaths);
    compiledChecks += 1;
    continue;
  }

  if (relativePath.startsWith('test/') || relativePath.startsWith('buildtools/') ||
      relativePath.startsWith('stubs/') || relativePath === '.gitignore') {
    const packagedPath = normalizeArchivePath(`/core/${relativePath}`);
    if (archivePaths.has(packagedPath)) {
      fail(`source test/build/ignore file was packaged as a runtime asset: ${relativePath}`);
    }
    excludedChecks += 1;
    continue;
  }

  fail(`unrecognized overlay runtime path: ${relativePath}`);
}

// Verify the Persian desktop defaults are not merely present in source: the actual packaged
// Electron main process must load them, expose the renderer default, and ship the matching
// locale-selection and typography hooks.
const desktopMainPath = archiveFilePath('_build/ext/app/electron/main.js');
const desktopMain = assertArchiveContains(asar, desktopMainPath, 'desktop main process', archivePaths,
  ['earlyDefaults']);
assertRequireOrder(desktopMain, desktopMainPath, 'earlyDefaults', 'electron');
assertArchiveContains(asar, archiveFilePath('_build/ext/app/electron/earlyDefaults.js'), 'desktop defaults', archivePaths,
  ['GRIST_DEFAULT_LOCALE', 'fa-IR', 'GRIST_DESKTOP_USE_UPDATE', 'accept-lang', 'lang']);
assertArchiveContains(asar, archiveFilePath('_build/ext/app/electron/preload.js'), 'desktop preload', archivePaths,
  ['gristDesktopDefaultLocale', 'fa']);
assertArchiveContains(asar, archiveFilePath('_build/ext/app/electron/config.js'), 'desktop configuration', archivePaths,
  ['GRIST_DEFAULT_LOCALE', 'fa-IR', 'GRIST_WIDGET_LIST_URL']);
assertArchiveContains(asar, archiveFilePath('_build/app/client/lib/localization.js'), 'client locale selection', archivePaths,
  ['gristDesktopDefaultLocale']);
assertArchiveContains(asar, archiveFilePath('_build/app/common/themes/Base.js'), 'base theme fonts', archivePaths,
  ['Vazirmatn']);
assertArchiveContains(asar, archiveFilePath('_build/ext/app/electron/AppMenu.js'), 'native application menu', archivePaths,
  ['پرونده', 'راهنما']);

// Verify the actual JS/CSS bundles in app.asar are byte-identical to the build products produced
// from the already hash-checked Core tree. This covers client TypeScript/CSS transformed by webpack.
const coreStatic = path.join(CORE, 'static');
const builtBundles = fs.readdirSync(coreStatic)
  .filter(name => name.endsWith('.bundle.js') || name === 'bundle.css')
  .sort();
if (!builtBundles.some(name => name.endsWith('.bundle.js')) || !builtBundles.includes('bundle.css')) {
  fail('the build did not produce the expected client JavaScript/CSS bundles');
}
const extractedCss = assertArchiveFile(asar, archiveFilePath('static/bundle.css'), 'client CSS bundle', archivePaths);
for (const relativePath of cssSources) {
  const source = fs.readFileSync(path.join(CORE, ...relativePath.split('/')));
  if (!extractedCss.includes(source)) {
    fail(`compiled CSS bundle does not contain the overlay stylesheet ${relativePath}`);
  }
}
for (const name of builtBundles) {
  const expected = fs.readFileSync(path.join(coreStatic, name));
  const packaged = assertArchiveFile(asar, archiveFilePath(`static/${name}`), `client bundle ${name}`, archivePaths);
  if (!packaged.equals(expected)) {
    fail(`packaged bundle differs from the freshly built output: static/${name}`);
  }
}

// The build converts the source locale catalogs into the files actually fetched by Grist's UI.
const localeDir = path.join(coreStatic, 'locales');
for (const name of ['fa.client.json', 'fa.server.json']) {
  const sourceFile = path.join(localeDir, name);
  if (!fs.statSync(sourceFile, { throwIfNoEntry: false })?.isFile()) {
    fail(`the build did not emit the Persian runtime catalog ${name}`);
  }
  const packaged = assertArchiveFile(asar, archiveFilePath(`static/locales/${name}`), name, archivePaths);
  if (!packaged.equals(fs.readFileSync(sourceFile))) {
    fail(`packaged Persian runtime catalog differs from the freshly built output: ${name}`);
  }
}

// Electron's file filters must keep repository tests and plugin development notes/tools out of
// the installed executable while retaining legal notices and runtime manifests/assets.
for (const archivePath of archivePaths) {
  if (archivePath.startsWith('/core/test/') || archivePath.startsWith('/core/buildtools/')) {
    fail(`repository test/build tooling was bundled into the app: ${archivePath}`);
  }
  if (pluginBuildOrDocumentationPath(archivePath)) {
    fail(`plugin documentation/build tooling was bundled into the app: ${archivePath}`);
  }
}

console.log(
  `Verified installed Windows app at ${appRoot}: ` +
  `${directChecks} overlay runtime files match SHA-256, ` +
  `Persian runtime defaults, locale/theme hooks, and native menus are verified, ` +
  `${compiledChecks} overlay application modules are present, ` +
  `${cssSources.length} overlay stylesheets are in the packaged CSS bundle, ` +
  `${builtBundles.length} built client bundles match byte-for-byte, ` +
  `${excludedChecks} tests/docs/build-only files are excluded.`
);
