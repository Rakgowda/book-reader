// Copies what the open-source voices run on into speech/, next to the page's own voice code
// (speech/piper.js): ONNX Runtime Web, which runs Piper's voice models, and phonemizer, which
// turns English text into the sounds the voices are trained on (eSpeak NG, built for the web).
// Run after updating either package:  node scripts/copy-speech.mjs
// The files are renamed .js, which every web server and app serves as JavaScript.
import { cpSync, mkdirSync, rmSync, writeFileSync, readFileSync } from 'node:fs';

const modules = new URL('../node_modules/', import.meta.url);
const ort = new URL('../speech/ort/', import.meta.url);
rmSync(ort, { recursive: true, force: true });
mkdirSync(ort, { recursive: true });
const dist = new URL('onnxruntime-web/dist/', modules);
cpSync(new URL('ort.wasm.min.mjs', dist), new URL('ort.wasm.min.js', ort));
cpSync(new URL('ort-wasm-simd-threaded.mjs', dist), new URL('ort-wasm-simd-threaded.js', ort));
cpSync(new URL('ort-wasm-simd-threaded.wasm', dist), new URL('ort-wasm-simd-threaded.wasm', ort));
const { version } = JSON.parse(readFileSync(new URL('onnxruntime-web/package.json', modules)));
writeFileSync(new URL('LICENSE', ort), `ONNX Runtime Web ${version}, https://github.com/microsoft/onnxruntime

MIT License

Copyright (c) Microsoft Corporation

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
`);
cpSync(new URL('phonemizer/dist/phonemizer.js', modules), new URL('../speech/phonemizer.js', import.meta.url));
cpSync(new URL('phonemizer/LICENSE', modules), new URL('../speech/phonemizer-LICENSE', import.meta.url));
// phonemizer.js has eSpeak NG compiled into it, which is under the GNU GPL version 3 or later:
// its licence (speech/espeak-ng-COPYING, from the eSpeak NG repository) and where the source is.
const phonemizerVersion = JSON.parse(readFileSync(new URL('phonemizer/package.json', modules))).version;
writeFileSync(new URL('../speech/NOTICE', import.meta.url), `The voice code in this folder:

piper.js            this app's own code: runs Piper voices (https://github.com/rhasspy/piper)
ort/                ONNX Runtime Web ${version}, MIT License (ort/LICENSE)
                    https://github.com/microsoft/onnxruntime
phonemizer.js       phonemizer ${phonemizerVersion}, Apache License 2.0 (phonemizer-LICENSE)
                    https://github.com/xenova/phonemizer
                    It contains eSpeak NG compiled to WebAssembly, with its English data.
                    eSpeak NG is free software under the GNU General Public License,
                    version 3 or later (espeak-ng-COPYING). Its source code is at
                    https://github.com/espeak-ng/espeak-ng and the build used here at
                    https://github.com/xenova/phonemizer

The voices themselves aren't in this folder: they're downloaded from
https://huggingface.co/rhasspy/piper-voices when you choose one, each under the licence in
its MODEL_CARD there.
`);
console.log('Copied ONNX Runtime Web and phonemizer to speech/');
