const {assert} = require('chai');
const mw = require('mocha-webdriver');

const HOST = `http://localhost:${process.env.GRIST_PORT || 8585}`;

describe('Smoke', function () {
  this.timeout(60_000);

  it('reaches the home page', async function () {
    await mw.driver.get(HOST + '/');
    await mw.driver.wait(async () => /Grist/.test(await mw.driver.getTitle()), 30_000);
  });

  it('uses Persian, RTL and the bundled Vazirmatn font in the desktop window', async function () {
    await mw.driver.wait(async () => (await mw.driver.executeScript(
      () => document.documentElement.lang === 'fa' && document.documentElement.dir === 'rtl'
    )), 30_000);
    const font = await mw.driver.executeAsyncScript(async function (cb) {
      try {
        await document.fonts.load('16px \"Vazirmatn\"', 'سلام');
        cb({available: document.fonts.check('16px \"Vazirmatn\"', 'سلام'),
          family: getComputedStyle(document.body).fontFamily});
      } catch (e) { cb({error: String(e)}); }
    });
    assert.isTrue(font.available, JSON.stringify(font));
    assert.include(font.family, 'Vazirmatn');
  });

  it('respects an explicit English language preference and returns to the Persian default', async function () {
    await mw.driver.manage().addCookie({name: 'grist_user_locale', value: 'en', path: '/'});
    await mw.driver.navigate().refresh();
    await mw.driver.wait(async () => await mw.driver.executeScript(
      () => document.documentElement.lang === 'en' && document.documentElement.dir === 'ltr'
    ), 30_000);
    await mw.driver.manage().deleteCookie('grist_user_locale');
    await mw.driver.navigate().refresh();
    await mw.driver.wait(async () => await mw.driver.executeScript(
      () => document.documentElement.lang === 'fa' && document.documentElement.dir === 'rtl'
    ), 30_000);
  });

  it('serves the bundled widget gallery without contacting GitHub', async function () {
    const result = await mw.driver.executeAsyncScript(async function (cb) {
      try {
        const r = await fetch('/api/widgets', {credentials: 'include'});
        cb({status: r.status, body: await r.text()});
      } catch (e) { cb({error: String(e)}); }
    });
    assert.equal(result.status, 200, JSON.stringify(result));
    const widgets = JSON.parse(result.body);
    assert.lengthOf(widgets, 40);
    assert.equal(new Set(widgets.map(w => w.widgetId)).size, 40);
    const fetch = require('node-fetch');
    for (const id of ['@grist-widgets/mail-merge/v0', '@grist-widgets/map/v0',
      '@gristlabs/widget-chart', '@grist-widgets/gantt/v0']) {
      const widget = widgets.find(w => w.widgetId === id);
      assert.exists(widget, id);
      const url = new URL(widget.url, HOST);
      assert.equal(url.hostname, 'localhost');
      const response = await fetch(url.href);
      assert.equal(response.status, 200, url.href);
      assert.include(await response.text(), '<html');
    }
  });

  it('exposes the Grist API to anonymous sessions', async function () {
    const result = await mw.driver.executeAsyncScript(async function (cb) {
      try {
        const r = await fetch('/api/session/access/active', {credentials: 'include'});
        cb({status: r.status, body: await r.text()});
      } catch (e) { cb({error: String(e)}); }
    });
    assert.equal(result.status, 200, `got: ${JSON.stringify(result)}`);
    assert.equal(JSON.parse(result.body).user.email, 'anon@getgrist.com');
  });
});
