// 묶는 법: 이 폴더에서 npm ci 한 뒤 npm run build → web/sarangbang/app.js
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
const here = (p) => fileURLToPath(new URL(p, import.meta.url));
await build({ entryPoints: [here('entry.js')], bundle: true, minify: true, format: 'iife', charset: 'utf8', legalComments: 'eof', outfile: here('../web/sarangbang/app.js') });
