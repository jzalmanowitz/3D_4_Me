// Collects the licences of everything shipped in the web page into public/licenses.txt.
import fs from 'node:fs';
const deps = Object.keys(JSON.parse(fs.readFileSync('package.json')).dependencies).sort();
fs.writeFileSync('public/licenses.txt', deps.map(d => { const p = `node_modules/${d}`, j = JSON.parse(fs.readFileSync(`${p}/package.json`)), f = fs.readdirSync(p).find(x => /^licen[sc]e/i.test(x)); if (!f) throw new Error(`No licence file for ${d}`); return `${d} ${j.version} (${j.license})\n\n${fs.readFileSync(`${p}/${f}`, 'utf8').trim()}\n`; }).join(`\n${'='.repeat(78)}\n\n`));
