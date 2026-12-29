// The phone apps are built from www/: a copy of the reader page, its dictionary and the PDF
// reader, made fresh before each sync.
import { cpSync, mkdirSync, rmSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const www = new URL('www/', root);
rmSync(www, { recursive: true, force: true });
mkdirSync(www);
cpSync(new URL('index.html', root), new URL('index.html', www));
for (const dir of ['dictionary/', 'pdfjs/']) cpSync(new URL(dir, root), new URL(dir, www), { recursive: true });
console.log('Copied index.html, dictionary/ and pdfjs/ to www/');
