// npm run build → dist/metalmadness.html (single file, core + client inlined; opens by double-click)
import { build } from 'esbuild';
import { copyFile, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
const { outputFiles } = await build({ entryPoints: ['client/main.js'], bundle: true, format: 'iife', minify: true, write: false });
const imgs = {};
for (const file of await readdir('client/img')) {
  const match = file.match(/^(.*)\.(png|webp|jpg|gif)$/);
  if (!match) continue;
  const [, name, format] = match;
  const data = await readFile('client/img/' + file);
  imgs[format === 'png' ? name : file] = `data:image/${format === 'jpg' ? 'jpeg' : format};base64,${data.toString('base64')}`;
}
const html = (await readFile('client/index.html', 'utf8')).replace('<script type="module" src="main.js"></script>', () => `<script>globalThis.__IMG=${JSON.stringify(imgs)}</script><script>${outputFiles[0].text}</script>`);
await mkdir('dist', { recursive: true });
await copyFile('client/mech-builder.html', 'dist/mech-builder.html');
await writeFile('dist/metalmadness.html', html);
console.log('dist/metalmadness.html', (html.length / 1024).toFixed(0) + ' KB');
