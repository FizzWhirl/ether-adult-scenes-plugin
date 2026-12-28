import { readApiKey, stashdbFor } from "../catalogue/job.ts";
import { isLocalSceneId } from "../catalogue/scene-id.ts";
import type { EtherBrowseQuery, Host, KindItemInput, KindPage, KindsService, KvService } from "../host.ts";
import { birthDates } from "../stash/births.ts";
import type { StashScene } from "../stashdb/client.ts";
import { FIRST } from "../work/chooser.ts";
import type { Task } from "../work/task.ts";

const REVIEW = "marketplaceReview";
const SCENE = "scene";
const MINOR_WORDS = /\b(?:under\s*aged?|under\s*(?:18s?|eighteen)|pre\s*teen(?:s|ager(?:s)?)?|loli(?:con)?|shota(?:con)?|jail\s*bait|(?:0?\d|1[0-7])\s*(?:years?\s*old|yrs?\s*old|y\s*o)|(?:thirteen|fourteen|fifteen|sixteen|seventeen)\s+years?\s+old)\b/u;
const MINOR_PERSON = /\b(?:(?:a|the) minor(?:$| (?=who\b|was\b|is\b|at the time\b))|(?:about|with|of|includes?|depicts?|features?|involving|two|three|several) minors|(?:minor|child) (?:actors?|performers?|participants?)|minor (?:girls?|boys?|teens?)|minors (?=who\b|were\b|are\b|only\b))\b/u;
const MINOR_LABEL = /^(?:minors?|pedo(?:philia|philic)?|childhood)$/u;
const CHILD_WORD = /\bchild(?:ren)?\b/u;

function mentionsMinor(value: unknown, label: boolean): boolean {
  if (typeof value !== "string") return false;
  let text = value;
  try {
    text = decodeURIComponent(text);
  } catch {
    // A literal %, or a URL with a malformed escape.
  }
  text = text.normalize("NFKC").toLowerCase().replace(/[\p{Cf}\p{Cc}]/gu, "");
  if (/<\s*18\b/u.test(text)) return true;
  const words = text.replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  return MINOR_WORDS.test(words) || MINOR_PERSON.test(words)
    || /\b(?:a|the) minor\s*[.!?;:]/u.test(text)
    || (label && (CHILD_WORD.test(words) || MINOR_LABEL.test(words)));
}

/** The label "teen" alone is also used for adults. */
export function minorText(value: unknown): boolean {
  return mentionsMinor(value, true);
}

function dateBounds(date: string | null | undefined): { first: number; last: number } | undefined {
  const match = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/.exec(date?.trim() ?? "");
  if (!match) return;
  const year = Number(match[1]);
  const month = match[2] === undefined ? undefined : Number(match[2]);
  const day = match[3] === undefined ? undefined : Number(match[3]);
  if (year < 1 || (month !== undefined && (month < 1 || month > 12))) return;
  const days = [31, year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (day !== undefined && (day < 1 || day > days[month! - 1]!)) return;
  return {
    first: year * 10000 + (month ?? 1) * 100 + (day ?? 1),
    last: year * 10000 + (month ?? 12) * 100 + (day ?? days[(month ?? 12) - 1]!),
  };
}

/** With a partial date, require the performer to be 18 even on the earliest possible scene date. */
export function underageOn(birth: string | null | undefined, dates: (string | null | undefined)[]): boolean {
  const born = dateBounds(birth);
  return born !== undefined && dates.some((date) => {
    const scene = dateBounds(date);
    return scene !== undefined && scene.first < born.last + 180000;
  });
}

export function tagAllowed(tag: { name: string; description?: string | null; aliases?: string[]; category?: { name: string } | null }): boolean {
  // Descriptions also document the tag hierarchy, where "child" means a nested tag.
  return ![tag.name, ...(tag.aliases ?? []), tag.category?.name].some(minorText) && !mentionsMinor(tag.description, false);
}

export function sceneAllowed(scene: StashScene): boolean {
  const dates = [scene.production_date, scene.release_date];
  return ![scene.title, scene.details, scene.code, scene.director, scene.studio?.name, scene.studio?.parent?.name, ...scene.urls.map((u) => u.url)].some(minorText)
    && scene.tags.every(tagAllowed)
    && !scene.performers.some(({ performer }) => underageOn(performer.birth_date, dates));
}

type ItemHints = { date?: string; stash?: { performers?: { id: string; name: string }[]; urls?: string[]; image?: string } };
const hintsOf = (item: KindItemInput) => item.hints as ItemHints | undefined;
/** Scene IDs end with a hex digit. The short keyset page includes all IDs with that prefix. */
export async function reviewedStoredScene(host: Host, id: string | null | undefined): Promise<boolean> {
  if (!id || !host.kinds) return false;
  const page = await Promise.resolve(host.kinds.items(SCENE, id.slice(0, -1), 16)).catch(() => null);
  return page?.items.some((item) => item.id === id && itemAllowed(item)) ?? false;
}

export const imageOf = (item: KindItemInput) => hintsOf(item)?.stash?.image;

const textualItemAllowed = (item: KindItemInput) =>
  ![item.title, item.summary, item.fields?.studio, ...(Array.isArray(item.fields?.tags) ? item.fields.tags : []),
    ...(hintsOf(item)?.stash?.urls ?? [])].some(minorText);

export const itemAllowed = (item: KindItemInput): boolean => item.fields?.[REVIEW] === "yes" && textualItemAllowed(item);
export function reviewScene(item: KindItemInput, scene: StashScene): void {
  if (sceneAllowed(scene)) item.fields![REVIEW] = "yes";
}

export function datesAllowed(item: KindItemInput, births: Iterable<string | null>): boolean {
  const production = item.fields?.production;
  const dates = [hintsOf(item)?.date, typeof production === "number" && Number.isFinite(production)
    ? new Date(production * 1000).toISOString().slice(0, 10) : undefined];
  for (const birth of births) if (underageOn(birth, dates)) return false;
  return true;
}

async function reviewLocal(host: Host, item: KindItemInput): Promise<KindItemInput> {
  if (!textualItemAllowed(item)) return item;
  const ids = hintsOf(item)?.stash?.performers?.map(({ id }) => id) ?? [];
  if (ids.length && hintsOf(item)?.date) {
    const key = await readApiKey(host);
    if (!key) throw new Error("Connect StashDB to check the credited performers.");
    const births = await birthDates(host, stashdbFor(host, key), ids);
    if (ids.some((id) => !births.has(id))) throw new Error("StashDB could not check the credited performers.");
    if (!datesAllowed(item, births.values())) return item;
  }
  return { ...item, fields: { ...item.fields, [REVIEW]: "yes" } };
}

/** Rebuild derived catalogue and source data. The full edition's cached candidates can originate
 * outside the owner's indexers, so no cache or in-flight request is shared with it. */
const derived = /^(?:away|catalogue|counts|feed|pack-ai|pack-fav|pack-index|pack-runs|pack-search|packs|prewarm|prepared|recheck|releases|stash\/exact|versions|words|work)\//;
const prefix = "marketplace/";
const editionKey = (key: string) => derived.test(key) && key !== "catalogue/build" ? prefix + key : key;
function editionKv(kv: KvService): KvService {
  return {
    get: (key) => kv.get(editionKey(key)),
    put: (key, value) => kv.put(editionKey(key), value),
    delete: (key) => kv.delete(editionKey(key)),
    list: async (base = "") => (await kv.list(editionKey(base))).map((key) => key.startsWith(prefix) ? key.slice(prefix.length) : key),
    usage: () => kv.usage(),
  };
}

function reviewedPage(page: KindPage): KindPage {
  const items = page.items.filter(itemAllowed);
  return items.length === page.items.length ? page : { items, nextCursor: page.nextCursor };
}

const rawKinds = new WeakMap<object, KindsService>();

/** Apply the same fixed review to adapter browse, background catalogue reads and writes. */
export function marketplaceHost(host: Host): Host {
  const guarded = Object.create(host) as Host;
  Object.defineProperty(guarded, "kv", { value: editionKv(host.kv) });
  const raw = host.kinds;
  if (!raw) return guarded;

  const browse = raw.browse && (async (kind: string, query: EtherBrowseQuery) => {
    if (kind !== SCENE) return raw.browse!(kind, query);
    return reviewedPage(await raw.browse!(kind, { ...query, facets: { ...query.facets, [REVIEW]: ["yes"] } }));
  });
  const visible = raw.visible && (async (kind: string, ids: string[]) => {
    if (kind !== SCENE) return raw.visible!(kind, ids);
    if (!browse) return [];
    const found = new Set<string>();
    for (let at = 0; at < ids.length; at += 200) {
      const page = await browse(kind, { facets: { stashId: ids.slice(at, at + 200) }, limit: 200, total: "none" });
      for (const item of page.items) found.add(item.id);
    }
    return ids.filter((id) => found.has(id));
  });
  const kinds: KindsService = {
    browse,
    visible,
    upsert: async (kind, items) => {
      if (kind !== SCENE) return raw.upsert(kind, items);
      const reviewed = await Promise.all(items.map((item) => isLocalSceneId(item.id) && !itemAllowed(item) ? reviewLocal(guarded, item) : item));
      const allowed = reviewed.filter(itemAllowed);
      const rejected = reviewed.filter((item) => !itemAllowed(item)).map(({ id }) => id);
      if (rejected.length) await raw.delete(kind, rejected);
      return allowed.length ? raw.upsert(kind, allowed) : 0;
    },
    delete: (kind, ids) => raw.delete(kind, ids),
    items: async (kind, cursor, limit) => {
      const page = await raw.items(kind, cursor, limit);
      return kind === SCENE ? reviewedPage(page) : page;
    },
    state: raw.state?.bind(raw),
    played: raw.played?.bind(raw),
    rate: raw.rate?.bind(raw),
  };
  rawKinds.set(kinds, raw);
  Object.defineProperty(guarded, "kinds", { value: kinds });
  return guarded;
}

const SWEEP = "marketplace/review-scenes";
const DAY = 24 * 60 * 60_000;
type Sweep = { cursor?: string; after?: number };
const readSweep = async (host: Host): Promise<Sweep> => JSON.parse((await host.kv.get(SWEEP)) ?? "{}");

export const reviewTask: Task = {
  id: "review-scenes",
  name: "Review stored scenes",
  periodMs: DAY,
  wanted: async (host, now) => now >= ((await readSweep(host)).after ?? 0) ? FIRST : null,
  runNow: async (host) => {
    await host.kv.delete(SWEEP);
    return true;
  },
  async step(host, now) {
    const raw = host.kinds && rawKinds.get(host.kinds);
    if (!raw) return { done: true, progress: "The catalogue is unavailable." };
    const sweep = await readSweep(host);
    const page = await raw.items(SCENE, sweep.cursor ?? "", 500);
    const stale = page.items.filter((item) => !itemAllowed(item)).map(({ id }) => id);
    if (stale.length) {
      await raw.delete(SCENE, stale);
      // Restart the import if it had already begun. Local files and viewer state use their own keys.
      if (await host.kv.get("catalogue/state")) await host.kv.delete("catalogue/state");
      await host.kv.delete("local/scene-shape");
    }
    await host.kv.put(SWEEP, JSON.stringify(page.nextCursor ? { cursor: page.nextCursor } : { after: now + DAY }));
    return { done: !page.nextCursor, progress: page.nextCursor ? "Reviewing stored scenes." : "Finished reviewing stored scenes." };
  },
};
