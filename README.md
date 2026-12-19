# Book reader

A simple web page for reading EPUB books: https://rakgowda.github.io/book-reader/

Open the page, then drop an `.epub` file onto it or click **Choose a file**. The book is read entirely in your browser; nothing is uploaded.

- Book-like pages: one page, or two side by side when the window is wide enough (choose under **Aa**)
- Pages flip over like a book's when you turn them or change chapter (no animation if your system is set to reduce motion)
- Page numbers through the whole book (worked out in the background, for the current page and text size), a contents drawer, previous/next chapter by the book's contents, and a progress bar
- Each chapter starts on a new page, even in books converted without their page breaks
- Text size, page colour (light, sepia, night) and font settings
- Remembers the books you've opened and your page in each: the book you were reading opens again when you come back, and **Open book** lists the others. Books are kept in this browser only (the last 20)
- Turn pages with **←** / **→** (or **↑** / **↓**, **Page Up** / **Page Down**, **Space**), the mouse wheel or trackpad, a click in the page margin, or a swipe or tap on the page edge on a touch screen

It's a single `index.html` with no dependencies. You can also open it straight from disk. It needs a recent browser (Chrome/Edge 103+, Firefox 113+, Safari 16.4+). DRM-protected books can't be opened.
