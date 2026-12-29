// Copies the PDF reader (pdf.js, from the pdfjs-dist package) into pdfjs/, where the page loads
// it from. Run after updating pdfjs-dist:  node scripts/copy-pdfjs.mjs
// The legacy build is used, as it runs in older phones' browsers too. Its files are renamed
// .js, which every web server and app serves as JavaScript.
import { cpSync, mkdirSync, readdirSync, rmSync } from 'node:fs';

const from = new URL('../node_modules/pdfjs-dist/', import.meta.url);
const to = new URL('../pdfjs/', import.meta.url);
rmSync(to, { recursive: true, force: true });
mkdirSync(new URL('wasm/', to), { recursive: true });
cpSync(new URL('legacy/build/pdf.min.mjs', from), new URL('pdf.min.js', to));
cpSync(new URL('legacy/build/pdf.worker.min.mjs', from), new URL('pdf.worker.min.js', to));
cpSync(new URL('LICENSE', from), new URL('LICENSE', to));
for (const dir of ['cmaps', 'standard_fonts', 'iccs']) cpSync(new URL(`${dir}/`, from), new URL(`${dir}/`, to), { recursive: true });
// Decoders for JPEG 2000 and JBIG2 images (common in scanned books) and colour profiles; not the
// JavaScript engine, as scripts in PDFs aren't run.
for (const name of readdirSync(new URL('wasm/', from))) {
  if (!name.startsWith('quickjs') && !name.endsWith('QUICKJS')) cpSync(new URL(`wasm/${name}`, from), new URL(`wasm/${name}`, to));
}
console.log('Copied pdf.js to pdfjs/');
