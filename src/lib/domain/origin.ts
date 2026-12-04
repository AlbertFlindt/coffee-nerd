// Where "+" was pressed, so that "Save shot" and "Back" return there: the Journal, a Library page,
// or Home; the shot detail's Back keeps "from Home" through Edit the same way.
export type LibraryPage = `/library${string}`;
export type Origin = 'home' | 'journal' | LibraryPage;

// A Library page's own path: /library and the pages under it, nothing that could lead elsewhere.
const LIBRARY_PAGE = /^\/library(\/[A-Za-z0-9-]+)*$/;

/** Reads a `from` query value or form field; anything else is Home. */
export function originOf(value: string | null | undefined): Origin {
  if (value === 'journal') return 'journal';
  if (value && LIBRARY_PAGE.test(value)) return value as LibraryPage;
  return 'home';
}

/** Whether the shot form was opened from a Library page. */
export function isLibraryPage(from: Origin): from is LibraryPage {
  return from.startsWith('/library');
}
