// Bundles the two libraries behind the reader's AI summaries into ai/, each as one file the page
// can load, next to the page's own code for what runs on the device (ai/sentences.js): Anthropic's
// SDK, for Claude, and Hugging Face's tokenizers, which cut text up for the open models. They're
// only needed for this, so they aren't in package.json:
//   npm i --no-save --ignore-scripts @anthropic-ai/sdk@1.25.0 @huggingface/tokenizers@0.3.0 esbuild@0.28.2
//   node node_modules/esbuild/install.js && node scripts/copy-ai.mjs
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = new URL('../', import.meta.url), modules = new URL('node_modules/', root), out = new URL('ai/', root);
const about = name => JSON.parse(readFileSync(new URL(`${name}/package.json`, modules)));
mkdirSync(out, { recursive: true });

await build({
  stdin: { contents: `export { default } from '@anthropic-ai/sdk';`, resolveDir: fileURLToPath(root) }, outfile: fileURLToPath(new URL('claude.js', out)),
  bundle: true, minify: true, format: 'esm', platform: 'browser', target: ['chrome111', 'safari16.4', 'firefox114'], legalComments: 'none',
});
cpSync(new URL('@anthropic-ai/sdk/LICENSE', modules), new URL('claude-LICENSE', out));
cpSync(new URL('@huggingface/tokenizers/dist/tokenizers.min.mjs', modules), new URL('tokenizers.js', out));
cpSync(new URL('@huggingface/tokenizers/LICENSE', modules), new URL('tokenizers-LICENSE', out));

const sdk = about('@anthropic-ai/sdk'), tokenizers = about('@huggingface/tokenizers');
writeFileSync(new URL('NOTICE', out), `The code behind the reader's AI summaries:

sentences.js        this app's own code: finds a page's key sentences with a small open model, on
                    the device. The model runs on ONNX Runtime Web, in speech/ort.
tokenizers.js       Hugging Face's Tokenizers.js ${tokenizers.version}, ${tokenizers.license} (tokenizers-LICENSE)
                    https://github.com/huggingface/tokenizers.js
claude.js           Anthropic's TypeScript SDK ${sdk.version}, ${sdk.license} (claude-LICENSE)
                    https://github.com/anthropics/anthropic-sdk-typescript

The models aren't in this folder: they're downloaded from https://huggingface.co when you choose
key sentences. Both are Apache-2.0: all-MiniLM-L6-v2 for books in English and
paraphrase-multilingual-MiniLM-L12-v2 for the others, by Sentence Transformers, in the ONNX form
made by Xenova.
`);
console.log('Copied the Anthropic SDK and Tokenizers.js to ai/');
