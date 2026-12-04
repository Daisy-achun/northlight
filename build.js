// concatenates src/*.js (in name order) into template.html: dist/index.html is the whole game in one file, no dependencies
const fs = require('fs'), path = require('path');
const root = __dirname, srcDir = path.join(root, 'src');
const files = fs.readdirSync(srcDir).filter(f => f.endsWith('.js')).sort();
let js = '';
for (const f of files) js += '\n// ===== ' + f + ' =====\n' + fs.readFileSync(path.join(srcDir, f), 'utf8');
const tpl = fs.readFileSync(path.join(root, 'template.html'), 'utf8');
if (!tpl.includes('/*__JS__*/')) throw new Error('template.html: no /*__JS__*/ marker');
const out = tpl.replace('/*__JS__*/', () => js);
fs.mkdirSync(path.join(root, 'dist'), { recursive: true });
fs.writeFileSync(path.join(root, 'dist', 'index.html'), out);
// the same page as a fragment, for hosts that wrap it in their own document
const frag = out.replace(/<!doctype html>\s*/i, '').replace(/<\/?(html|head|body)[^>]*>\s*/gi, '').replace(/<meta (charset|name="viewport")[^>]*>\s*/gi, '');
fs.writeFileSync(path.join(root, 'dist', 'northlight.html'), frag);
console.log('built dist/index.html', (out.length / 1024).toFixed(1) + ' KB from', files.length, 'files');
