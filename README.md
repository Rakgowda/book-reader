# Book reader

A simple web page for reading EPUB books and PDFs: https://rakgowda.github.io/book-reader/

Open the page, then drop an `.epub` or `.pdf` file onto it or click **Choose a file**. The book is read entirely in your browser; nothing is uploaded.

- Book-like pages: one page, or two side by side when the window is wide enough (choose under **Aa**)
- Pages flip over like a book's when you turn them or change chapter (no animation if your system is set to reduce motion)
- Page numbers through the whole book (worked out in the background, for the current page and text size), a contents drawer, previous/next chapter by the book's contents, and a progress bar
- Each chapter starts on a new page, even in books converted without their page breaks
- Text size, page colour (light, sepia, night) and font settings
- A library, with your books on shelves: **Reading now** (the books you've opened, with how far you've read), then a shelf for each folder a scan found books in. Covers are taken from the books (a PDF's first page); a book without one gets a cover drawn from its title. Show only EPUBs or PDFs, or search by title or author. **Library** in the reader takes you there, and **Back to the book** returns you to your page
- **Scan for books**: the apps look through the device for every EPUB and PDF (see [Apps](#apps)); on the web, **Scan a folder** looks through a folder you choose (Chrome and Edge remember it; other desktop browsers until the page is closed)
- Remembers your page in each book: the book you were reading opens again when you come back. A book found by a scan is read from where it is; one you open with **Open a file** is kept in this browser (the last 20)
- PDFs read like the books: page by page, two side by side on a wide screen, with the same page flip, page numbers, the PDF's bookmarks as contents, its text selectable for the dictionary, and its pages shown light on dark at night
- A dictionary: select a word (double-click, or press and hold on a touch screen) and its meaning shows on a card, with an example. It finds the word from other forms too ("went", "running", "mice", "gave up"), and links to Wiktionary for more
- **Read aloud**: press the headphones in the top bar, and the book is read to you from the page you're on, with the sentence and the word being said highlighted. The pages turn as it reads, and it carries on into the next chapter. Pause, skip a sentence back or on, change the speed (0.75× to 2×), or turn the page to have it read from there. Choose from 14 open-source voices (American and British English, women's and men's, from [Piper](https://github.com/rhasspy/piper)), each downloaded once and then read offline, or from your device's own voices where it has them. See [Reading aloud](#reading-aloud)
- Turn pages with **←** / **→** (or **↑** / **↓**, **Page Up** / **Page Down**, **Space**), the mouse wheel or trackpad, a click in the page margin, or a swipe or tap on the page edge on a touch screen

The page is a single `index.html`, plus the dictionary's files in `dictionary/`, the PDF reader, [pdf.js](https://mozilla.github.io/pdf.js/), in `pdfjs/`, and the voice code for reading aloud in `speech/`. You can also open it straight from disk, but then the dictionary and PDFs don't work (browsers don't let a page read files next to it). It needs a recent browser (Chrome/Edge 103+, Firefox 113+, Safari 16.4+). DRM-protected books can't be opened.

## Apps

The same reader also comes as an app, built from this `index.html`:

- **Desktop** (Windows, macOS, Linux), with [Electron](https://www.electronjs.org/). Open `.epub` and `.pdf` files by double-clicking them or with **Open with**, or with **File › Open Book…** (Ctrl+O / ⌘O). **Scan for books** looks through your home folder and the folders in it (not hidden folders, or apps' own). Your books and places are kept by the app.
- **Android**, with [Capacitor](https://capacitorjs.com/). **Scan for books** looks through the phone's storage and SD card, including Downloads and WhatsApp's documents. The first time, Android asks you to turn on **Allow access to manage all files** for the app (on Android 10 and earlier, to allow access to files). After that, the app looks for new books each time it starts.
- **iPhone and iPad**, with Capacitor. An iPhone app can only see its own folder, so **Find books** shows the books you put in it: in the Files app, under **On My iPhone › Book Reader** (or in Finder, with the phone connected to a Mac).

### Getting the apps

Every change is built on GitHub: open the **Actions** tab, pick the latest **Build apps** run, and download from **Artifacts**:

- `desktop-Windows` (installer), `desktop-macOS` (`.dmg` for Apple silicon and Intel), `desktop-Linux` (AppImage and `.deb`)
- `android-apk`: install it on a phone that allows apps from outside the Play Store
- `ios-simulator-app`: runs in Xcode's iOS Simulator only

The builds aren't signed. On Windows, choose **More info › Run anyway**. On macOS, open the app once, then choose **Open Anyway** under **System Settings › Privacy & Security**. To put the app on a real iPhone, or in the App Store or Play Store, it has to be signed with your own Apple or Google developer account (in Xcode or Android Studio).

### Building them yourself

You need [Node.js](https://nodejs.org/) 24 or later. Run `npm install` once, then:

| | |
|---|---|
| `npm start` | run the desktop app |
| `npm run dist` | make the desktop installer for this computer, in `dist/` |
| `npm run android` | open the Android app in Android Studio, to run or build it |
| `npm run ios` | open the iOS app in Xcode (on a Mac), to run or build it |
| `npm run sync` | copy a changed `index.html`, dictionary and PDF reader into the iOS and Android apps |

The app projects add a small plugin each that lists the books on the device: `android/app/src/main/java/io/github/rakgowda/bookreader/BookFilesPlugin.java` and `ios/App/App/BookFilesPlugin.swift`.

The app icon and launch screens are drawn in `assets/` (and `electron/icon.png` for desktop). After changing them, run `npx @capacitor/assets generate --iconBackgroundColor '#2b4c7e' --iconBackgroundColorDark '#2b4c7e' --splashBackgroundColor '#fcfcfa' --splashBackgroundColorDark '#17191d'`.

## Dictionary

The definitions come from [WordNet](https://wordnet.princeton.edu/) 3.1, © Princeton University (license in `dictionary/LICENSE`). The commonest meanings of about 89,000 words and phrases are kept, split into one file per first letter (10 MB in all, 3 MB when the web server compresses them). A file is fetched the first time a word starting with that letter is looked up, so the dictionary costs nothing until you use it, and the apps have it all with them, offline.

To build it again, download NLTK's [`wordnet31`](https://raw.githubusercontent.com/nltk/nltk_data/gh-pages/packages/corpora/wordnet31.zip) corpus, unzip it, and run `node scripts/build-dictionary.mjs path/to/wordnet31`.

## PDF reader

PDFs are drawn by [pdf.js](https://mozilla.github.io/pdf.js/) (Apache License 2.0, in `pdfjs/LICENSE`), its legacy build so it works in older phones' browsers too. It's loaded the first time a PDF is opened. To update it, change the `pdfjs-dist` version in `package.json`, run `npm install`, then `node scripts/copy-pdfjs.mjs`.

## Reading aloud

The open-source voices are [Piper](https://github.com/rhasspy/piper)'s neural voices, medium quality (22 kHz). When you choose one, it's downloaded from Piper's voice library on [Hugging Face](https://huggingface.co/rhasspy/piper-voices) (about 60 MB) and kept in the browser or app, so it downloads once and then reads without the internet; delete it with **×** in the voice list. The ▶ beside each voice plays a sample from [piper-samples](https://github.com/rhasspy/piper-samples). Each voice has its own licence, in its `MODEL_CARD` on Hugging Face.

The voices run on the device, in a background worker (`speech/piper.js`):
- [phonemizer](https://github.com/xenova/phonemizer) turns the text into the sounds the voices are trained on. It's [eSpeak NG](https://github.com/espeak-ng/espeak-ng) built for the web, with eSpeak NG's English data.
- [ONNX Runtime Web](https://github.com/microsoft/onnxruntime) runs the voice model.
- The model also says how long it holds each sound. From that, the reader knows when each word is said and highlights it in time with the voice.

A sentence is made a little ahead of when it's needed, so there's no gap between them. The open-source voices speak English. For a book in another language, the voice list puts your device's voices for that language first. Your device's voices (the Web Speech API) are on most desktop browsers, Safari and iPhones and iPads, but not in the Android app, whose web view doesn't have them.

Highlighting the words needs Chrome or Edge 105+, Safari 17.2+ or Firefox 140+. In older browsers the book is still read aloud, without the highlight.

Licences, in `speech/NOTICE`:
- ONNX Runtime Web: MIT License
- phonemizer: Apache License 2.0
- the eSpeak NG it contains: GNU GPL version 3 or later. Its source is at https://github.com/espeak-ng/espeak-ng

To update them, change the `onnxruntime-web` or `phonemizer` version in `package.json`, run `npm install`, then `node scripts/copy-speech.mjs`.
