// TEMPORARY: log what a column drag actually selects, using the Node-side helpers only.
const fs = require('fs');
const path = 'core/_build/test/nbrowser/gristUtils.js';
let s = fs.readFileSync(path, 'utf8');
const from = `        await driver.mouseUp();
    }
    gristUtils.selectColumnRange`;
const to = `        await driver.mouseUp();
        try {
            const sel = await driver.findAll('.active_section .column_name.selected', e => e.getText());
            const all = await driver.findAll('.active_section .column_name', e => e.getText());
            const r1 = await getColumnHeader({ col: col1 }).rect();
            const r2 = await getColumnHeader({ col: col2 }).rect();
            const pane = await driver.find('.grid_view_data').rect();
            const corner = await driver.find('.gridview_data_corner_overlay').rect();
            const dir = await driver.executeScript('return document.documentElement.dir').catch(e => 'ERR ' + e.message);
            console.log('DEBUG-SEL', col1, col2, JSON.stringify({sel, all, r1, r2, pane, corner, dir}));
        } catch (e) { console.log('DEBUG-SEL-ERR', e.message); }
    }
    gristUtils.selectColumnRange`;
if (!s.includes(from)) { throw new Error('pattern not found'); }
fs.writeFileSync(path, s.replace(from, to));
console.log('debug instrumentation added');
