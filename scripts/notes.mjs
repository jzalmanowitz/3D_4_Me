// Prints the changelog section for one version, for the GitHub release. Usage: node scripts/notes.mjs 1.6.1
import fs from 'node:fs';
const version = (process.argv[2] ?? '').replace(/^v/, ''), part = fs.readFileSync(new URL('../CHANGELOG.md', import.meta.url), 'utf8').split(/^## /m).slice(1).find(s => s.split(/\s/)[0] === version);
if (!part) { console.error(`CHANGELOG.md has no section for "${version}"`); process.exit(1); }
console.log(`${part.slice(part.indexOf('\n')).trim()}\n\n**To update:** follow the [steps in the README](https://github.com/jzalmanowitz/3D_4_Me#run-it). Your designs stay where they are.\n\nDocker image: \`ghcr.io/jzalmanowitz/3d_4_me:${version}\``);
