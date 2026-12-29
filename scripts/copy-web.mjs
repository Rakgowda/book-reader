// The phone apps are built from www/: a copy of the reader page and its dictionary, made fresh
// before each sync.
import { cpSync, mkdirSync, rmSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const www = new URL('www/', root);
rmSync(www, { recursive: true, force: true });
mkdirSync(www);
cpSync(new URL('index.html', root), new URL('index.html', www));
cpSync(new URL('dictionary/', root), new URL('dictionary/', www), { recursive: true });
console.log('Copied index.html and dictionary/ to www/');
