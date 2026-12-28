// The jacket picture of the shop that sells a JAVStash title, from the addresses JAVStash lists for it (docs/javstash/spec.md,
// "Pictures"). It is an address like StashDB's and ThePornDB's pictures: Ether fetches it when something shows it, and
// JAVStash is asked for nothing.
//
// The shop's own id for the title is read by the shape of the page's address alone, and the picture is at a fixed place for
// each id. The other shop JAVStash lists (`mgstage.com`) has the maker's folder in its pictures' addresses, which no
// field gives: never guessed.

const PICTURES = "https://pics.dmm.co.jp";
const ID = "([a-z0-9_]+)";
/** Where a title is sold, and its picture there. For one not there the shop redirects to a picture that says so, and nobody can tell it from a cover: so the surest is first. */
const SHELVES: { page: RegExp; picture: (id: string) => string }[] = [
  // The disc: there for each of 176 titles, where 4 of 170 lacked the download's.
  { page: new RegExp(`^https?://www\\.dmm\\.co\\.jp/mono/dvd/-/detail/=/cid=${ID}/?(?:[?#]|$)`, "i"), picture: (id) => `mono/movie/adult/${id}/${id}pl.jpg` },
  // The download.
  { page: new RegExp(`^https?://video\\.dmm\\.co\\.jp/av/content/?\\?(?:[^#]*&)?id=${ID}(?:[&#]|$)`, "i"), picture: (id) => `digital/video/${id}/${id}pl.jpg` },
  // The download on the shop's shelf of amateur titles, 300 pixels square.
  { page: new RegExp(`^https?://video\\.dmm\\.co\\.jp/amateur/content/?\\?(?:[^#]*&)?id=${ID}(?:[&#]|$)`, "i"), picture: (id) => `digital/amateur/${id}/${id}jp.jpg` },
  // The database that lists the shop's titles, which does not say which shelf its id is of.
  { page: new RegExp(`^https?://(?:www\\.)?r18\\.dev/videos/vod/movies/detail/-/id=${ID}/?(?:[?#]|$)`, "i"), picture: (id) => `digital/video/${id}/${id}pl.jpg` },
];

/** The picture's address; null when that shop has no page among these. */
export function shopPicture(urls: string[]): string | null {
  for (const { page, picture } of SHELVES) for (const url of urls) {
    const id = page.exec(url)?.[1];
    if (id) return `${PICTURES}/${picture(id.toLowerCase())}`;
  }
  return null;
}
