# ChordSheet Studio

A web app for writing song sheets with chords, in Hebrew and English. What you see on the page is what you print.

**Live site:** [ofir5nisimi.github.io/chordsheet_studio](https://ofir5nisimi.github.io/chordsheet_studio/)

## What it does

- **Exact chords.** Click above any point of a line and the chord is placed at that point. Drag it, nudge it with the arrow keys, or click it to change it. Chords stay with their word when the text changes.
- **Real pages.** The song is one continuous text. When a column is full it goes on in the next column, and then on a new A4 page. *Fit to one page* shrinks the font just enough.
- **One layout for everything.** Screen, print and PDF use the same measured positions and the same bundled fonts. The PDF has real text, not a picture.
- **Nothing to save.** Every change is stored in the browser. One song or all songs can also be saved to and opened from a file, including files from the previous version.
- **Phone.** On a small screen the song is one column of large letters. Print and PDF still use the A4 pages.
- **Songs from the web.** Paste text copied from a chord site, a message or a document. Chords above the words or inside them (`[Am]`) are found and placed above the letter they stood on.
- **Capo.** Choose a fret and the page shows the chords to play. The capo is written on the page and in print.
- **Play screen.** The song alone in large letters, rolling at a speed that is kept with each song. A tap anywhere starts and stops it, and the screen stays on.
- **Repeating verses.** Duplicate or copy a whole section with its chords from the three dots next to its name, then type or paste the new words. The chords stay where they are while the words change.
- **Repeating chord lines.** Point at a line to copy its chords, point at another to paste them, then drag each chord to its word.
- **Even gaps.** In a line without words, such as an intro, one click spaces the chords evenly between the first and the last.
- **Room for many chords.** The letters of a single line can be spaced out, so every chord fits above its own syllable.
- Transpose, section names, copying chords between verses, 1 to 3 columns, right-to-left and left-to-right songs, full undo.

## Keys

| Key | Action |
| --- | --- |
| Ctrl+K | Chord at the cursor |
| Ctrl+Enter, or a click in an empty column | Go on in the next column |
| Tab / Shift+Tab | Select the words of the next / previous line |
| Ctrl+Z / Ctrl+Y | Undo / redo |
| Ctrl+O | My songs |
| Ctrl+P | Print |
| `[Chorus]` | Typing a name in brackets makes a section |
| Arrows, Shift+arrows, Delete on a selected chord | Move by 1 or 5 pixels, delete |

## Development

Needs Node.js 20 or newer. The browser tests use the installed Google Chrome.

```bash
npm install
npm run dev        # http://localhost:5173/chordsheet_studio/
npm test           # unit tests
npm run build
npm run test:e2e   # browser tests on the built app
npm run deploy     # publishes to GitHub Pages
```

## How it is built

| Folder | Contents |
| --- | --- |
| `src/song` | The song document, files, storage, and conversion of old files |
| `src/music` | Reading, transposing and suggesting chords |
| `src/editor` | Text editing (ProseMirror), page flow, and placing chords |
| `src/output` | Print and PDF, both made from a snapshot of the screen |
| `src/ui` | The interface: song list, top bar, settings panel and the tools on the page |
| `tools` | Script that draws the ♯ ♭ ♮ signs |

A chord is a mark on a letter plus a small distance from that letter's centre, so it follows the text and still sits exactly where it was placed. `src/editor/flow.ts` alone decides which column and page each line goes to.

The text font is [Heebo](https://github.com/OdedEzer/heebo), under the SIL Open Font License (`src/assets/fonts/Heebo-OFL.txt`). The interface font is [IBM Plex Sans Hebrew](https://github.com/IBM/plex), under the same license (`src/assets/fonts/IBMPlexSansHebrew-OFL.txt`).

## Author

**Ofir Nisimi**

## License

MIT, see [LICENSE](LICENSE).
