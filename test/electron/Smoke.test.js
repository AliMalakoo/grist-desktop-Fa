const {assert} = require('chai');
const mw = require('mocha-webdriver');

const HOST = `http://localhost:${process.env.GRIST_PORT || 8585}`;

describe('Smoke', function () {
  this.timeout(60_000);

  it('reaches the home page', async function () {
    await mw.driver.get(HOST + '/');
    await mw.driver.wait(async () => /Grist/.test(await mw.driver.getTitle()), 30_000);
  });

  it('defaults the installed desktop UI to Persian and right-to-left', async function () {
    const state = await mw.driver.wait(async () => {
      const current = await mw.driver.executeScript(() => ({
        desktopDefault: window.gristDesktopDefaultLocale || null,
        lang: document.documentElement.getAttribute('lang'),
        dir: document.documentElement.getAttribute('dir'),
        calendar: document.documentElement.getAttribute('data-calendar'),
        text: document.body?.innerText || '',
      }));
      return current.desktopDefault === 'fa' &&
        /^fa(?:-|$)/i.test(current.lang || '') &&
        current.dir === 'rtl' && current.calendar === 'jalali' &&
        /[\u0600-\u06FF]/.test(current.text) ? current : false;
    }, 30_000, 'installed app did not render Persian UI with RTL and the Jalali calendar');

    assert.equal(state.desktopDefault, 'fa');
    assert.match(state.lang, /^fa(?:-|$)/i);
    assert.equal(state.dir, 'rtl');
    assert.equal(state.calendar, 'jalali');
    assert.match(state.text, /[\u0600-\u06FF]/, 'the visible app text should include Persian script');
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
