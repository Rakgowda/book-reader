// The phone apps are built from www/: a copy of the reader page, its list of free books, its dictionary, the PDF reader
// and the voice, translation and AI code, made fresh before each sync.
import { cpSync, mkdirSync, rmSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const www = new URL('www/', root);
rmSync(www, { recursive: true, force: true });
mkdirSync(www);
cpSync(new URL('index.html', root), new URL('index.html', www));
for (const dir of ['ai/', 'books/', 'dictionary/', 'pdfjs/', 'speech/', 'translate/']) cpSync(new URL(dir, root), new URL(dir, www), { recursive: true });
console.log('Copied index.html, ai/, books/, dictionary/, pdfjs/, speech/ and translate/ to www/');
