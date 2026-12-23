const he = {
  dir: 'rtl' as const,
  songs: 'השירים שלי', newSong: 'שיר חדש', untitled: 'שיר ללא שם', search: 'חיפוש שיר או אמן',
  noSongs: 'עוד אין שירים. כל שיר שתכתבו יופיע כאן מעצמו.', noMatch: 'לא נמצא שיר מתאים.',
  open: 'פתיחה', remove: 'מחיקה', removed: 'השיר נמחק', undoRemove: 'ביטול המחיקה', close: 'סגירה',
  importFile: 'פתיחת קובץ', exportFile: 'שמירת קובץ גיבוי', importOld: (n: number) => `העתקת ${n} שירים מהגרסה הישנה`,
  importedOld: (n: number) => `${n} שירים הועתקו`, badFile: 'הקובץ הזה לא נראה כמו שיר', imported: 'השיר נפתח',
  text: 'מילים', chords: 'אקורדים', textHint: 'כתיבה ועריכה של המילים', chordsHint: 'לחיצה בכל מקום על שורה מוסיפה שם אקורד',
  section: 'חלק בשיר', sectionNames: ['פתיחה', 'בית', 'טרום פזמון', 'פזמון', 'גשר', 'סולו', 'מעבר', 'סיום'],
  toggleSection: 'הפיכת השורה לכותרת או בחזרה',
  sectionMenu: (name: string) => `פעולות על ${name}`, duplicateSection: 'שכפול החלק', copySection: 'העתקת החלק', pasteSection: 'הדבקת החלק כאן', deleteSection: 'מחיקת החלק',
  duplicateHint: 'שכפול החלק עם האקורדים, כדי להחליף רק את המילים', sectionCopied: 'החלק הועתק. לחצו על ⋯ ליד חלק אחר כדי להדביק', sectionPasted: 'כתבו את המילים החדשות. Tab עובר לשורה הבאה',
  copyChords: 'העתקת אקורדים', pasteChords: 'הדבקת אקורדים', copied: (n: number) => (n === 1 ? 'האקורדים הועתקו. עברו עם העכבר על שורה אחרת כדי להדביק' : `הועתקו אקורדים של ${n} שורות`),
  nothingToCopy: 'אין אקורדים בשורה הזאת', copyLine: 'העתקת האקורדים של השורה', spacing: 'ריווח האותיות בשורה', moreSpace: 'ריווח גדול יותר', lessSpace: 'ריווח קטן יותר', noSpace: 'בלי ריווח', pasteLine: 'הדבקת האקורדים על השורה', pasted: 'האקורדים הודבקו. גררו כל אקורד למילה שלו',
  undo: 'ביטול', redo: 'ביצוע שוב', key: 'סולם', transpose: 'טרנספוזיציה', up: 'חצי טון למעלה', down: 'חצי טון למטה', original: 'חזרה לסולם המקורי',
  fontSize: 'גודל גופן', bigger: 'הגדלת הגופן', smaller: 'הקטנת הגופן', columns: 'עמודות', column: (n: number) => (n === 1 ? 'עמודה אחת' : `${n} עמודות`),
  separators: 'קו בין העמודות', direction: 'כיוון השיר', rtl: 'ימין לשמאל', ltr: 'שמאל לימין',
  fit: 'התאמה לדף אחד', fits: 'השיר נכנס בדף אחד', noFit: 'השיר ארוך מדי לדף אחד גם בגופן הקטן ביותר',
  pdf: 'שמירת PDF', print: 'הדפסה', pdfFailed: 'יצירת ה-PDF נכשלה', preparing: 'מכין PDF',
  saved: 'נשמר', saving: 'שומר', saveFailed: 'הדפדפן לא הצליח לשמור. שמרו קובץ גיבוי.', autoSaved: 'השיר נשמר מעצמו בכל שינוי',
  zoom: 'תצוגה', zoomIn: 'הגדלת התצוגה', zoomOut: 'הקטנת התצוגה', zoomFit: 'התאמה לרוחב',
  pages: (n: number) => (n === 1 ? 'דף אחד' : `${n} דפים`), page: (n: number, of: number) => `דף ${n} מתוך ${of}`,
  title: 'שם השיר', artist: 'אמן', line: 'כתבו או הדביקו כאן את המילים',
  chordName: 'אקורד', chordExample: 'למשל Am7 או C/E', useText: (s: string) => `הוספת "${s}" כטקסט`, removeChord: 'מחיקת האקורד', add: 'הוספה', columnBreak: 'מעבר לעמודה הבאה',
  otherLanguage: 'English', more: 'עוד',
};

type Strings = Omit<typeof he, 'dir'> & { dir: 'rtl' | 'ltr' };

const en: Strings = {
  dir: 'ltr',
  songs: 'My songs', newSong: 'New song', untitled: 'Untitled song', search: 'Search song or artist',
  noSongs: 'No songs yet. Every song you write shows up here by itself.', noMatch: 'No matching song.',
  open: 'Open', remove: 'Delete', removed: 'Song deleted', undoRemove: 'Undo delete', close: 'Close',
  importFile: 'Open a file', exportFile: 'Save a backup file', importOld: (n) => `Copy ${n} songs from the old version`,
  importedOld: (n) => `${n} songs copied`, badFile: 'This file does not look like a song', imported: 'Song opened',
  text: 'Lyrics', chords: 'Chords', textHint: 'Write and edit the lyrics', chordsHint: 'Click anywhere on a line to add a chord there',
  section: 'Section', sectionNames: ['Intro', 'Verse', 'Pre-chorus', 'Chorus', 'Bridge', 'Solo', 'Interlude', 'Outro'],
  toggleSection: 'Turn the line into a heading or back',
  sectionMenu: (name) => `Actions for ${name}`, duplicateSection: 'Duplicate section', copySection: 'Copy section', pasteSection: 'Paste section here', deleteSection: 'Delete section',
  duplicateHint: 'Duplicate the section with its chords, to replace only the words', sectionCopied: 'Section copied. Click ⋯ next to another section to paste', sectionPasted: 'Type the new words. Tab goes to the next line',
  copyChords: 'Copy chords', pasteChords: 'Paste chords', copied: (n) => (n === 1 ? 'Chords copied. Point at another line to paste them' : `Chords of ${n} lines copied`),
  nothingToCopy: 'This line has no chords', copyLine: 'Copy the chords of this line', spacing: 'Letter spacing of this line', moreSpace: 'More space', lessSpace: 'Less space', noSpace: 'No spacing', pasteLine: 'Paste the chords on this line', pasted: 'Chords pasted. Drag each one to its word',
  undo: 'Undo', redo: 'Redo', key: 'Key', transpose: 'Transpose', up: 'Semitone up', down: 'Semitone down', original: 'Back to the original key',
  fontSize: 'Font size', bigger: 'Bigger font', smaller: 'Smaller font', columns: 'Columns', column: (n) => (n === 1 ? 'One column' : `${n} columns`),
  separators: 'Line between columns', direction: 'Song direction', rtl: 'Right to left', ltr: 'Left to right',
  fit: 'Fit to one page', fits: 'The song fits on one page', noFit: 'The song is too long for one page even with the smallest font',
  pdf: 'Save PDF', print: 'Print', pdfFailed: 'Could not create the PDF', preparing: 'Preparing PDF',
  saved: 'Saved', saving: 'Saving', saveFailed: 'The browser could not save. Save a backup file.', autoSaved: 'The song saves itself after every change',
  zoom: 'View', zoomIn: 'Zoom in', zoomOut: 'Zoom out', zoomFit: 'Fit width',
  pages: (n) => (n === 1 ? 'One page' : `${n} pages`), page: (n, of) => `Page ${n} of ${of}`,
  title: 'Song title', artist: 'Artist', line: 'Type or paste the lyrics here',
  chordName: 'Chord', chordExample: 'e.g. Am7 or C/E', useText: (s) => `Add "${s}" as text`, removeChord: 'Delete chord', add: 'Add', columnBreak: 'Move to the next column',
  otherLanguage: 'עברית', more: 'More',
};

export const STRINGS = { he, en };
export type Language = keyof typeof STRINGS;
export type { Strings };
