// Copies pdf.js's character maps and standard fonts (Apache-2.0, shipped inside pdfjs-dist) into public/pdfjs/,
// so the in-app viewer can render CJK text in the approval drawing. Runs before `npm run dev` / `npm run build`;
// skips the copy when public/pdfjs already matches the installed pdfjs-dist version.
import { cpSync, existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'node_modules', 'pdfjs-dist');
const dst = join(root, 'public', 'pdfjs');
const version = JSON.parse(readFileSync(join(src, 'package.json'), 'utf8')).version;
const stamp = join(dst, 'VERSION');
if (existsSync(stamp) && readFileSync(stamp, 'utf8').trim() === version) {
  console.log(`[pdfjs-assets] public/pdfjs up to date (pdfjs-dist ${version})`);
} else {
  mkdirSync(dst, { recursive: true });
  for (const dir of ['cmaps', 'standard_fonts']) cpSync(join(src, dir), join(dst, dir), { recursive: true });
  cpSync(join(src, 'LICENSE'), join(dst, 'LICENSE'));
  writeFileSync(stamp, version + '\n');
  console.log(`[pdfjs-assets] copied cmaps + standard_fonts from pdfjs-dist ${version}`);
}
