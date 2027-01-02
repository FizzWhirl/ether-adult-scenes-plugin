// JAV titles by their product code (`src/matching/jav-name.ts`, #305): what a Play searches for, which names are a title's, and which codes are
// read of a name. The labels are made up; the shapes are those of 5,000 of JAVStash's codes and of how Releases and files are named.

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { codesNamed, surelyCoded } from "../src/matching/jav-name.ts";
import { codeMatches, releaseMatchesScene, releaseVerdict, type SceneFacts } from "../src/matching/rule-f.ts";
import { checkPick } from "../src/matching/tiebreak.ts";
import { packQueries } from "../src/playback/pack-leads.ts";
import { ruleChoice } from "../src/playback/pack-rule.ts";
import { searchQueries } from "../src/playback/search.ts";

/** A title as JAVStash has it: in Japanese, its Performer with a Latin alias. */
const theirs = (code: string | null, over: Partial<SceneFacts> = {}): SceneFacts => ({
  title: "港の灯り Special Edition 夏の夜", studio: "港Studio", date: "2026-07-19", performers: ["灯台あかり", "Akari Todai"], credited: ["灯台あかり"], featured: ["灯台あかり"], code, jav: true, ...over,
});
/** The same as ThePornDB has it: in Latin letters. */
const latin = (code: string | null, over: Partial<SceneFacts> = {}) => theirs(code, { title: "Harbour Lights After Dark", studio: "Harbour", performers: ["Akari Todai"], credited: ["Akari Todai"], featured: ["Akari Todai"], ...over });

const judged = (code: string, yes: string[], no: string[], over: Partial<SceneFacts> = {}) => {
  for (const name of yes) assert.ok(releaseMatchesScene(theirs(code, over), name), `${code} is "${name}"`);
  for (const name of no) assert.ok(!releaseMatchesScene(theirs(code, over), name), `${code} is not "${name}"`);
};

describe("what a Play searches for, for a JAV title", () => {
  it("is its product code, in the spellings that are other words to an indexer, and nothing else", () => {
    const searched: Record<string, string[]> = {
      "QXZV-718": ["QXZV-718"],
      "QXZV-01": ["QXZV-01"],
      "QXZV-0275": ["QXZV-0275", "QXZV-275"],
      "3QXZV-0702": ["3QXZV-0702", "3QXZV-702"],
      "259QXZV-1234": ["259QXZV-1234", "QXZV-1234"],
      "021415_01-10mu": ["021415_01"],
      "050225-001-carib": ["050225-001"],
      n0995: ["n0995"],
      "QXZ-BF001": ["QXZ-BF001"],
      "QX2-PPV-1234567": ["QX2-PPV-1234567", "QX2PPV-1234567"],
      "1qxzv00209": ["QXZV-209"],
    };
    for (const [code, searches] of Object.entries(searched)) {
      assert.deepEqual(searchQueries(theirs(code)), searches);
      assert.deepEqual(searchQueries(latin(code)), searches);
      assert.deepEqual(packQueries(theirs(code)), [], "no Pack is named in Japanese letters");
    }
    assert.deepEqual(packQueries(latin("QXZV-718")), ["Akari Todai megapack", "Akari Todai pack"]);
  });

  it("is a Performer's Packs by their Latin name, and three Performers' of a compilation", () => {
    assert.deepEqual(packQueries(theirs("QXZV-718", { latin: { 灯台あかり: "Akari Todai" } })), ["Akari Todai megapack", "Akari Todai pack"]);
    assert.deepEqual(packQueries(theirs("QXZV-718", { latin: { 灯台あかり: "Akari" } })), [], "one word is others' name too");
    const many = ["一", "二", "Mio Quay", "四", "五"];
    const compilation = theirs("QXZV-718", { credited: many, featured: many, latin: { 一: "Ada Pier", 四: "Noa Dock", 五: "Rin Buoy" } });
    assert.deepEqual(packQueries(compilation), ["Ada Pier", "Mio Quay", "Noa Dock"].flatMap((name) => [`${name} megapack`, `${name} pack`]));
  });

  it("is what any Scene's is when its code is not read, or it is not known to be JAV", () => {
    for (const code of ["4017-238", null]) assert.deepEqual(searchQueries(latin(code)), searchQueries({ ...latin(code), jav: undefined }));
    const western = { ...latin("QXZV-718"), jav: undefined };
    assert.deepEqual(searchQueries(western).slice(0, 3), ["QXZV-718", "Harbour 26 07 19", "Akari Todai 26 07 19"]);
  });
});

describe("a JAV title's file in a Pack", () => {
  const pack = (...paths: string[]) => paths.map((path, index) => ({ index, path, size: 1_000 }));
  const chosen = (facts: SceneFacts, paths: string[], name?: string, pointed?: number) => ruleChoice(facts, pack(...paths), pointed, name).best?.path ?? null;
  const named = theirs("QXZV-718", { title: "港の灯り Cosplay Maniac", studio: "Harbour", studioAliases: [] });

  it("has its code, and is never another title's, whatever day, Studio and words that has", () => {
    const OTHERS = ["x/2026.07.19 QXZV-719 Harbour.mp4", "x/ABCD-400 Cosplay Maniac.mp4", "x/QXZV-719 Harbour Lights After Dark.mp4"];
    for (const facts of [named, latin("QXZV-718")]) {
      for (const other of OTHERS) assert.equal(chosen(facts, [other, "x/ABCD-111.mp4"]), null, other);
      assert.equal(chosen(facts, [...OTHERS, "x/qxzv00718.mp4"]), "x/qxzv00718.mp4");
    }
  });

  it("is not another's as the only file of the day in its Studio's Pack, as the one its indexer points at, or as a language model's pick", () => {
    const paths = ["x/2026.07.19 QXZV-719.mp4", "x/2026.07.01 ABCD-111.mp4"];
    assert.equal(chosen(latin("QXZV-718"), paths, "Harbour MegaPACK"), null);
    assert.equal(chosen(latin("QXZV-718"), ["x/ABCD-400 Harbour Lights After Dark.mp4"], undefined, 0), null);
    const files = pack("x/2026.07.19 QXZV-719 Harbour Lights.mp4");
    assert.equal(checkPick(latin("QXZV-718"), files[0]!, files).ok, false);
  });

  it("may be named by its title without a code, when that is in Latin letters", () => {
    const bare = "x/Harbour.26.07.19.Harbour Lights After Dark.mp4";
    assert.equal(chosen(latin("QXZV-718"), [bare, "x/ABCD-111.mp4"]), bare);
    assert.equal(chosen(named, ["x/Harbour.26.07.19.mp4", "x/ABCD-111.mp4"]), null);
  });
});

describe("the names of a JAV title", () => {
  it("carry its code, however it is padded, joined, tagged or subtitled", () => {
    judged("QXZV-718", [
      "QXZV-718", "[FHD] QXZV-718 港の灯り", "[FHD/6GB] QXZV-718 Akari Todai", "+++ [HD] QXZV-718 x", "site800.com@QXZV-718.mp4", "bbs-2048.com@QXZV-718", "QXZV-718@site", "poster@SITE001@QXZV-718", "QXZV-718 [1080p][x265-10bit]", "QXZV-718-UNCENSORED-LEAK", "QXZV-718-4K", "qxzv718.mp4", "qxzv00718.mp4", "1qxzv00718", "h_1100qxzv00718.mp4",
      "QXZV-718-C", "QXZV-718ch", "QXZV-718C.mp4", "QXZV-718-UC", "QXZV-718 uncensored leak", "QXZV-718_4K", "QXZV-718-1080p-GRP", "QXZV-718.1080p.HEVC-265", "QXZV-718 (2026)", "QXZV-718-2026-07-19", "QXZV 718 x", "QXZV-718 AI Upscaled", "QXZV-718 MP4-720", "QXZV-718 AAC-128",
    ], []);
  });

  it("are not its neighbours', a part's, a set's, a reissue's, or another's of the same label", () => {
    judged("QXZV-718", [], [
      "QXZV-719", "QXZV-718 QXZV-720", "QXZV-7180", "QXZV-1718", "QXZV-71", "AQXZV-718", "300QXZV-718", "QXZV-718AI", "QXZV-718B", "QXZV-718p x",
      "QXZV-718-A", "QXZV-718_B x", "QXZV-718-1", "QXZV-718_2 x", "QXZV-718-CD1", "QXZV-718 cd2", "QXZV-718 Part 2", "QXZV-718.disc1",
      "QXZV-718~722", "QXZV-718-722", "QXZV-701~718", "QXZV-718 + 719", "QXZV-718 QXZV-719", "QXZV-718 qxzv719", "ABCD-400 QXZV-718", "QXZV-718 (ABCD-400)", "Mega Pack QXZV-718",
      "QXZV-718 IMAGESET",
    ]);
  });

  it("may leave out a shop's digits before the label, and have no other shop's", () => {
    judged("259QXZV-1234", ["259QXZV-1234 x", "QXZV-1234 x", "[FHD] 259QXZV-1234-C", "qxzv1234.mp4"], ["300QXZV-1234", "59QXZV-1234", "QXZV-1235", "259QXZV-1234 300QXZV-1234"]);
    judged("QXZV-1234", [], ["259QXZV-1234 x"]);
    judged("3QXZV-0702", ["3QXZV-702 x", "3QXZV-0702", "13qxzv00702.mp4"], ["QXZV-702", "QXZV-0702"]);
  });

  it("have a number of two digits as the title writes it, or padded", () => {
    judged("QXZ-01", ["QXZ-01 x", "QXZ-001", "[DVD] qxz-01.avi"], ["QXZ 01 x", "QXZ01", "QXZ-010", "QXZ-1", "QXZ-01 QXZ-02", "QXZ-01-02"]);
    judged("QXZ-001", ["QXZ-001", "QXZ001"], ["QXZ-01", "QXZ 1"]);
  });

  it("have digits in the label where the title has them", () => {
    judged("QXZ-BF001", ["QXZ-BF001 x", "QXZBF-001", "QXZ-BF-001"], ["QXZ-001", "BF-001", "QXZ-BF002", "QXZ-AA001"]);
    judged("Q28-628", ["Q28-628 x", "q28-00628"], ["Q28-629", "Q-28628", "Q29-628"]);
    judged("n0995", ["Tokyo Harbour n0995", "Tokyo-Harbour-n0995-HD", "N0995.mp4"], ["n0996", "n09951", "0995", "xn0995"]);
  });

  it("may have a word joined to the code with a dash", () => {
    judged("QXZV-718", ["HD-QXZV-718", "Leaked-QXZV-718 x", "site2048.com-QXZV-718.mp4", "QX-QXZV-718ch"], ["HD-QXZV-719", "HD-QXZV-718 QXZV-719", "HD-AQXZV-718", "HD-QXZV-718-CD2"]);
  });

  it("have a label of two groups with dashes, spaces or none, and without the second before a long number", () => {
    judged("QX2-PPV-1234567", ["QX2-PPV-1234567 x", "QX2PPV-1234567", "QX2PPV 1234567 x", "QX2 PPV 1234567", "qx2-ppv_1234567.mp4", "QX2 1234567 x", "QX2-1234567", "QX2 PPV-1234567", "QX2_PPV-1234567"],
      ["QX2 PPV 1234568", "QX2-1234568", "QX2 PPV 1234567 QX2 PPV 1234568", "QX2 1234567 QX2 1234568", "QX2-PPV-1234567 QX2-1234568", "QX2 PPV 1234567 CD2", "QX2-PPV-1234567-2", "PPV-1234567", "1234567", "QX3-1234567", "QX2 PPV 1234567 ABCD-400"]);
    judged("QX2-PPV-12345", ["QX2-PPV-12345"], ["QX2-12345"]);
    // Sold again under a number of its own, with the title's code beside it; and a day.
    judged("QXZV-718", ["(Leaked) QX2 PPV 1234567 x [QXZV-718]", "QXZV-718 Ep3 XXX 20260719"], ["QX2-PPV-1234567 x [QXZV-718]"]);
  });

  it("are told from another's whose number looks like a year or a size", () => {
    judged("QXZV-2040", ["QXZV-2040 [8K]", "[1080p] QXZV-2040 x", "QXZV-2040"], ["QXZV-2041", "QXZV-2040 QXZV-2041"]);
    assert.deepEqual(releaseVerdict(latin("QXZV-2041"), "QXZV-2040 Akari Todai Harbour Lights After Dark"), { match: false, why: "another code" });
    judged("QXZV-718", ["QXZV-718 HARBOUR-2026", "QXZV-718-2160"], []);
  });

  it("of a site's day and number are not a later part's", () => {
    judged("011624_001-1pon", ["1Pondo 011624_001", "1Pondo 011624_001-1080p", "1Pondo 011624_001-2024", "1Pondo 011624_001 3P x"], ["1Pondo 011624_001-CD2", "011624_001-1pon-CD2", "011624_001-1pondo_2", "1Pondo 011624_001 cd1", "1Pondo 011624_001-2", "1Pondo 011624_001_B"], { studio: "一本道" });
    assert.ok(codeMatches(theirs("011624_001-1pon"), "x/1Pondo 011624_001-CD2.mp4", true), "a piece of the whole title in a Pack");
  });

  it("of a site's day and number say the site, before or after it", () => {
    judged("021415_01-10mu", ["10musume 021415_01", "[10musume] 021415_01 x", "10musume.com_021415_01.mp4", "021415_01-10mu", "021415_01-10mu-1080p", "021415_01-10musume-1080p", "天然むすめ 021415_01"],
      ["021415_01", "021415_01 x", "021415_001-1pon", "1pondo 021415_01", "021415_01-paco", "Caribbeancom 021415-01", "021415-01", "10musume 021415_02", "10musume 021515_01", "10musume 021415_01 021415_02", "10musume QXZV-718 021415_01"], { studio: "天然むすめ" });
    judged("010213-798-carib", ["Caribbeancom 010213-798", "Caribbeancom 010213_798", "Carib-010213-798-FHD", "caribbeancom-010213-798.mp4", "010213-798-carib-1080p", "カリビアンコム 010213-798"],
      ["Caribbeancompr 010213-798", "caribpr-010213-798", "Caribbeancom Premium 010213-798", "010213_798-mura", "カリビアンコムプレミアム 010213-798", "カリビアンコム プレミアム 010213-798", "Caribbeancompr カリビアンコム プレミアム 010213_798 x", "Caribbeancompr カリビアンコム 010213_798 プレミアム x", "Caribbeancompr 010213_798 カリビアンコム プレミアム 010213_798", "010213-798", "1pondo 010213-798", "Pacopacomama 010213-798"], { studio: "カリビアンコム" });
    judged("010213_798-caribpr", ["Caribbeancompr 010213_798", "Caribbeancom Premium 010213_798", "カリビアンコム プレミアム 010213_798", "Caribbeancompr カリビアンコム プレミアム 010213_798 x"], ["Caribbeancom 010213_798", "1pondo Premium 010213_798"], { studio: "カリビアンコムプレミアム" });
    // Caribbeancom's own number of that day, and a Performer whose name begins as the site does.
    judged("010213_798-mura", ["Muramura 010213_798", "010213_798-mura", "muramura.tv 010213_798"], ["Caribbeancom 010213-798", "Caribbeancom 010213_798", "1pondo 010213_798 Murakami Rin", "Murakami Rin 010213_798", "010213_798 Murata"], { studio: "ムラムラ" });
    judged("010213_798-paco", ["Pacopacomama 010213_798"], ["Paco 010213_799", "Pacific 010213_798"], { studio: "パコパコママ" });
  });

  it("without a code are never one's in Japanese letters, whatever Latin words it has", () => {
    const name = "Akari Todai Special Edition XXX 1080p";
    assert.ok(releaseMatchesScene({ ...theirs("QXZV-718"), jav: undefined }, name), "as another Scene it would be");
    assert.deepEqual(releaseVerdict(theirs("QXZV-718"), name), { match: false, why: "title" });
  });

  it("without a code are judged by their words for a title in Latin letters, and with another's code refused", () => {
    assert.ok(releaseMatchesScene(latin("QXZV-718"), "Akari Todai Harbour Lights After Dark XXX 1080p"));
    assert.deepEqual(releaseVerdict(latin("QXZV-718"), "QXZV-719 Akari Todai Harbour Lights After Dark"), { match: false, why: "another code" });
  });

  it("of a Pack's files may be a part of the title, in a folder of many", () => {
    for (const path of ["Todai QXZV-701~750/QXZV-718.mp4", "QXZV-718/qxzv-718-1.mp4", "x/QXZV-718-A.mp4"]) assert.ok(codeMatches(theirs("QXZV-718"), path, true), path);
    for (const path of ["Todai/QXZV-719.mp4", "QXZV-718/QXZV-719.mp4"]) assert.ok(!codeMatches(theirs("QXZV-718"), path, true), path);
  });

  it("are judged as before for a Scene not known to be JAV", () => {
    const western = { ...latin("QXZV-718"), jav: undefined };
    for (const name of ["QXZV-718-A x", "QXZV-718 QXZV-719"]) assert.ok(releaseMatchesScene(western, name), name);
    assert.ok(!releaseMatchesScene(western, "QXZV-718ch"));
  });
});

describe("the codes a name may carry", () => {
  const keys = (name: string) => codesNamed(name).map((c) => c.key);
  it("are read anywhere with a dash, and at the start without one", () => {
    const read: Record<string, string[]> = {
      "[FHD] QXZV-718 x": ["qxzv-718"], "[QXZV-718] Harbour 12": ["qxzv-718"], "site800.com@QXZV-0718ch.mp4": ["qxzv-718"], "Akari Todai QXZV-718": ["qxzv-718"], "[4K] qxzv00718.mp4": ["qxzv-718"], "1qxzv00718": ["qxzv-718"], qxzv718: ["qxzv-718"],
      "259QXZV-1234": ["259qxzv-1234"], "QXZ-BF001": ["qxzbf-1"], "QXZ-01": ["qxz-1"], "10musume 021415_01": ["021415_01"], "Carib-010213-798": ["010213_798"], "Tokyo Harbour n0995": ["n-995"], "QX2PPV-1234567 x": ["qx2ppv-1234567"], "QX2-PPV-1234567": ["qx2ppv-1234567"], "VOD-033 x": ["vod-33"],
      "QX2PPV 1234567 x": ["qx2ppv-1234567"], "[x] QX2 PPV 123456 x": ["qx2ppv-123456"], "qx2-ppv_1234567.mp4": ["qx2ppv-1234567"], "HD-QXZV-718": ["qxzv-718", "hdqxzv-718"], "QXZV-2040 [8K]": ["qxzv-2040"], "[QXZV-2040] x": ["qxzv-2040"], "QXZV-2040ch": ["qxzv-2040"], "HD-QXZV-718 (QXZV-718)": ["qxzv-718", "hdqxzv-718"], "QXZV-718 [HD-QXZV-718]": ["qxzv-718", "hdqxzv-718"], "QX2 PPV-1234567": ["qx2ppv-1234567"], "[x264-1080] x": [], "[HEVC-2160] x": [], "[1080p] QXZV-1080": ["qxzv-1080"],
      "Harbour QXZV-2026 x": [], "HARBOUR-2026-07-19 x": [], "HARBOUR-2026.07.19 x": [], "Harbour MP4 XXX 1234567": [], "Harbour Lights MP4-720": [],
      "QXZV-718 QXZV-719": ["qxzv-718", "qxzv-719"], "QXZV-718 QXZV-719 QXZV-720": [], "QXZV-720 x": ["qxzv-720"], "QXZV-264": ["qxzv-264"], "Harbour Lights Part-01": [],
      "Harbour Lights 1080p": [], "Harbour.26.12.10.Akari.Todai.XXX.1080p.HEVC-265": [], "Harbour-2025 x": [], "x264-1080": [], "Akari Todai Harbour Lights": [],
    };
    for (const [name, codes] of Object.entries(read)) assert.deepEqual(keys(name), codes, name);
  });

  it("are surely a file's when it starts with one in capitals and no date follows", () => {
    for (const name of ["QXZV-718", "[FHD] QXZV-718ch x", "site800.com@QXZV-718", "259QXZV-1234", "FC2-PPV-1234567", "FC2 PPV 1234567", "FC2PPV 1234567 x"]) assert.ok(surelyCoded(name), name);
    for (const name of ["Lydia-Harbour-Video-001", "scene-001", "HARBOUR-305.16.06.24", "Harbour QXZV-718", "QXZV-18", "2026-12-28 Harbour"]) assert.ok(!surelyCoded(name), name);
  });

  it("are asked for as the name writes them, and as sources pad them", () => {
    const [shop] = codesNamed("qxzv00718.mp4");
    assert.deepEqual(shop, { key: "qxzv-718", spelled: ["QXZV-718"], words: ["QXZV-718", "QXZV-0718"] });
    assert.deepEqual(codesNamed("QXZ-001")[0]!.spelled, ["QXZ-001", "QXZ-01"]);
    assert.deepEqual(codesNamed("10musume 021415_01")[0]!.spelled, [], "the site's ending is not in the name");
  });
});
