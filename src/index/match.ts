// A browse query asked of the parts of the Scene index: written once as sets of rows to take
// together (`Plan`), then taken in each part. The rules are Ether's (`testing/ether-facets.ts` says them in full).

import type { BrowseFacetAlt, Host, KindBrowseQuery } from "../host.ts";
import { SCENE_TYPE_FIELD } from "../catalogue/item.ts";
import { JAV_TAG, MOVIE_TAG, SOURCES_JAV_TAG, VR_TAG } from "../catalogue/type-tags.ts";
import { VR_TAGS } from "../catalogue/vr.ts";
import { etherShape, soughtWords, type SoughtWord } from "../browse/browse-match.ts";
import { byPart, carried, codeTwins, NOWHERE, othersOf, twinsAmong, type ByPart, type Place } from "./carried.ts";
import { AS_MARKED, chosen, type Chosen, chosenOf, isKept, listedAs, questionOf, withNamed } from "./chosen.ts";
import { keptAnswers } from "./kept.ts";
import { AS_ITS_ITEM, DEBUTS, LISTED_FIELDS, showsLooks, type ListedField } from "./row.ts";
import { ALL, among, both, listed, NONE, overlap, tallyOf, toBits, union, type Counted, type Rows } from "./rows.ts";
import type { IndexAsk } from "./scene-index.ts";
import type { IndexState } from "./state.ts";
import { ALSO_NAMED, anyOf, DATES, forGender, LISTED_SPAN, LOOK_GENDERS, NUMBERS, OWN_STASH_ID_NOT, PEOPLE, HELD_TERM, personKept, saysByGender, termOf, TEXTS, type Term } from "./terms.ts";

/** Rows of a part that one value asks for. */
type Atom =
  | { is: "term"; term: Term }
  /** The rows with a term and none of others. */
  | { is: "without"; term: Term; others: Term[] }
  | { is: "range"; field: string; lo: number; hi: number }
  | { is: "released"; lo: number; hi: number }
  | { is: "undated" }
  | { is: "year"; lo: number; hi: number }
  | { is: "ids"; ids: string[] }
  | { is: "words"; words: SoughtWord[] }
  /** The rows of JAVStash with all of them (`ALSO_NAMED`). */
  | { is: "alsoNamed"; words: SoughtWord[] }
  /** Every row of a source. */
  | { is: "source"; source: string }
  | { is: "not"; any: Atom[] };

/** Rows that have one of each of `all`, and none of `none`. */
interface Plan {
  all: Atom[][];
  /** Of each of `all`, what asks for a name or a word: a row listed for another is found by that one's too (`carried.ts`). */
  named: Atom[][];
  none: Atom[];
  /** Of `none`, what asks for a name. */
  leftOut: Atom[];
  /** Of `none`, what asks for a type: a row listed for another is left out by that one's too, as it is found by it. */
  typesOut: Atom[];
  /** What the answer is kept in memory by; none for a long list of ids, which is as quick to ask again. */
  key?: string;
}

interface Range {
  lo: number;
  hi: number;
}
/** A range as Ether writes one (`ParseIntRange`): `lo..hi` with an end left open, `<n`, `<=n`, `>n`, `>=n`. */
function askedRange(value: string): Range | null {
  const whole = (s: string) => (/^[+-]?\d+$/.test(s) ? Number(s) : NaN);
  const end = (text: string, sign: "<" | ">", open: number): number => {
    const t = text.trim();
    if (t === "") return open;
    if (t.startsWith(`${sign}=`)) return whole(t.slice(2).trim());
    if (t.startsWith(sign)) return whole(t.slice(1).trim()) + (sign === "<" ? -1 : 1);
    return whole(t);
  };
  const v = value.trim();
  const at = v.indexOf("..");
  let range: Range | undefined;
  if (at >= 0) {
    if (v === "..") return null;
    range = { lo: end(v.slice(0, at), ">", -Infinity), hi: end(v.slice(at + 2), "<", Infinity) };
  } else if (v.startsWith("<")) range = { lo: -Infinity, hi: end(v, "<", NaN) };
  else if (v.startsWith(">")) range = { lo: end(v, ">", NaN), hi: Infinity };
  return range && range.lo <= range.hi ? range : null;
}
/** What a value asks of a number: a range, or the number itself; with `dates`, a year is all its seconds. Null when it reads as neither. */
function numberAsked(value: string, dates: boolean): (Range & { plain?: true; year?: true }) | null {
  if (dates && /^[1-9]\d{3}$/.test(value)) return { lo: Date.UTC(+value, 0, 1) / 1000, hi: Date.UTC(+value + 1, 0, 1) / 1000 - 1, year: true };
  const range = askedRange(value);
  if (range) return range;
  return /^[+-]?\d+$/.test(value) ? { lo: Number(value), hi: Number(value), plain: true } : null;
}

const clean = (values: string[] | undefined): string[] => [...new Set((values ?? []).map((v) => v.trim()).filter((v) => v !== ""))];

/** The genders whose looks show. */
const shownGenders = (listed: string[]): string[] => LOOK_GENDERS.filter((g) => showsLooks(g, listed));

/** What a Tag of the plugin's asks that says a type, as `typeTagsOf` (`catalogue/scene-types.ts`) has it of an item. */
const TYPES: Record<string, () => Atom[]> = {
  [JAV_TAG]: () => [{ is: "source", source: "javstash" }, { is: "term", term: termOf(SCENE_TYPE_FIELD, "JAV") }, { is: "term", term: termOf("tags", SOURCES_JAV_TAG) }],
  [MOVIE_TAG]: () => [{ is: "term", term: termOf(SCENE_TYPE_FIELD, "Movie") }],
  [VR_TAG]: () => [...VR_TAGS].map((name) => ({ is: "term", term: termOf("tags", name) })),
};

/** What each value of a field asks; null for a list with nothing in it the field can hold. */
function atomsOf(field: string, values: string[], listed: string[]): Atom[] | null {
  const term = (f: string, v: string): Atom => ({ is: "term", term: termOf(f, v) });
  if (field === "released" || field === "year") {
    const asked = values.flatMap((v) => numberAsked(v, field === "released") ?? []);
    if (asked.length === 0) return null;
    return asked.flatMap(({ lo, hi, plain }): Atom[] => {
      // A row without one has 0 there, which only the number itself finds.
      const none: Atom[] = plain && lo === 0 ? [field === "released" ? { is: "undated" } : { is: "not", any: [{ is: "year", lo: 1, hi: Infinity }] }] : [];
      return [...none, field === "released" ? { is: "released", lo, hi } : { is: "year", lo: plain ? lo : Math.max(lo, 1), hi }];
    });
  }
  if (NUMBERS.has(field)) {
    const asked = values.flatMap((v) => numberAsked(v, DATES.has(field)) ?? []);
    return asked.length === 0 ? null : asked.map(({ lo, hi }) => ({ is: "range", field, lo, hi }));
  }
  if (PEOPLE.has(field)) {
    const genders = field === "featured" ? shownGenders(listed) : LOOK_GENDERS.filter((g) => g !== AS_ITS_ITEM);
    return values.flatMap((v) => {
      const name = personKept(v);
      return [...genders.map((g) => term(forGender("featured", g), name)), ...(field === "performers" ? [term("performers", name)] : [])];
    });
  }
  if (field === "tags") return values.flatMap((v) => (Object.hasOwn(TYPES, v) ? TYPES[v]!() : [term(field, v)]));
  if (field === ALSO_NAMED) return values.map((v) => ({ is: "alsoNamed", words: soughtWords(v).map(({ word }) => ({ word, starts: false })) }));
  if (field === "stashId") return [{ is: "ids", ids: values }];
  if (field === DEBUTS) {
    const debuts = shownGenders(listed).map((g) => termOf(forGender(DEBUTS, g), "yes"));
    return values.flatMap((v): Atom[] => (v === "yes" ? debuts.map((t) => ({ is: "term", term: t })) : v === "no" ? [{ is: "without", term: anyOf(DEBUTS), others: debuts }] : []));
  }
  if (saysByGender(field)) return values.flatMap((v) => shownGenders(listed).map((g) => term(forGender(field, g), v)));
  return TEXTS.has(field) ? values.map((v) => term(field, v)) : [];
}

/** The rows that have a value of a field. */
function anyAtoms(field: string, listed: string[]): Atom[] {
  const any = (f: string): Atom => ({ is: "term", term: anyOf(f) });
  if (field === "released") return [{ is: "released", lo: -Infinity, hi: Infinity }];
  if (field === "year") return [{ is: "year", lo: 1, hi: Infinity }];
  if (NUMBERS.has(field)) return [{ is: "range", field, lo: -Infinity, hi: Infinity }];
  if (field === "performers") return [...LOOK_GENDERS.filter((g) => g !== AS_ITS_ITEM).map((g) => any(forGender("featured", g))), any("performers")];
  if (field !== DEBUTS && saysByGender(field)) return shownGenders(listed).map((g) => any(forGender(field, g)));
  if (!TEXTS.has(field)) throw new Error(`the Scene index has no field "${field}"`);
  return [any(field)];
}

/** The fields that name what a Scene is of, as a search or a page of one does. */
const NAMED: ReadonlySet<string> = new Set([...PEOPLE, "performerIds", "studio", "network", "tags", ALSO_NAMED]);

const MANY_IDS = 50;

function planOf(query: KindBrowseQuery, listed: string[] = []): Plan {
  const { query: text, excludeQuery, sort: _s, desc: _d, cursor: _c, limit: _l, total: _t, ...asked } = query;
  const q = etherShape(asked);
  const plan: Plan = { all: [], named: [], none: [], leftOut: [], typesOut: [] };
  const must = (asked: { field: string; atoms: Atom[] }[]) => {
    plan.all.push(asked.flatMap(({ atoms }) => atoms));
    plan.named.push(asked.flatMap(({ field, atoms }) => (NAMED.has(field) ? atoms : [])));
  };
  const one = (field: string, values: string[]) => ({ field, atoms: atomsOf(field, values, listed) ?? [] });
  const fields = (m: Record<string, string[]> | undefined) => Object.entries(m ?? {}).map(([f, v]) => [f.trim(), clean(v)] as const).filter(([f, v]) => f !== "" && v.length > 0);
  for (const [field, values] of fields(q.facets)) must([one(field, values)]);
  for (const [field, values] of fields(q.allFacets)) for (const v of values) must([one(field, [v])]);
  for (const group of q.anyGroups ?? []) {
    const alts = ("any" in group ? group.any : [group as BrowseFacetAlt]).map((alt) => [alt.field, clean(alt.values)] as const).filter(([, v]) => v.length > 0);
    if (alts.length > 0) must(alts.map(([field, values]) => one(field, values)));
  }
  for (const [field, values] of fields(q.excludeFacets)) {
    const atoms = atomsOf(field, values, listed) ?? [];
    plan.none.push(...atoms);
    if (NAMED.has(field)) plan.leftOut.push(...atoms);
    if (field === "tags") plan.typesOut.push(...values.flatMap((v) => (Object.hasOwn(TYPES, v) ? TYPES[v]!() : [])));
  }
  for (const [field, empty] of Object.entries(q.empty ?? {})) {
    if (empty) plan.none.push(...anyAtoms(field, listed));
    else must([{ field: "", atoms: anyAtoms(field, listed) }]);
  }
  for (const word of soughtWords(text ?? "")) must([{ field: ALSO_NAMED, atoms: [{ is: "words", words: [word] }] }]);
  const without = soughtWords(excludeQuery ?? "");
  if (without.length > 0) plan.none.push({ is: "words", words: without });
  const ids = [...plan.all.flat(), ...plan.none].reduce((n, a) => n + (a.is === "ids" ? a.ids.length : 0), 0);
  if (ids <= MANY_IDS) plan.key = JSON.stringify([asked, text, excludeQuery, [...listed].sort()]);
  return plan;
}

type Places = (ids: string[]) => Map<number, number[]>;
/** A part as one question asks it: `own` has the rows of the question's terms, as the part itself says them. */
interface Asked {
  state: IndexState;
  i: number;
  own: Map<Term, Rows>;
  places: Places;
}

function rowsOf(asked: Asked, atom: Atom): Rows {
  const { state, i, own, places } = asked;
  const part = state.parts[i]!;
  const { n } = part;
  const term = (t: Term): Rows => state.term(i, t, own.get(t));
  switch (atom.is) {
    case "term":
      return term(atom.term);
    case "without":
      return among([term(atom.term)], atom.others.map(term), n);
    case "range":
      return part.range(atom.field, atom.lo, atom.hi);
    case "released":
      return part.releasedFrom(atom.lo, atom.hi);
    case "undated":
      return part.undated;
    case "year":
      return part.range("year", atom.lo, atom.hi);
    case "alsoNamed":
      return state.entries[i]!.source === "javstash" && atom.words.length > 0 ? among(atom.words.map((w) => state.word(i, w).anywhere), [], n) : NONE;
    case "source":
      return state.entries[i]!.source === atom.source ? ALL : NONE;
    case "words":
      return among(atom.words.map((w) => state.word(i, w).anywhere), [], n);
    case "ids": {
      const rows = Uint16Array.from(places(atom.ids).get(i) ?? []);
      const not = part.terms.rows(OWN_STASH_ID_NOT);
      // Of rows whose `stashId` is another than their own id, the field itself is asked.
      return not === NONE ? rows : union([among([rows], [not], n), ...part.terms.rowsOf(atom.ids.map((id) => termOf("stashId", id))).values()], n);
    }
    case "not":
      return among([], atom.any.map((a) => rowsOf(asked, a)), n);
  }
}
/** Every term some atoms ask for. */
const termsIn = (atoms: Atom[]): Term[] => atoms.flatMap((a) => (a.is === "term" ? [a.term] : a.is === "without" ? [a.term, ...a.others] : a.is === "not" ? termsIn(a.any) : []));

/** The rows of a part that pass a plan, as the sets to take together, those gone among them; null for none. `others`: for each of `plan.all`, the rows found by what another has. The terms first, as a part that lacks one is done with before anything else is read. */
function setsOf(state: IndexState, i: number, plan: Plan, places: Places, others: ByPart[]): { all: Rows[]; none: Rows[] } | null {
  const part = state.parts[i]!;
  // Ids are a few rows, looked up already: most parts have none of them.
  if (plan.all.some((any) => any.length === 1 && any[0]!.is === "ids" && part.terms.rows(OWN_STASH_ID_NOT) === NONE && !places(any[0]!.ids).has(i))) return null;
  const terms = termsIn([...plan.all.flat(), ...plan.none]);
  part.terms.look(terms);
  if (plan.all.some((any, at) => !others[at]!.has(i) && any.every((a) => a.is === "term" && !state.hasTerm(i, a.term)))) return null;
  const asked: Asked = { state, i, places, own: part.terms.rowsOf(terms) };
  const all: Rows[] = [];
  for (const [at, any] of plan.all.entries()) {
    const one = union([...any.map((a) => rowsOf(asked, a)), others[at]!.get(i) ?? NONE], part.n);
    if (one !== ALL && one.length === 0) return null;
    all.push(one);
  }
  return { all, none: plan.none.map((a) => rowsOf(asked, a)) };
}
function passing(state: IndexState, i: number, plan: Plan, places: Places, others: ByPart[]): Rows {
  const sets = setsOf(state, i, plan, places, others);
  return sets ? among(sets.all, sets.none, state.parts[i]!.n) : NONE;
}
/** The rows of a part that some atoms ask for. */
function rowsIn(state: IndexState, i: number, any: Atom[], places: Places): Rows {
  const { terms, n } = state.parts[i]!;
  const asked: Asked = { state, i, places, own: terms.rowsOf(termsIn(any)) };
  return union(any.map((a) => rowsOf(asked, a)), n);
}
/** For each of a plan's `all`, the rows it finds by what a row they are listed for has. */
const othersFound = (host: Host, state: IndexState, { named }: Plan, places: Places): ByPart[] =>
  named.map((any) => (any.length === 0 || codeTwins(state).size === 0 ? NOWHERE : state.once(`carried/${JSON.stringify(any)}`, () => carried(state, host, (i) => rowsIn(state, i, any, places)))));

/** What the ids a plan names say of rows listed for another: `back`, those named, that one not; `out`, the rows listed for those left out. */
function byIds(host: Host, state: IndexState, plan: Plan, places: Places): { back: ByPart; out: ByPart } {
  if (![...plan.all.flat(), ...plan.none].some((a) => a.is === "ids") || codeTwins(state).size === 0) return { back: NOWHERE, out: NOWHERE };
  const twinsOf = (ids: string[]) => {
    const at = places(ids);
    const twins = twinsAmong(state, (i) => Uint16Array.from(at.get(i) ?? []));
    const others = othersOf(state, host, twins);
    return { at, twins: [...twins].flatMap(([i, rows]) => [...rows].map((row) => ({ i, row, others: others.get(i * 65_536 + row) ?? [] }))) };
  };
  const back = plan.all.flatMap(([asked, ...more]) => {
    if (asked?.is !== "ids" || more.length > 0) return [];
    const { at, twins } = twinsOf(asked.ids);
    return twins.flatMap(({ i, row, others }) => (others.some(([j, other]) => at.get(j)?.includes(other)) ? [] : [[i, row] as const]));
  });
  const out = plan.none.flatMap((asked) => (asked.is === "ids" ? twinsOf(asked.ids).twins.flatMap(({ others }) => others) : []));
  return { back: byPart(back), out: byPart(out) };
}

/** What `make` gives of a part, kept by the question: a part does not change, and `said` names what later ones say of it. */
function keptAnswer(host: Host, state: IndexState, i: number, question: string | undefined, make: () => Counted): Counted {
  if (question === undefined) return make();
  const memory = keptAnswers(host);
  const key = `${state.entries[i]!.head[0]}/${state.said(i)}/${question}`;
  let answer = memory.get(key);
  if (!answer) {
    answer = make();
    const { rows, count } = answer;
    // A copy: a set may be a view of a larger buffer.
    if (rows !== ALL && rows.byteLength < rows.buffer.byteLength) answer = { rows: rows.slice(), count };
    memory.set(key, answer);
  }
  return answer;
}

/** The rows of each part of a state that a list has, and how many in all. */
export interface Matches {
  parts: Counted[];
  count: number;
}

/** A list's question made ready to ask of each part: its plans, and what the rows of its sources must pass. */
function asking(host: Host, state: IndexState, ask: Omit<IndexAsk, "query">) {
  const known = new Map<string[], Map<number, number[]>>();
  const places: Places = (ids) => {
    let at = known.get(ids);
    if (!at) known.set(ids, (at = state.places(ids)));
    return at;
  };
  const listed = ask.listed ?? [];
  const planned = (query: KindBrowseQuery) => {
    const plan = planOf(query, listed);
    return { plan, others: othersFound(host, state, plan, places), passed: new Map<number, Rows>(), leaves: new Map<number, Rows>() };
  };
  /** What an answer of a part is kept by. What other parts have a say in (`across`) is so in this state alone. */
  const keyIn = (i: number, { key }: Plan, across: ByPart[]): string | undefined => (key === undefined ? undefined : `${key}${across.some((rows) => rows.has(i)) ? `@${state.rev}` : ""}`);
  /** What a source's rows must pass is the same for list after list, so it is kept by itself. */
  const passingOf = (i: number, { plan, others, passed }: ReturnType<typeof planned>): Rows => {
    let rows = passed.get(i);
    if (!rows) passed.set(i, (rows = keptAnswer(host, state, i, keyIn(i, plan, others), () => ({ rows: passing(state, i, plan, places, others), count: 0 })).rows));
    return rows;
  };
  const leftOutOf = (i: number, { plan, leaves }: ReturnType<typeof planned>): Rows => {
    let rows = leaves.get(i);
    if (!rows) leaves.set(i, (rows = plan.leftOut.length === 0 ? NONE : rowsIn(state, i, plan.leftOut, places)));
    return rows;
  };
  const own = new Map(Object.entries(ask.sources ?? {}).map(([source, any]) => [source, any!.map(planned).map((p) => ({
    ...p,
    passing: (i: number) => passingOf(i, p),
    leftOut: (i: number) => leftOutOf(i, p),
  }))]));
  const of = (i: number) => (ask.sources ? own.get(state.entries[i]!.source) : []);
  return { places, planned, keyIn, of };
}

/** Of these rows, those a list has as another of their title: `chosen.ts`. */
export const listedFor = (host: Host, state: IndexState, rows: Iterable<Place>, ask: Omit<IndexAsk, "query">): Map<number, Place> => listedAs(state, rows, ask.heldOnly ?? [], ask.sources ? asking(host, state, ask).of : null);

/** The rows released as a question asks, where it asks for so few that they are soon gone into by themselves; null where it does not, or for too many. */
function fewReleased(state: IndexState, { all }: Plan): ByPart | null {
  const asked = all.flatMap((any) => (any.length === 1 && any[0]!.is === "released" ? [any[0]!] : []))[0];
  if (!asked) return null;
  const rows = new Map<number, Uint16Array>();
  let most = MOST_BY_DAYS;
  for (const [i, part] of state.parts.entries()) {
    const { rows: own, count } = both([part.releasedFrom(asked.lo, asked.hi)], [], part.n);
    if ((most -= count) < 0) return null;
    if (count > 0) rows.set(i, listed(own, count, part.n));
  }
  return rows;
}

/**
 * What a list asks of every title, which is kept (`chosen.ts`): without the queries that name Scenes, as those a Viewer touched are named. They change with
 * each Scene played or starred, and say something of those Scenes' titles alone.
 */
export function askOfEvery(ask: Omit<IndexAsk, "query">): { every: Omit<IndexAsk, "query">; named: string[] } {
  const all = Object.entries(ask.sources ?? {});
  const named = new Set(all.flatMap(([, any]) => any!.flatMap(({ facets }) => clean(facets?.stashId))));
  const rest = all.map(([source, any]) => [source, any!.filter(({ facets }) => clean(facets?.stashId).length === 0)] as const);
  return named.size === 0 || rest.some(([, any]) => any.length === 0) ? { every: ask, named: [] } : { every: { ...ask, sources: Object.fromEntries(rest) }, named: [...named] };
}
/** Works out what `chosen.ts` keeps of a list's question (`askOfEvery`). */
export function chooseFor(host: Host, state: IndexState, every: Omit<IndexAsk, "query">): Chosen {
  const question = questionOf(every);
  return state.once(`chosen/${question.upTo}/${question.key}`, () => chosen(host, state, question, every.heldOnly ?? [], asking(host, state, every).of));
}
function chosenFor(host: Host, state: IndexState, ask: Omit<IndexAsk, "query">, { places, of }: Pick<ReturnType<typeof asking>, "places" | "of">, plan: Plan): Chosen {
  const { every, named } = askOfEvery(ask);
  if (!isKept(host, state, questionOf(every))) {
    // A list of a few days waits for no other title.
    const some = fewReleased(state, plan);
    if (some) return chosenOf(state, some, ask.heldOnly ?? [], of);
  }
  const kept = chooseFor(host, state, every);
  return named.length === 0 ? kept : withNamed(state, kept, rowsNamed(state, named, places), ask.heldOnly ?? [], of);
}

/** Rows released in the days a list asks for that are gone into by themselves: two seconds of Ether's engine, where the whole takes ten. */
const MOST_BY_DAYS = 2_500;

/** Whether a list has some titles otherwise than the marks say. */
const isChosen = (state: IndexState, { sources, everyRow }: IndexAsk): boolean => sources !== undefined && everyRow !== true && codeTwins(state).size > 0;
/** The Scenes a question names, of which alone it is then. */
const idsNamed = ({ query }: IndexAsk): string[] => clean(query.facets?.stashId);
/** Whether a question goes by what is chosen of every title, which `chosen.ts` keeps. */
export const isOfEveryTitle = (state: IndexState, ask: IndexAsk): boolean => idsNamed(ask).length === 0 && isChosen(state, ask);

/** The rows some ids ask for, by part. */
const rowsNamed = (state: IndexState, ids: string[], places: Places): ByPart => new Map(state.parts.flatMap(({ n }, i): [number, Uint16Array][] => {
  const { rows, count } = both([rowsIn(state, i, [{ is: "ids", ids }], places)], [], n);
  return count > 0 ? [[i, listed(rows, count, n)]] : [];
}));

/** `withCodeTwins`: with the rows listed for another of their product code. */
export function matchesOf(host: Host, state: IndexState, ask: IndexAsk, withCodeTwins = false): Matches {
  const asked = asking(host, state, ask);
  const { places, planned, keyIn, of: ofPart } = asked;
  const { plan, others } = planned(ask.query);
  const { back, out } = byIds(host, state, plan, places);
  const ofType = plan.typesOut.length === 0 ? NOWHERE : carried(state, host, (i) => rowsIn(state, i, plan.typesOut, places));
  const heldOnly = ask.heldOnly ?? [];
  const names = idsNamed(ask);
  const titles = !isChosen(state, ask) ? AS_MARKED : names.length > 0 ? chosenOf(state, rowsNamed(state, names, places), heldOnly, ofPart) : chosenFor(host, state, ask, asked, plan);
  const isAll = plan.all.length + plan.none.length === 0 && heldOnly.length === 0 && !ask.everyRow && !withCodeTwins;
  /** The rows of a part this list has not, whatever they pass. */
  const unlisted = (i: number): Rows => {
    if (ask.everyRow) return state.absent(i);
    const { n } = state.parts[i]!;
    const shown = [withCodeTwins ? codeTwins(state).get(i) : back.get(i), titles.back.get(i)].flatMap((rows) => rows ?? []);
    const hidden = shown.length > 0 ? union([state.absent(i), both([state.hidden(i, heldOnly)], shown, n).rows], n) : state.unlisted(i, heldOnly);
    const not = titles.out.get(i);
    return not ? union([hidden, not], n) : hidden;
  };
  let count = 0;
  const parts = state.parts.map((part, i): Counted => {
    const of = ofPart(i);
    if (!of || part.n === 0) return { rows: NONE, count: 0 };
    const held = heldOnly.includes(state.entries[i]!.source);
    const keys = [keyIn(i, plan, [...others, back, out, ofType, titles.back, titles.out]), ...of.map((p) => keyIn(i, p.plan, p.others))];
    const question = keys.every((k) => k !== undefined) ? [...keys, held, [...heldOnly].sort().join(), Object.keys(ask.sources ?? {}).sort().join(), ask.everyRow ? "every" : withCodeTwins].join("|") : undefined;
    const found = isAll && of.length === 0 ? state.shown(i) : keptAnswer(host, state, i, question, () => {
      const sets = setsOf(state, i, plan, places, others);
      if (!sets) return { rows: NONE, count: 0 };
      const { all, none } = sets;
      if (of.length > 0) all.push(union(of.map((p) => p.passing(i)), part.n));
      if (held) all.push(state.term(i, HELD_TERM));
      return both(all, [...none, out.get(i) ?? NONE, ofType.get(i) ?? NONE, unlisted(i)], part.n);
    });
    count += found.count;
    return found;
  });
  return { parts, count };
}

const GROUPS_AT_ONCE = 200;
/** For each group of values, how many of the list's rows have any of them. */
export function countsOf(host: Host, state: IndexState, matches: Matches, groups: BrowseFacetAlt[][], listed: string[] = []): number[] {
  const asked = groups.map((any) => any.flatMap(({ field, values }) => atomsOf(field, clean(values), listed) ?? []));
  const counts = groups.map(() => 0);
  const places: Places = (ids) => state.places(ids);
  matches.parts.forEach(({ rows, count }, i) => {
    if (count === 0) return;
    const part = state.parts[i]!;
    // All that are asked for by terms alone are read at once, some hundreds at a time.
    for (let from = 0; from < asked.length; from += GROUPS_AT_ONCE) {
      const groups = asked.slice(from, from + GROUPS_AT_ONCE);
      const simple = (any: Atom[]): boolean => rows === ALL && any.length === 1 && any[0]!.is === "term" && !state.marked(i);
      part.terms.look(groups.flatMap(termsIn));
      const own = part.terms.rowsOf(groups.flatMap((any) => (simple(any) ? [] : termsIn(any))));
      groups.forEach((any, at) => {
        if (any.length === 0) return;
        const [one] = any;
        if (simple(any) && one!.is === "term") counts[from + at]! += part.terms.count(one!.term);
        else counts[from + at]! += overlap(rows, count, union(any.map((a) => rowsOf({ state, i, own, places }, a)), part.n), part.n);
      });
    }
  });
  const named = groups.map((any) => any.flatMap(({ field, values }) => (NAMED.has(field) ? atomsOf(field, clean(values), listed) ?? [] : [])));
  countOthers(host, state, matches, asked, named, places).forEach((n, at) => (counts[at]! += n));
  return counts;
}

/** For each group, how many of the list's rows are found by what one they are listed for has (`named`), and not by their own (`asked`). */
function countOthers(host: Host, state: IndexState, matches: Matches, asked: Atom[][], named: Atom[][], places: Places): number[] {
  const counts = asked.map(() => 0);
  const twins = codeTwins(state);
  if (twins.size === 0) return counts;
  // Each part is asked for all the groups at once: a read a group would be most of the time.
  const inPart = (i: number, groups: number[], atoms: Atom[][]) => {
    const { terms, n } = state.parts[i]!;
    const own = terms.rowsOf(groups.flatMap((at) => termsIn(atoms[at]!)));
    return (at: number): Rows => union(atoms[at]!.map((a) => rowsOf({ state, i, own, places }, a)), n);
  };
  const every = named.flatMap((any, at) => (any.length > 0 ? [at] : []));
  const found = every.map((): [number, Uint16Array][] => []);
  for (const [i, of] of twins) {
    const bits = toBits(of, state.parts[i]!.n);
    const rowsFor = inPart(i, every, named);
    every.forEach((at, k) => {
      const rows = rowsFor(at);
      if (rows !== ALL && rows.length === 0) return;
      const { rows: hits, count } = both([rows, bits], [], state.parts[i]!.n);
      if (count > 0) found[k]!.push([i, listed(hits, count, state.parts[i]!.n)]);
    });
  }
  const all = byPart(found.flat().flatMap(([i, rows]) => [...rows].map((row) => [i, row] as const)));
  const others = othersOf(state, host, all);
  const perPart = new Map<number, [at: number, rows: Uint16Array][]>();
  every.forEach((at, k) => {
    for (const [i, rows] of byPart(found[k]!.flatMap(([i, rows]) => [...rows].flatMap((row) => others.get(i * 65_536 + row) ?? [])))) {
      if (matches.parts[i]!.count === 0) continue;
      const have = perPart.get(i);
      if (have) have.push([at, rows]);
      else perPart.set(i, [[at, rows]]);
    }
  });
  for (const [i, groups] of perPart) {
    const rowsFor = inPart(i, groups.map(([at]) => at), asked);
    for (const [at, rows] of groups) counts[at]! += both([matches.parts[i]!.rows, rows], [rowsFor(at)], state.parts[i]!.n).count;
  }
  return counts;
}

/** Rows of the index for each share its values are gone through in. A share is had from every part, so many small ones cost more than their rows. */
const SHARE_ROWS = 131_072;
/** So many at least: a small index is gone through in steps too, as a large one is. */
const LEAST_SHARES = 4;

/** The values of a listed field that a list's rows have, with how many: those of the shares from `from` on, no other share begun past `until` (ms). */
export function valuesOf(state: IndexState, matches: Matches, field: ListedField, from: number, until: number): { values: string[]; counts: number[]; next: number | null } {
  const base = LISTED_FIELDS.indexOf(field) * LISTED_SPAN;
  const shares = Math.max(LEAST_SHARES, Math.ceil(state.size / SHARE_ROWS));
  const [values, counts]: [string[], number[]] = [[], []];
  const wanted = matches.parts.flatMap(({ rows, count }, i) => (count === 0 ? [] : [{ part: state.parts[i]!, rows: rows === ALL ? null : tallyOf(rows, count, state.parts[i]!.n) }]));
  // A name is kept in one or a few of the parts: in one of the large.
  const named = [...state.parts].sort((a, b) => b.n - a.n);
  let share = from;
  for (; share < shares && (share === from || Date.now() < until); share++) {
    const [lo, hi] = [base + Math.floor((share * LISTED_SPAN) / shares), base + Math.floor(((share + 1) * LISTED_SPAN) / shares)];
    const found = new Map<Term, number>();
    for (const { part, rows } of wanted) part.terms.countWithin(lo, hi, rows, found);
    for (const part of named) {
      if (found.size === 0) break;
      const { terms, names } = part.names(field, lo, hi);
      for (let i = 0; i < names.length; i++) {
        const n = found.get(terms[i]!);
        if (n === undefined) continue;
        values.push(names[i]!);
        counts.push(n);
        found.delete(terms[i]!);
      }
    }
  }
  return { values, counts, next: share < shares ? share : null };
}
