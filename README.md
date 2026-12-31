# Book reader

A simple web page for reading EPUB books and PDFs: https://rakgowda.github.io/book-reader/

Open the page, then drop an `.epub` or `.pdf` file onto it or click **Choose a file**. The book is read entirely in your browser; nothing is uploaded, unless you choose to have Claude summarise a page (see [Summaries](#summaries)). Your places, highlights, words and stats are kept in this browser too (or in the app).

- Book-like pages: one page, or two side by side when the window is wide enough (choose under **Aa**)
- Pages flip over like a book's when you turn them or change chapter (no animation if your system is set to reduce motion)
- Page numbers through the whole book (worked out in the background, for the current page and text size), a contents drawer, previous/next chapter by the book's contents, and a progress bar
- Each chapter starts on a new page, even in books converted without their page breaks
- Text size, page colour (light, sepia, night), font, line spacing, margins and text alignment (under **Aa**). When you change them, the page keeps the words you were reading
- **Highlights and notes**: select some text and press a colour, or **Note** to write something about it. Press a highlight to change its colour, edit its note or delete it. The ribbon in the top bar bookmarks the page. They're all listed by chapter under **Notes** in the drawer, and **Export** saves them as a text file (on a phone, shares them)
- **Search** the book with the magnifying glass, **Ctrl+F** / **⌘F**, or **Search** in the drawer. Capitals and accents don't matter ("cafe" finds "café")
- A library, with your books on shelves: **Reading now** (the books you've opened, with how far you've read), then a shelf for each folder a scan found books in. Covers are taken from the books (a PDF's first page); a book without one gets a cover drawn from its title. Show only EPUBs or PDFs, or search by title or author. **Library** in the reader takes you there, and **Back to the book** returns you to your page
- **Scan for books**: the apps look through the device for every EPUB and PDF (see [Apps](#apps)); on the web, **Scan a folder** looks through a folder you choose (Chrome and Edge remember it; other desktop browsers until the page is closed)
- Remembers your page in each book: the book you were reading opens again when you come back. A book found by a scan is read from where it is; one you open with **Open a file** is kept in this browser (the last 60)
- PDFs read like the books: page by page, two side by side on a wide screen, with the same page flip, page numbers, the PDF's bookmarks as contents, its text selectable for the dictionary, and its pages shown light on dark at night. **Zoom** with a pinch, a double tap, **Ctrl** and the mouse wheel, or **+** / **-** / **0**; then drag the page, and swipe at its edge to turn it. **Page margins › Crop** (under **Aa**) cuts off the white margins, so the text is larger
- **Write with a pen**, on PDFs and EPUBs: a pen writes as soon as it touches the page, while your finger still turns the pages. The pencil in the top bar opens the tools (pen, highlighter, eraser, colours, thicknesses and undo), and lets you write with a finger or the mouse. See [Writing with a pen](#writing-with-a-pen)
- **Backup and restore**: at the foot of the library, save your books, highlights, notes, handwriting, words, places and stats to one file, and load it on another device. See [Backups](#backups)
- A dictionary: select a word (double-click, or press and hold on a touch screen) and its meaning shows on a card, with an example. It finds the word from other forms too ("went", "running", "mice", "gave up"), and links to Wiktionary for more
- **Translate**: select a sentence or more, and its translation shows on a card; a word you select shows its translation under its meaning. Choose from more than 50 languages, among them Hindi, Kannada, Tamil, Telugu, Malayalam, Marathi, Bengali, Gujarati, Urdu, Arabic, Chinese, Japanese, Korean, Spanish, French and German. In the apps, translations are made on the device by Mozilla's open-source Firefox Translations: each language downloads once, then translates offline. See [Translation](#translation)
- **AI summaries**: press the sparkle in the top bar for a summary of the page (or two) on screen, or select some text and press **Summarise**. Free on the device, by the browser's own AI, or by Claude with your own API key. Copy it, or save it with your notes. See [Summaries](#summaries)
- **My words**: **Save word** on the card keeps a word with its meaning, its translation and the sentence it came from. The library's **My words** page lists them, and shows them as flashcards: a word you know comes back after 1, 3, 7, 14, 30, then 90 days
- Hear a word or a translation with the speaker on the card, where the device has a voice for the language
- **Read aloud**: press the headphones in the top bar, and the book is read to you from the page you're on, with the sentence and the word being said highlighted. The pages turn as it reads, and it carries on into the next chapter. Pause, skip a sentence back or on, change the speed (0.75× to 2×), or turn the page to have it read from there. Choose from 14 open-source voices (American and British English, women's and men's, from [Piper](https://github.com/rhasspy/piper)), each downloaded once and then read offline, or from your device's own voices where it has them. See [Reading aloud](#reading-aloud)
- **Sleep timer** (the moon in the player): stops reading after 15 to 60 minutes, or at the end of the chapter
- **Free books**: browse and search [Project Gutenberg](https://www.gutenberg.org/)'s books in the library. The apps download them straight into it; on the web, download the file, then open it. See [Free books](#free-books)
- **Reading stats**: time read each day, your streak of days in a row, and time spent on each book. Press the page number at the bottom of the reader to see the time left in the chapter, then in the book; it's worked out from how fast you read
- Turn pages with **←** / **→** (or **↑** / **↓**, **Page Up** / **Page Down**, **Space**), the mouse wheel or trackpad, a click in the page margin, or a swipe or tap on the page edge on a touch screen

The page is a single `index.html`, plus the dictionary's files in `dictionary/`, the PDF reader, [pdf.js](https://mozilla.github.io/pdf.js/), in `pdfjs/`, the voice code for reading aloud in `speech/`, the translation engine in `translate/`, and the code for summaries in `ai/`. You can also open it straight from disk, but then the dictionary, summaries and PDFs don't work (browsers don't let a page read files next to it). It needs a recent browser (Chrome/Edge 103+, Firefox 113+, Safari 16.4+). DRM-protected books can't be opened.

## Apps

The same reader also comes as an app, built from this `index.html`:

- **Desktop** (Windows, macOS, Linux), with [Electron](https://www.electronjs.org/). Open `.epub` and `.pdf` files by double-clicking them or with **Open with**, or with **File › Open Book…** (Ctrl+O / ⌘O). **Scan for books** looks through your home folder and the folders in it (not hidden folders, or apps' own). Your books and places are kept by the app.
- **Android**, with [Capacitor](https://capacitorjs.com/). **Scan for books** looks through the phone's storage and SD card, including Downloads and WhatsApp's documents. The first time, Android asks you to turn on **Allow access to manage all files** for the app (on Android 10 and earlier, to allow access to files). After that, the app looks for new books each time it starts. In the version for Google Play, you choose the folders and files to look in. Tap an EPUB or PDF in another app, such as Files, Gmail or WhatsApp, and Android offers to open it with Book Reader; if it doesn't, share it to Book Reader.
- **iPhone and iPad**, with Capacitor. An iPhone app can only see its own folder, so **Find books** shows the books you put in it: in the Files app, under **On My iPhone › Book Reader** (or in Finder, with the phone connected to a Mac). An EPUB or PDF in another app can be shared to Book Reader.

### Getting the apps

Every change is built on GitHub: open the **Actions** tab, pick the latest **Build apps** run, and download from **Artifacts**:

- `desktop-Windows` (installer), `desktop-macOS` (`.dmg` for Apple silicon and Intel), `desktop-Linux` (AppImage and `.deb`)
- `android-apk`: install it on a phone that allows apps from outside the Play Store. It's signed with the app's permanent key, so it installs over the last version and keeps your books
- `google-play-bundle`: the same app, for [Google Play](store/README.md)
- `ios-simulator-app`: runs in Xcode's iOS Simulator only

The desktop builds aren't signed. On Windows, choose **More info › Run anyway**. On macOS, open the app once, then choose **Open Anyway** under **System Settings › Privacy & Security**. To put the app on a real iPhone, or in the App Store, it has to be signed with your own Apple developer account, in Xcode. [Putting Book Reader on Google Play](store/README.md) has the steps for that, with the pictures and texts for its page there.

The Android key is in the repository's `ANDROID_SIGNING_KEY` secret (**Settings › Secrets and variables › Actions**), and `scripts/build-apk.sh` signs with it. Keep a copy somewhere safe: GitHub doesn't show a secret again, and without the key no new version can be installed over the old one. A build without the secret, such as a fork's, is named `android-apk-temporary-key`.

### Building them yourself

You need [Node.js](https://nodejs.org/) 24 or later. Run `npm install` once, then:

| | |
|---|---|
| `npm start` | run the desktop app |
| `npm run dist` | make the desktop installer for this computer, in `dist/` |
| `npm run android` | open the Android app in Android Studio, to run or build it |
| `npm run ios` | open the iOS app in Xcode (on a Mac), to run or build it |
| `npm run sync` | copy a changed `index.html`, dictionary and PDF reader into the iOS and Android apps |

The app projects add a small plugin each that lists the books on the device and takes those opened from other apps: `android/app/src/main/java/io/github/rakgowda/bookreader/BookFilesPlugin.java` and `ios/App/App/BookFilesPlugin.swift`. The Android app has two more classes there: `ReaderPlugin.java` (the system's voices, for saying a word; sharing; books opened from other apps; and saving a backup) and `ReadingService.java` (reading aloud with the screen off).

The app icon and launch screens are drawn in `assets/` (and `electron/icon.png` for desktop). After changing them, run `npx @capacitor/assets generate --iconBackgroundColor '#2b4c7e' --iconBackgroundColorDark '#2b4c7e' --splashBackgroundColor '#fcfcfa' --splashBackgroundColorDark '#17191d'`.

## Dictionary

The definitions come from [WordNet](https://wordnet.princeton.edu/) 3.1, © Princeton University (license in `dictionary/LICENSE`). The commonest meanings of about 89,000 words and phrases are kept, split into one file per first letter (10 MB in all, 3 MB when the web server compresses them). A file is fetched the first time a word starting with that letter is looked up, so the dictionary costs nothing until you use it, and the apps have it all with them, offline.

To build it again, download NLTK's [`wordnet31`](https://raw.githubusercontent.com/nltk/nltk_data/gh-pages/packages/corpora/wordnet31.zip) corpus, unzip it, and run `node scripts/build-dictionary.mjs path/to/wordnet31`.

## PDF reader

PDFs are drawn by [pdf.js](https://mozilla.github.io/pdf.js/) (Apache License 2.0, in `pdfjs/LICENSE`), its legacy build so it works in older phones' browsers too. It's loaded the first time a PDF is opened. To update it, change the `pdfjs-dist` version in `package.json`, run `npm install`, then `node scripts/copy-pdfjs.mjs`.

## Writing with a pen

- With the tools put away, a pen still taps like a finger, and held on a word it selects it. As soon as it's drawn across the page, it writes, and the tools appear.
- A line gets thicker the harder you press, if the pen says how hard that is. The pen's other end, or its button, rubs out. A hand resting on the page does nothing.
- To write with a finger, turn on the hand in the tools: then two fingers turn the page.
- On a PDF, writing stays exactly where you put it. An EPUB's pages change with the text size, so there each piece of writing goes with the line of text it was written beside. It stays next to that line when you change the text's size, but a circle around a word may no longer fit it.
- It's all in **Notes**, in the drawer, in the order of the book.

It's kept with your highlights, in the browser or app, not in the PDF or EPUB file.

## Backups

A backup is a `.zip`: your books' files, their covers, and `backup.json` with the rest (highlights, notes, handwriting, saved words, your place in each book, stats and settings). Voices, translation languages and the models for summaries aren't in it; they can be downloaded again. Nor is your API key for Claude.

Restoring adds what's in the backup to what's already there, and removes nothing. Of two places in the same book, the later one is kept. Settings are only restored into an empty library. A backup isn't encrypted, so anyone who has the file can read it.

## Reading aloud

The open-source voices are [Piper](https://github.com/rhasspy/piper)'s neural voices, medium quality (22 kHz). When you choose one, it's downloaded from Piper's voice library on [Hugging Face](https://huggingface.co/rhasspy/piper-voices) (about 60 MB) and kept in the browser or app, so it downloads once and then reads without the internet; delete it with **×** in the voice list. The ▶ beside each voice plays a sample from [piper-samples](https://github.com/rhasspy/piper-samples). Each voice has its own licence, in its `MODEL_CARD` on Hugging Face.

The voices run on the device, in a background worker (`speech/piper.js`):
- [phonemizer](https://github.com/xenova/phonemizer) turns the text into the sounds the voices are trained on. It's [eSpeak NG](https://github.com/espeak-ng/espeak-ng) built for the web, with eSpeak NG's English data.
- [ONNX Runtime Web](https://github.com/microsoft/onnxruntime) runs the voice model.
- The model also says how long it holds each sound. From that, the reader knows when each word is said and highlights it in time with the voice.

A sentence is made a little ahead of when it's needed, so there's no gap between them. The open-source voices speak English. For a book in another language, the voice list puts your device's voices for that language first. Your device's voices (the Web Speech API) are on most desktop browsers, Safari and iPhones and iPads, but not in the Android app, whose web view doesn't have them.

Reading goes on with the screen off or another app in front. The lock screen, headphones and media keys can pause it and go a sentence back or on:
- In browsers, the desktop app and the iPhone app, this is the web's Media Session API. The iPhone app has the *audio* background mode for it.
- On Android, whose web view has no such API, the app runs a foreground service with a media notification.

This is for the open-source voices. A device's own voices may stop when the screen is off, as the system decides.

Highlighting the words needs Chrome or Edge 105+, Safari 17.2+ or Firefox 140+. In older browsers the book is still read aloud, without the highlight.

Licences, in `speech/NOTICE`:
- ONNX Runtime Web: MIT License
- phonemizer: Apache License 2.0
- the eSpeak NG it contains: GNU GPL version 3 or later. Its source is at https://github.com/espeak-ng/espeak-ng

To update them, change the `onnxruntime-web` or `phonemizer` version in `package.json`, run `npm install`, then `node scripts/copy-speech.mjs`.

## Summaries

The first time you ask for a summary, you choose what makes it. The name at the foot of the card changes it later.

| | What you get | Where it runs | Cost |
|---|---|---|---|
| **Key sentences** | the two to five sentences that say the most, word for word | on the device, offline | free, after one download: 23 MB for books in English, 126 MB for other languages |
| **This browser's AI** | a short summary | on the device, in browsers with the [Summarizer API](https://developer.chrome.com/docs/ai/summarizer-api) (Chrome and Edge on computers) | free; the browser may download its model first |
| **Claude** | a short summary in its own words, in the book's language | online, at Anthropic | your own Anthropic account pays, usually a cent or two (US) a page |

**Key sentences** are found by a small open model that turns each sentence into numbers standing for what it means. The reader picks the sentences closest to what the page as a whole is about, without repeating itself (`ai/sentences.js`). The models are [all-MiniLM-L6-v2](https://huggingface.co/Xenova/all-MiniLM-L6-v2) and [paraphrase-multilingual-MiniLM-L12-v2](https://huggingface.co/Xenova/paraphrase-multilingual-MiniLM-L12-v2), run by the ONNX Runtime Web that runs the voices.

Why it picks sentences, and doesn't write them: seven open models that write summaries, and are small enough to try on a phone, were tried on pages of classic novels. Without a graphics chip, most took from half a minute to several minutes a page, and they often got wrong who did what. A sentence from the book can't be wrong about the book.

**Claude** needs an API key from [your Anthropic account](https://platform.claude.com/keys/api-keys), and credit in it. The reader asks Claude Opus 5.6 (`CLAUDE_MODEL` in `index.html`), which Anthropic offers only to accounts that let it keep requests for 30 days. If Claude's safety checks turn a passage down by mistake, another Claude model is asked. What's sent is the text of the page or the selection, and nothing else: not the book's title, your notes or the file. The key is kept in the Android Keystore, the iPhone's Keychain or the desktop's own store for secrets. On the web it's in the browser's storage for this site, so don't save it on a computer you share.

A summary can leave things out or get them wrong. Nothing is summarised until you ask.

`node scripts/try-summaries.mjs` shows what the models pick on pages of public-domain books; the **Check the summaries** workflow runs it on GitHub. To update the libraries in `ai/` (listed in `ai/NOTICE`), follow the comment in `scripts/copy-ai.mjs`.

## Free books

The list, `books/catalog.bin`, comes with the reader, so looking through it is quick and works offline. `node scripts/make-catalog.mjs` makes a new one from [the catalogue Project Gutenberg publishes](https://www.gutenberg.org/ebooks/offline_catalogs.html). The covers and EPUB files come from Project Gutenberg when you ask for them. Its server doesn't let other web pages download its files, so on the web the **Download** button saves the file as any link does. The desktop app is allowed to download them, and the phone apps do it through the app rather than the web view. The books are out of copyright in the United States; elsewhere, check the law where you are.

## Translation

Select a word, and its translation shows under its meaning, once you've chosen a language (**Translate** at the foot of the card). Select more than three words, and the card shows only the translation. In a book that isn't in English, any selection is translated. To change the language, press the language's name on the card.

**In the apps (Android, iPhone and iPad, desktop):**
- Translations are made on the device by [Bergamot](https://github.com/browsermt/bergamot-translator), the open-source engine Firefox translates with. It runs [Mozilla's language models](https://github.com/mozilla/translations).
- The first time you choose a language, its model is downloaded from Mozilla's [model registry](https://storage.googleapis.com/moz-fx-translations-data--303e-prod-translations-data/db/models.json): 15 to 40 MB. It's kept in the app and translates offline after that. Delete it with **×** in the language list.
- Mozilla's models translate to and from English. For a book in another language, the translation goes through English, with one model from the book's language and one into yours.

**On the web page:** Mozilla's server lets only Mozilla's own web pages download its models, so the page can't. Instead it uses the browser's own on-device translator where there is one (Chrome and Edge on computers). Otherwise the card links to Google Translate. The apps don't have this limit: the desktop app is allowed to download the models, and the phone apps download them through the app rather than the web view (Capacitor's `CapacitorHttp`).

The engine, in `translate/`, is the [@anylang/bergamot-wasm](https://www.npmjs.com/package/@anylang/bergamot-wasm) build of Bergamot (Mozilla Public License 2.0, in `translate/LICENSE`). Mozilla's models are under the Mozilla Public License 2.0 as well. To update the engine, change the `@anylang/bergamot-wasm` version in `package.json`, run `npm install`, then `node scripts/copy-translate.mjs`.
