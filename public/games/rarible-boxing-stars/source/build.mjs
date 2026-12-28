// Bundles the game into one page (three.js included); pictures, models and sounds stay in ../assets.
import * as esbuild from 'esbuild';
import fs from 'fs';
import { createHash } from 'node:crypto';
const A = '../assets', h = createHash('sha256'); for (const f of fs.readdirSync(A, { recursive: true }).map(String).sort()) if (!/promo|game-card/.test(f) && fs.statSync(`${A}/${f}`).isFile()) h.update(f).update(fs.readFileSync(`${A}/${f}`)); const av = h.digest('hex').slice(0, 8);
const res = await esbuild.build({ entryPoints: ['js/main.js'], bundle: true, format: 'esm', minify: true, write: false, target: 'es2021', alias: { 'three/addons': './node_modules/three/examples/jsm' }, legalComments: 'none', define: { __V__: JSON.stringify(av) }, loader: { '.json': 'json' } });
const js = res.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const icon = fs.existsSync('../../dump-guys/icon-192.png') ? `<link rel="icon" type="image/png" href="data:image/png;base64,${fs.readFileSync('../../dump-guys/icon-192.png').toString('base64')}">` : '';
const body = fs.readFileSync('index.template.html', 'utf8').replace('/*STYLE*/', () => fs.readFileSync('style.css', 'utf8')).replace('<!--ICON-->', () => icon).replace('<!--SCRIPT-->', () => `<script type="module">\n${js}\n</script>`);
const cut = body.indexOf('<div id="app">'), full = `<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, user-scalable=no">\n${body.slice(0, cut)}\n</head>\n<body>\n${body.slice(cut)}\n</body>\n</html>\n`;
fs.writeFileSync('../index.html', full); const v = createHash('sha256').update(full).digest('hex').slice(0, 10); fs.writeFileSync('../version.json', JSON.stringify({ v }) + '\n'); console.log('built', (full.length / 1024).toFixed(0) + ' KB', v);
