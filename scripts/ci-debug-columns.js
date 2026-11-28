// TEMPORARY: log what a column drag actually selects, straight from the compiled test helpers.
const fs = require('fs');
const path = 'core/_build/test/nbrowser/gristUtils.js';
let s = fs.readFileSync(path, 'utf8');
const from = `        await driver.mouseUp();
    }
    gristUtils.selectColumnRange`;
const to = `        await driver.mouseUp();
        try {
            const info = await driver.executeScript(\`(() => {
              const p = document.querySelector('.grid_view_data');
              const c = document.querySelector('.gridview_data_corner_overlay');
              const r = p && p.getBoundingClientRect(), cr = c && c.getBoundingClientRect();
              const headers = [...document.querySelectorAll('.active_section .column_name')]
                .map(e => ({text: e.textContent.trim().slice(0, 20), cls: e.className,
                            left: Math.round(e.getBoundingClientRect().left)}));
              return JSON.stringify({dir: document.documentElement.dir,
                paneLeft: r && Math.round(r.left), paneRight: r && Math.round(r.right),
                cornerLeft: cr && Math.round(cr.left), cornerRight: cr && Math.round(cr.right),
                selected: document.querySelectorAll('.active_section .column_name.selected').length,
                headers});
            })()\`);
            console.log('DEBUG-SEL', col1, col2, info);
        } catch (e) { console.log('DEBUG-SEL-ERR', e.message); }
    }
    gristUtils.selectColumnRange`;
if (!s.includes(from)) { throw new Error('pattern not found'); }
fs.writeFileSync(path, s.replace(from, to));
console.log('debug instrumentation added');
