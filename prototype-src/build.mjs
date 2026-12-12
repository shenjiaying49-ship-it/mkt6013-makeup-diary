import { readFile, writeFile } from 'node:fs/promises';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

const source = fileURLToPath(new URL('./', import.meta.url));
const assets = process.argv[2] ? resolve(process.argv[2]) : resolve(source, '..');
const fallbackName = process.argv[3] || '娃娃脸_草模预览.png';
const output = await build({
  entryPoints: [resolve(source, 'app.js')],
  bundle: true,
  format: 'iife',
  minify: true,
  write: false,
  legalComments: 'inline',
  target: 'es2022',
});
const [template, glb, cosmetics, render, css, icons] = await Promise.all([
  readFile(resolve(source, 'view.html'), 'utf8'),
  readFile(resolve(assets, '娃娃脸_网页.glb')),
  readFile(resolve(assets, 'assets/cosmetics.glb')),
  readFile(resolve(assets, fallbackName)),
  readFile(resolve(source, 'studio.css'), 'utf8'),
  readFile(resolve(source, 'icons.svg'), 'utf8'),
]);
const image = '<script id="doll-preview" type="application/octet-stream">data:image/png;base64,' +
  render.toString('base64') + '</script>';
const page = template.replaceAll(' src="__DOLL_PNG__"', '')
  .replace('<script id="doll-data"', image + '\n<script id="doll-data"')
  .replace('__DOLL_GLB__', glb.toString('base64'))
  .replace('__PRODUCT_GLB__', cosmetics.toString('base64'))
  .replace('__STUDIO_CSS__', () => css)
  .replace('__STUDIO_ICONS__', () => icons)
  .replace('__APP_BUNDLE__', () => output.outputFiles[0].text);
await writeFile(resolve(assets, '三屏交互草图.html'), page);
console.log('HTML ready', Buffer.byteLength(page));
