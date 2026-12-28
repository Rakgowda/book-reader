// The phone apps are built from www/: a copy of the reader page, made fresh before each sync.
import { cpSync, mkdirSync, rmSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const www = new URL('www/', root);
rmSync(www, { recursive: true, force: true });
mkdirSync(www);
cpSync(new URL('index.html', root), new URL('index.html', www));
console.log('Copied index.html to www/');
