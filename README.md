# Book reader

A simple web page for reading EPUB books: https://rakgowda.github.io/book-reader/

Open the page, then drop an `.epub` file onto it or click **Choose a file**. The book is read entirely in your browser; nothing is uploaded.

- Contents drawer, previous/next chapter, and a progress bar for the whole book
- Text size, page colour (light, sepia, night) and font settings
- Remembers where you stopped in each book
- **←** / **→** turn a screenful at a time and move on to the next chapter at the end
- Pages flip over like a book's when you turn them or change chapter (no animation if your system is set to reduce motion)

It's a single `index.html` with no dependencies. You can also open it straight from disk. It needs a recent browser (Chrome/Edge 103+, Firefox 113+, Safari 16.4+). DRM-protected books can't be opened.
