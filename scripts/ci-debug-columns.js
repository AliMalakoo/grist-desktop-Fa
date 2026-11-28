// TEMPORARY: log the selection and the Creator panel that follows it.
const fs = require('fs');
const path = 'core/_build/test/nbrowser/gristUtils.js';
let s = fs.readFileSync(path, 'utf8');

const fromPanel = `        await driver.find(".test-right-tab-field").click();
        await waitForAsyncContent();
    }
    gristUtils.openColumnPanel = openColumnPanel;`;
const toPanel = `        await driver.find(".test-right-tab-field").click();
        await waitForAsyncContent();
        try {
            const sel = await driver.findAll('.active_section .column_name.selected', e => e.getText());
            const type = await driver.find('.test-fbuilder-type-select').getText();
            const data = await driver.findAll('.test-field-set-data', e => e.isDisplayed());
            const wrap = await driver.findAll('.test-tb-wrap-text', e => e.isDisplayed());
            const align = await driver.findAll('.test-alignment-select .test-select-button', e => e.getText());
            const alignCls = await driver.findAll('.test-alignment-select .test-select-button', e => e.getAttribute('class'));
            console.log('DEBUG-PANEL', JSON.stringify({sel, type, data: data.length, wrap: wrap.length, align, alignCls}));
        } catch (e) { console.log('DEBUG-PANEL-ERR', e.message); }
    }
    gristUtils.openColumnPanel = openColumnPanel;`;
if (!s.includes(fromPanel)) { throw new Error('panel pattern not found'); }
s = s.replace(fromPanel, toPanel);

const fromSel = `        await driver.mouseUp();
    }
    gristUtils.selectColumnRange`;
const toSel = `        await driver.mouseUp();
        try {
            const sel = await driver.findAll('.active_section .column_name.selected', e => e.getText());
            console.log('DEBUG-SEL', col1, col2, JSON.stringify({sel}));
        } catch (e) { console.log('DEBUG-SEL-ERR', e.message); }
    }
    gristUtils.selectColumnRange`;
if (!s.includes(fromSel)) { throw new Error('selection pattern not found'); }
s = s.replace(fromSel, toSel);
fs.writeFileSync(path, s);
console.log('debug instrumentation added');
