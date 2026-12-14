// Concatenates src/*.js into dist/app.js; dist/index.html references it via <script src>
// (小红书小工具禁止内联脚本，必须外置 .js)
const fs = require('fs'), path = require('path');
const root = __dirname, srcDir = path.join(root, 'src');
const files = fs.readdirSync(srcDir).filter(f => f.endsWith('.js')).sort();
let js = '';
for (const f of files) js += '\n// ===== ' + f + ' =====\n' + fs.readFileSync(path.join(srcDir, f), 'utf8');
const tpl = fs.readFileSync(path.join(root, 'template.html'), 'utf8');
if (!tpl.includes('src="./app.js"')) throw new Error('template.html must reference ./app.js (no inline /*__JS__/)');
fs.mkdirSync(path.join(root, 'dist'), { recursive: true });
fs.writeFileSync(path.join(root, 'dist', 'app.js'), js);
fs.writeFileSync(path.join(root, 'dist', 'index.html'), tpl);
// Optional single-file snapshot for non-minitool hosts (still useful for demos)
const single = tpl.replace(
  /<script\s+src="\.\/app\.js"><\/script>/i,
  () => '<script>\n' + js + '\n</script>'
);
fs.writeFileSync(path.join(root, 'dist', 'northlight.html'), single);
console.log('built dist/index.html + dist/app.js', (js.length / 1024).toFixed(1) + ' KB from', files.length, 'files');
