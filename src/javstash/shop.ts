// The jacket picture of the shop that sells a JAVStash title, from the addresses JAVStash lists for it (docs/javstash/spec.md,
// "Pictures"). It is an address like StashDB's and ThePornDB's pictures: Ether fetches it when something shows it, and
// JAVStash is asked for nothing.
//
// The shop's own id for the title is read by the shape of the page's address alone, and the picture is at a fixed place for
// each id. The other shop JAVStash lists (`mgstage.com`) has the maker's folder in its pictures' addresses, which no
// field gives: never guessed.

const PICTURES = "https://pics.dmm.co.jp";
const ID = "([a-z0-9_]+)";
/** The title as a download, on the shop's own page or on the database that lists the shop's titles. */
const DOWNLOAD = [new RegExp(`^https?://video\\.dmm\\.co\\.jp/av/content/?\\?(?:[^#]*&)?id=${ID}(?:[&#]|$)`, "i"), new RegExp(`^https?://(?:www\\.)?r18\\.dev/videos/vod/movies/detail/-/id=${ID}/?(?:[?#]|$)`, "i")];
/** The title as a disc. */
const DISC = [new RegExp(`^https?://www\\.dmm\\.co\\.jp/mono/dvd/-/detail/=/cid=${ID}/?(?:[?#]|$)`, "i")];

function idIn(urls: string[], pages: RegExp[]): string | undefined {
  for (const url of urls) for (const page of pages) {
    const id = page.exec(url)?.[1];
    if (id) return id.toLowerCase();
  }
  return undefined;
}

/** The picture's address: the download's, else the disc's; null when that shop has no page among these. */
export function shopPicture(urls: string[]): string | null {
  const download = idIn(urls, DOWNLOAD);
  if (download) return `${PICTURES}/digital/video/${download}/${download}pl.jpg`;
  const disc = idIn(urls, DISC);
  return disc ? `${PICTURES}/mono/movie/adult/${disc}/${disc}pl.jpg` : null;
}
