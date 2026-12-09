// Bundles the game into a single self-contained HTML file (three.js included).
import * as esbuild from 'esbuild';
import fs from 'fs';

const res = await esbuild.build({
  entryPoints: ['js/main.js'],
  bundle: true, format: 'esm', minify: true, write: false, target: 'es2020',
  alias: { 'three/addons': './node_modules/three/examples/jsm' },
  legalComments: 'none',
  loader: { '.glb': 'binary' },   // Blender models travel inside the page
});
let js = res.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const tpl = fs.readFileSync('index.template.html', 'utf8');
const icon = fs.existsSync('../icon-192.png') ? `<link rel="icon" type="image/png" href="data:image/png;base64,${fs.readFileSync('../icon-192.png').toString('base64')}">` : '';
const body = tpl.replace('<!--ICON-->', () => icon).replace('<!--SCRIPT-->', () => '<script type="module">\n' + js + '\n</script>');
fs.mkdirSync('dist', { recursive: true });
// artifact version (skeleton added by host)
fs.writeFileSync('dist/artifact.html', '<meta name="claude:viewport-fit-sides" content="cover">\n' + body);
// standalone version
const split = body.indexOf('<div id="app">');
const head = body.slice(0, split), rest = body.slice(split);
const full = `<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, user-scalable=no">\n<link rel="manifest" href="./manifest.webmanifest">\n<link rel="apple-touch-icon" href="./apple-touch-icon.png">\n${head}\n</head>\n<body>\n${rest}\n</body>\n</html>\n`;
fs.writeFileSync('dist/index.html', full);
// the online-play library is only fetched when someone presses Play online
fs.copyFileSync('node_modules/playroomkit/multiplayer.full.umd.js', '../playroom.js');
fs.copyFileSync('dist/index.html', '../index.html');
// a short fingerprint of this build; the site adds it to the game's address so updates are never hidden by a cached copy
const { createHash } = await import('node:crypto');
const v = createHash('sha256').update(full).digest('hex').slice(0, 10);
fs.writeFileSync('../version.json', JSON.stringify({ v }) + '\n');
console.log('built', (full.length / 1024).toFixed(0) + 'KB');
