# Putting Book Reader on Google Play

Everything Play Console asks for is on this page or in this folder. The steps are in the order Play Console wants them.

## 1. Get the file to upload

The file is an `.aab`, a bundle. Google makes the APK for each phone from it.

1. Add the signing key once, if it isn't there yet: [new secret](https://github.com/Rakgowda/book-reader/settings/secrets/actions/new), named `ANDROID_SIGNING_KEY`, with all of the key file pasted in.
2. Run **Build apps** from the [Actions tab](https://github.com/Rakgowda/book-reader/actions/workflows/apps.yml), or push a change to the app.
3. Open the finished run and download **google-play-bundle**. Unzip it: `app-release.aab` is inside.

Each build has a higher version number than the last, which Google insists on.

## 2. Create the app

**Home › Create app**

| | |
|---|---|
| App name | `Book Reader: EPUB & PDF` |
| Default language | English (United Kingdom or United States) |
| App or game | App |
| Free or paid | Free (a free app can't be made paid later) |

## 3. Try it on your own phone first

**Test and release › Testing › Internal testing**

1. **Testers**: make a list with your own Google account and anyone else's, up to 100. Copy the link it gives you.
2. **Create new release**. When it asks about app signing, let Google make and keep the key. The key from step 1 then only proves that uploads come from you, and Google can replace it if it's ever lost.
3. Upload `app-release.aab`. For the release notes: `The first version.`
4. Roll it out, then open the testers' link on your phone and install.

If the app from GitHub is on the phone, uninstall it first: the one from Google Play has Google's key, so it can't go over it. **Uninstalling deletes the books, notes and places kept in the app**, so first save them with **Backup and restore**, at the foot of the library, and restore that file in the app from Google Play. (The app's first versions don't have it: from those, only each book's notes can be exported.)

## 4. Fill in the store page

**Grow users › Store presence › Main store listing**

App name: `Book Reader: EPUB & PDF`

Short description:

```
Read EPUB and PDF books, listen to them, look up words and keep notes.
```

Full description:

```
Book Reader opens the EPUB and PDF books on your phone or tablet and turns their pages like paper. On a tablet held sideways you see two pages at once.

YOUR LIBRARY
• Choose the folders your books are in, and they appear on shelves with their covers
• The book you were reading opens where you left off
• Open a book straight from Files, Gmail and other apps
• Back up your books, notes and places to one file, and restore it on another device
• Browse and search tens of thousands of out-of-copyright books, and download the ones you like

LISTEN
• Have the book read to you, with each word highlighted as it's said
• Choose from natural-sounding English voices, or use the voices on your device
• Keep listening with the screen off, and set a sleep timer

UNDERSTAND
• Select a word to see what it means, even offline
• Translate a word or a passage into more than 50 languages
• Get the key sentences of a page, or have Claude AI summarise it with your own Anthropic API key
• Save words, and practise them with flashcards

MAKE IT YOURS
• Highlight in four colours, add notes and bookmarks, and export them
• Write on the pages of PDFs and EPUBs with a pen or your finger
• Zoom into PDF pages, and crop their margins for larger text
• Search inside a book
• Light, sepia and night pages; change the text's size, font, spacing and margins
• See how much you read each day

PRIVATE
• No account, no ads and no tracking
• Your books and notes stay on your device
• Voices, translation and key sentences run on the device once they've been downloaded
• Only if you choose Claude for summaries, the page you ask about is sent to Anthropic

The books to download come from Project Gutenberg. This app isn't made by or affiliated with Project Gutenberg. Its books are out of copyright in the United States; if you're elsewhere, check the law where you are.

Books with copy protection (DRM), such as those from the Kindle store, can't be opened.
```

Pictures, all in this folder:

| Play Console asks for | File |
|---|---|
| App icon | `icon-512.png` |
| Feature graphic | `feature-graphic.jpg` |
| Phone screenshots | `phone-1-turn.jpg` to `phone-8-stats.jpg` |
| 7-inch tablet screenshots | `tablet-1-turn.jpg` to `tablet-8-stats.jpg` |
| 10-inch tablet screenshots | the same tablet files |

**Store settings**: category **Books & Reference**. Google shows the contact email you give here to everyone, so you may want one just for the app. Website: `https://rakgowda.github.io/book-reader/`

## 5. Answer the App content forms

**Monitor and improve › Policy and programs › App content**

These answers describe the app as it is now. You're the one declaring them, so read each before you send it.

| Form | Answer |
|---|---|
| Privacy policy | `https://rakgowda.github.io/book-reader/privacy.html` |
| Ads | No, the app has no ads |
| App access | All of it is available without special access |
| Content rating | Category: all other app types. No violence, sexual content, bad language, drugs or gambling of its own. People can't talk to each other or share where they are. If it asks whether the app gives access to content that didn't come with it, say **yes**: it downloads classic books |
| Target audience | 13 and over (tick 13–15, 16–17 and 18+). Including younger children brings in Google's Families rules |
| Data safety | Does the app collect or share any of the required types of user data? **Yes**, because of summaries by Claude. See below |
| Advertising ID | No |
| Government, financial, health, news | No to each |

**Data safety**: Google counts data as collected when the app sends it off the phone, even to a service the person signed up for themselves, and even if you never see it. A page sent to Claude is that, so declare it:

| It asks | Answer |
|---|---|
| Type of data | **Files and docs** (the text of the page being read) |
| Collected or shared? | Collected. Google has an exception to *shared* for something the person asks for and expects; read it on the form, and tick **Shared** too if you think it doesn't fit |
| Processed ephemerally? | No: Anthropic keeps requests for a time |
| Required, or can people choose? | People can choose |
| Purpose | App functionality |
| Encrypted in transit? | Yes |
| Can people ask for their data to be deleted? | No: you hold none of it |

**AI-generated content**: Google wants apps that make content with AI to let people report it from inside the app. **Report a wrong or offensive summary**, in the list of what makes the summaries, opens a report on the app's GitHub page, in the browser. Google's rules are mostly about chatbots and picture makers, but if its reviewers want the report to stay inside the app, that still has to be built.

**Foreground service permissions** needs a short video:

- Type: **Media playback**
- What it's for: `Reading the book aloud. The person presses the headphones button, and the book goes on being read when they switch the screen off or use another app. A notification has buttons to pause and skip, and to stop.`
- Video: record your phone's screen while you open a book, press the headphones, choose a voice, let it read, turn to the home screen while it goes on, then pause it from the notification. Put it on YouTube as **Unlisted** and paste the link. Use a book from **Free books**, so that nobody else's copyright is in the video.

## 6. Send it for review

- **A personal account made after 13 November 2023** has to run a closed test before it can publish: at least 12 people opted in for 14 days in a row. Use **Testing › Closed testing**, with the same `.aab`, then **Apply for production** on the dashboard.
- **An older account, or an organization's**, can go straight to **Production › Create new release**.

Choose the countries, send it, and wait for Google's answer, which usually takes up to a week.

## Later versions

Take `app-release.aab` from the newest build, and create a new release with it. People get it as an ordinary update and keep their books.

## What's different in the Google Play version

Google doesn't let reading apps see every file on a phone, so **Scan for books** asks which folders and files to look in. The APK from GitHub still looks everywhere. Everything else is the same.
