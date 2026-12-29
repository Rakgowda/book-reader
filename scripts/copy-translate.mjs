// Copies the translation engine into translate/, next to the page's own translation code
// (translate/bergamot.js): Bergamot, the open-source engine behind Firefox's translations,
// compiled to WebAssembly (the @anylang/bergamot-wasm package). The language models aren't here:
// they're downloaded from Mozilla when you choose a language.
// Run after updating the package:  node scripts/copy-translate.mjs
import { cpSync, readFileSync, writeFileSync } from 'node:fs';

const from = new URL('../node_modules/@anylang/bergamot-wasm/', import.meta.url);
const to = new URL('../translate/', import.meta.url);
for (const name of ['bergamot-translator-worker.js', 'bergamot-translator-worker.wasm']) {
  cpSync(new URL(`build/${name}`, from), new URL(name, to));
}
cpSync(new URL('LICENSE', from), new URL('LICENSE', to));
const { version } = JSON.parse(readFileSync(new URL('package.json', from)));
writeFileSync(new URL('NOTICE', to), `The translation code in this folder:

bergamot.js                       this app's own code: translates with the engine and models
bergamot-translator-worker.js     Bergamot Translator, built for the web by @anylang/bergamot-wasm
bergamot-translator-worker.wasm   ${version} (https://github.com/translate-tools/core), from
                                  https://github.com/browsermt/bergamot-translator
                                  Mozilla Public License 2.0 (LICENSE)

The language models aren't in this folder: they're Mozilla's Firefox Translations models,
downloaded from Mozilla's model registry when you choose a language:
https://storage.googleapis.com/moz-fx-translations-data--303e-prod-translations-data/db/models.json
They were trained by Mozilla (https://github.com/mozilla/translations) and are released under
the Mozilla Public License 2.0 (https://github.com/mozilla/firefox-translations-models).
`);
console.log('Copied the Bergamot translation engine to translate/');
