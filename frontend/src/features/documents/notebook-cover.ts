import sand from "./assets/notebook-cover-sand.svg?no-inline";
import sage from "./assets/notebook-cover-sage.svg?no-inline";
import stone from "./assets/notebook-cover-stone.svg?no-inline";
import moss from "./assets/notebook-cover-moss.svg?no-inline";
import sky from "./assets/notebook-cover-sky.svg?no-inline";

const covers = [
  { artwork: sand, surface: "bg-(--ob-book-cover-sand)" },
  { artwork: sage, surface: "bg-(--ob-book-cover-sage)" },
  { artwork: stone, surface: "bg-(--ob-book-cover-stone)" },
  { artwork: moss, surface: "bg-(--ob-book-cover-moss)" },
  { artwork: sky, surface: "bg-(--ob-book-cover-sky)" },
];

/** Shelf and home use a stable cover, independent of order or pinning. */
export function notebookCover(id: string) {
  const key = Number.parseInt(id.slice(-8), 16);
  return covers[key % covers.length] ?? covers[0];
}
