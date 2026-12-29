// The torrents Hint providers have for one Scene (plan D6, §5.1).
//
// An addon with ids that begin `stash:` has matched torrents to StashDB Scenes on its own server. It
// answers a Stremio stream request for `stash:<StashDB id>` (the one tried in about 0.1 s, 2026-11-20)
// with the release name and info hash. That is fast enough to ask while Ether waits on `resolve`, so a
// hinted torrent can be the first thing Ether tries. It only knows Scenes it has matched, mostly
// recent ones; anything else answers with no streams.
//
// Every name still has to Match the Scene by rule (f): the labels of the one tried are wrong about 5%
// of the time (research/release-matching.md).

import type { Host } from "../host.ts";
import { fetchAll } from "../http-many.ts";
import { failureOf, noteOutcome, parseAddonJson, type HintProvider } from "./providers.ts";
import { releaseMatchesScene, type SceneFacts } from "../matching/rule-f.ts";
import type { Candidate } from "../playback/search.ts";

/** How long `resolve` waits for the addons, asked at once, out of the ~5 s Ether gives it. */
export const HINT_TIMEOUT_MS = 2000;

/** One Stremio stream, as far as a hint needs it. */
interface Stream {
  infoHash?: unknown;
  fileIdx?: unknown;
  name?: unknown;
  title?: unknown;
  description?: unknown;
  behaviorHints?: { filename?: unknown; videoSize?: unknown } | null;
}

/** The text lines a stream carries, where the release name is one of them. */
function namesOf(stream: Stream): string[] {
  const texts = [stream.description, stream.title, stream.behaviorHints?.filename];
  return texts
    .flatMap((t) => (typeof t === "string" ? t.split("\n") : []))
    .map((line) => line.trim())
    .filter((line) => line !== "");
}

interface HintAnswer {
  /** Torrents whose name Matches the Scene, as Releases. */
  releases: Candidate[];
  /** Every release name the addons gave, matched or not, for exact-name searches later. */
  names: string[];
}

/**
 * Asks the addons that answer by StashDB id for one Scene's torrents, in one round, and keeps those
 * whose name Matches it by rule (f). Never throws: one that cannot be reached, or is not approved, has
 * no hint.
 */
export async function sceneHints(host: Host, providers: HintProvider[], sceneId: string, facts: SceneFacts, now: number): Promise<HintAnswer> {
  const asked = providers.filter((p) => p.byScene);
  const answers = await fetchAll(
    host.http,
    asked.map((p) => ({ url: `${p.base}/stream/${encodeURIComponent(p.streams)}/stash:${encodeURIComponent(sceneId)}.json`, headers: { Accept: "application/json" }, timeoutMs: HINT_TIMEOUT_MS })),
  );
  const found: { stream: Stream; label: string }[] = [];
  for (const [i, { base, label }] of asked.entries()) {
    let failure = failureOf(base, answers[i]);
    if (failure === null) {
      try {
        const { streams } = parseAddonJson(answers[i]!.response!.body) as { streams?: unknown };
        if (Array.isArray(streams)) found.push(...(streams as Stream[]).map((stream) => ({ stream, label })));
      } catch {
        failure = "its answer could not be read";
      }
    }
    // A 404 is an answer about this Scene; anything else is the addon not working.
    if (answers[i]?.response?.status !== 404) await noteOutcome(host, base, failure === null, now, failure ?? undefined);
  }

  const releases: Candidate[] = [];
  const names: string[] = [];
  const seen = new Set<string>();
  for (const { stream, label } of found) {
    const raw = namesOf(stream);
    const lines = raw.map(uncut);
    names.push(...lines.filter((l) => /\d/.test(l) && l.length >= 10));
    if (typeof stream.infoHash !== "string" || !/^[0-9a-f]{40}$/i.test(stream.infoHash)) continue;
    const hash = stream.infoHash.toLowerCase();
    if (seen.has(hash)) continue;
    const at = lines.findIndex((line) => releaseMatchesScene(facts, line));
    if (at < 0) continue;
    seen.add(hash);
    const title = lines[at]!;
    // The size and height as the addon gives them (`behaviorHints.videoSize`, the stream's name
    // `🧲 Torrent 1080p`), else as its text or the release name says, else the cut name's tail.
    const texts = [typeof stream.name === "string" ? stream.name : "", ...lines];
    const hinted = Number(stream.behaviorHints?.videoSize);
    const size = Number.isFinite(hinted) && hinted > 0 ? hinted : texts.map(sizeIn).find((s) => s !== undefined);
    const resolution = texts.map(heightIn).find((h) => h !== undefined) ?? heightOfCut(raw[at]!);
    releases.push({
      infoHash: hash,
      title,
      indexer: label,
      ...(typeof stream.fileIdx === "number" ? { fileIndex: stream.fileIdx } : {}),
      ...(size !== undefined ? { size } : {}),
      ...(resolution !== undefined ? { resolution } : {}),
    });
  }
  return { releases, names: [...new Set(names)] };
}

/**
 * The addon tried cuts release names at 63 characters, sometimes inside the last word (`… Needs BBC XXX
 * 108` for `1080p`, `… XXX 4`; seen live 2026-11-21). Names this long lose a last word that is
 * only the start of a quality or format word, so neither a label nor an exact-name search shows
 * a cut word.
 */
const CUT_NAME_LENGTH = 60;
const TAIL_WORDS = ["4320p", "2160p", "1440p", "1080p", "720p", "576p", "540p", "480p", "360p", "4k", "uhd", "mp4", "mkv", "x264", "x265", "h264", "h265", "hevc", "webrip", "web-dl", "xxx"];
const HEIGHTS = [4320, 2160, 1440, 1080, 720, 576, 540, 480, 360];

export function uncut(name: string): string {
  const text = name.trim();
  if (text.length < CUT_NAME_LENGTH) return text;
  const m = /\s(\S+)$/.exec(text);
  if (!m) return text;
  const word = m[1]!.toLowerCase();
  return TAIL_WORDS.some((w) => w !== word && w.startsWith(word)) ? text.slice(0, m.index).trim() : text;
}

/** The picture height a text names (`1080p`, `4K`), if any. */
function heightIn(text: string): number | undefined {
  const m = /(?:^|[^0-9a-z])(4320|2160|1440|1080|720|576|540|480|360)p(?![a-z])/i.exec(text);
  if (m) return Number(m[1]);
  return /(?:^|[^0-9a-z])(?:4k|uhd)(?![a-z0-9])/i.test(text) ? 2160 : undefined;
}

/** The height a cut name's last word starts (`… XXX 108` → 1080), when only one height starts so. */
function heightOfCut(name: string): number | undefined {
  const text = name.trim();
  if (text.length < CUT_NAME_LENGTH) return undefined;
  const m = /\s(\d{2,3})$/.exec(text);
  if (!m) return undefined;
  const options = HEIGHTS.filter((h) => String(h).startsWith(m[1]!) && String(h) !== m[1]);
  return options.length === 1 ? options[0] : undefined;
}

/** A size a text gives (`💾 4.0 GB`, `850 MB`), in bytes. */
function sizeIn(text: string): number | undefined {
  const m = /(?:^|[^0-9a-z.])(\d+(?:[.,]\d+)?)\s*(TB|TiB|GB|GiB|MB|MiB)(?![a-z])/i.exec(text);
  if (!m) return undefined;
  const unit = m[2]!.toUpperCase().replace("I", "");
  const power = unit === "TB" ? 4 : unit === "GB" ? 3 : 2;
  const bytes = Number(m[1]!.replace(",", ".")) * 1024 ** power;
  return Number.isFinite(bytes) && bytes > 0 ? Math.round(bytes) : undefined;
}

/** A release name as an indexer search term: without the uploader tag (`[XC]`). */
export function exactNameQuery(name: string): string {
  return name.replace(/\s*\[[^\]]*\]\s*$/, "").trim();
}
