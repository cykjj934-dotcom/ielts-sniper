import fs from "fs";
import path from "path";
import {
  ErrorRootCauseCategory,
  MistakeDiagnosisResult,
  ParaphrasePair,
  RewriteCoachResult,
  RewrittenSentenceItem,
  TrackType,
  TrapWarning,
  WordEnrichmentResult,
  XRayAnalysisResult,
  XRaySegment,
} from "@/types";
import { EXTENDED_BULK_PACK, INITIAL_ICEBREAKER_SEED } from "./seed-data";

interface CompactLexicon {
  // [ph, cn, lv, rt, rw, sy, dsKey, homo, conf]
  words: Record<string, [string, string, number, string, string, string, string, string, string]>;
  inflections: Record<string, string>;
  xref: Record<string, string>;
}

let cachedLexicon: CompactLexicon | null = null;

export function getOfflineLexicon(): CompactLexicon {
  if (cachedLexicon) return cachedLexicon;
  try {
    const filePath = path.join(process.cwd(), "src", "data", "offline-lexicon.json");
    if (fs.existsSync(filePath)) {
      cachedLexicon = JSON.parse(fs.readFileSync(filePath, "utf8")) as CompactLexicon;
      return cachedLexicon;
    }
  } catch {
    // Fallback empty structure if file missing
  }
  cachedLexicon = { words: {}, inflections: {}, xref: {} };
  return cachedLexicon;
}

const IRREGULAR_LEMMAS: Record<string, string> = {
  was: "be",
  were: "be",
  been: "be",
  am: "be",
  is: "be",
  are: "be",
  had: "have",
  has: "have",
  did: "do",
  does: "do",
  went: "go",
  gone: "go",
  took: "take",
  taken: "take",
  made: "make",
  came: "come",
  saw: "see",
  seen: "see",
  knew: "know",
  known: "know",
  grew: "grow",
  grown: "grow",
  rose: "rise",
  risen: "rise",
  fell: "fall",
  fallen: "fall",
  led: "lead",
  held: "hold",
  built: "build",
  spent: "spend",
  sent: "send",
  kept: "keep",
  left: "leave",
  lost: "lose",
  found: "find",
  brought: "bring",
  thought: "think",
  bought: "buy",
  caught: "catch",
  taught: "teach",
  sought: "seek",
  wrote: "write",
  written: "write",
  drove: "drive",
  driven: "drive",
  chose: "choose",
  chosen: "choose",
  spoke: "speak",
  spoken: "speak",
  broke: "break",
  broken: "break",
  phenomena: "phenomenon",
  criteria: "criterion",
  analyses: "analysis",
  hypotheses: "hypothesis",
  theses: "thesis",
  crises: "crisis",
  fungi: "fungus",
  cacti: "cactus",
  stimuli: "stimulus",
  larvae: "larva",
  algae: "alga",
  bacteria: "bacteria",
  data: "data",
  species: "species",
  series: "series",
  children: "child",
  mice: "mouse",
  teeth: "tooth",
  feet: "foot",
};

const STOPWORDS = new Set([
  "the", "a", "an", "and", "or", "but", "in", "on", "at", "to", "for", "of",
  "with", "by", "from", "as", "into", "about", "than", "after", "before",
  "between", "under", "over", "through", "during", "without", "within",
  "is", "are", "was", "were", "be", "been", "being", "have", "has", "had",
  "do", "does", "did", "will", "would", "can", "could", "may", "might",
  "shall", "should", "must", "this", "that", "these", "those", "it", "its",
  "they", "them", "their", "we", "us", "our", "you", "your", "he", "him",
  "his", "she", "her", "who", "whom", "whose", "which", "where", "when",
  "why", "how", "not", "no", "nor", "so", "too", "very", "just", "more",
  "most", "some", "any", "each", "every", "all", "both", "few", "many",
  "much", "other", "another", "such", "only", "own", "same", "also", "even",
]);

const LISTENING_SURVIVAL_SET = new Set([
  "accommodation", "government", "environment", "schedule", "maintenance",
  "insurance", "colleague", "facilities", "questionnaire", "assessment",
  "bibliography", "curriculum", "laboratory", "exhibition", "souvenir",
  "brochure", "itinerary", "reception", "deposit", "receipt", "certificate",
  "symptom", "nutrition", "ingredient", "bacteria", "oxygen", "predator",
  "migration", "erosion", "agriculture", "sustainable", "consequence",
  "phenomenon", "adolescent", "opportunity", "financial", "efficient",
  "guarantee", "therefore", "whereas", "although", "scholarship",
  "refreshment", "pharmacy", "vegetarian", "anniversary", "library",
  "restaurant", "secretary", "committee", "calendar", "temperature",
  "vegetable", "wednesday", "february", "avenue", "museum", "theatre",
  "passenger", "luggage", "passport", "embassy", "appointment", "medicine",
]);

// High-frequency IELTS Synonym Clusters for instant offline matching
const IELTS_SYNONYM_CLUSTERS: string[][] = [
  ["undermine", "weaken", "erode", "impair", "compromise", "damage"],
  ["deteriorate", "worsen", "decline", "degrade", "degeneration"],
  ["exacerbate", "aggravate", "intensify", "compound", "worsen"],
  ["alleviate", "mitigate", "ease", "relieve", "lessen", "reduce"],
  ["hinder", "impede", "obstruct", "hamper", "inhibit", "curb", "restrict", "curtail"],
  ["trigger", "prompt", "spark", "induce", "provoke", "cause", "lead", "generate"],
  ["foster", "promote", "facilitate", "encourage", "stimulate", "bolster", "reinforce"],
  ["stem", "originate", "arise", "derive", "result", "attribute", "ascribe"],
  ["fluctuate", "vary", "oscillate", "shift", "change", "erratic"],
  ["discrepancy", "disparity", "inconsistency", "mismatch", "difference", "gap"],
  ["supersede", "supplant", "replace", "displace", "obsolete", "outdated"],
  ["refute", "disprove", "rebut", "contradict", "challenge", "dismiss"],
  ["corroborate", "substantiate", "confirm", "verify", "validate", "prove", "bolster"],
  ["ubiquitous", "pervasive", "prevalent", "widespread", "common", "universal"],
  ["scarce", "rare", "sparse", "insufficient", "shortage", "deplete", "dwindle"],
  ["abundant", "plentiful", "ample", "proliferate", "thrive", "flourish", "soar"],
  ["negligible", "minimal", "trivial", "insignificant", "minor", "slight"],
  ["substantial", "considerable", "significant", "marked", "dramatic", "plummet"],
  ["viable", "feasible", "practical", "workable", "achievable"],
  ["vulnerable", "susceptible", "prone", "fragile", "exposed"],
  ["indigenous", "native", "local", "endemic", "aboriginal"],
  ["mandatory", "compulsory", "obligatory", "required", "stringent", "strict"],
  ["exclusively", "solely", "only", "merely", "entirely"],
  ["predominantly", "primarily", "mainly", "chiefly", "largely", "mostly"],
  ["overlook", "neglect", "ignore", "omit", "disregard"],
  ["perceive", "discern", "detect", "recognize", "identify", "observe"],
  ["resemble", "mimic", "imitate", "replicate", "similar", "like"],
  ["offset", "counterbalance", "compensate", "neutralize"],
];

export function normalizeWordToken(raw: string): string {
  return raw.replace(/^[^a-zA-Z]+|[^a-zA-Z]+$/g, "");
}

export function lemmatizeWord(raw: string): string {
  const clean = normalizeWordToken(raw).toLowerCase();
  if (!clean || clean.length <= 2) return clean;
  if (IRREGULAR_LEMMAS[clean]) return IRREGULAR_LEMMAS[clean];

  const lex = getOfflineLexicon();
  if (lex.words[clean]) return clean;
  if (lex.inflections[clean]) return lex.inflections[clean];

  // Deterministic morphological suffix stripping
  if (clean.endsWith("ies") && clean.length > 4) {
    const cand = clean.slice(0, -3) + "y";
    if (lex.words[cand]) return cand;
  }
  if (clean.endsWith("ied") && clean.length > 4) {
    const cand = clean.slice(0, -3) + "y";
    if (lex.words[cand]) return cand;
  }
  if (clean.endsWith("ing") && clean.length > 5) {
    const base = clean.slice(0, -3);
    if (lex.words[base]) return base;
    if (lex.words[base + "e"]) return base + "e";
    if (base.length >= 3 && base[base.length - 1] === base[base.length - 2]) {
      const undoubled = base.slice(0, -1);
      if (lex.words[undoubled]) return undoubled;
    }
  }
  if (clean.endsWith("ed") && clean.length > 4) {
    const base = clean.slice(0, -2);
    if (lex.words[base]) return base;
    if (lex.words[clean.slice(0, -1)]) return clean.slice(0, -1); // e.g. undermined -> undermine
    if (base.length >= 3 && base[base.length - 1] === base[base.length - 2]) {
      const undoubled = base.slice(0, -1);
      if (lex.words[undoubled]) return undoubled;
    }
  }
  if (clean.endsWith("es") && clean.length > 4) {
    const base = clean.slice(0, -2);
    if (lex.words[base]) return base;
    if (lex.words[clean.slice(0, -1)]) return clean.slice(0, -1);
  }
  if (clean.endsWith("s") && !clean.endsWith("ss") && !clean.endsWith("us") && !clean.endsWith("is")) {
    const base = clean.slice(0, -1);
    if (lex.words[base]) return base;
  }
  return clean;
}

export function detectSkipWarning(clickedWord: string, sentence: string): string | null {
  const token = normalizeWordToken(clickedWord);
  if (!token || token.length <= 1) return "符号或单字母无需入库";

  const lower = token.toLowerCase();
  if (STOPWORDS.has(lower)) {
    return "基础功能词/高频虚词，不建议占用冲刺记忆配额";
  }

  // Check if Latin binomial taxonomy (e.g., Homo sapiens, -aceae, -idae)
  if (/(aceae|idae|iformes|ensis|vulgaris|sapiens)$/i.test(token)) {
    return "疑似拉丁学名/生物分类专有名词（雅思阅读直接用首字母定位即可，无需背诵）";
  }

  // Check mid-sentence capitalized proper noun not in core IELTS lexicon
  const trimmedSent = sentence.trim();
  const startsSentence =
    trimmedSent.startsWith(token) ||
    trimmedSent.startsWith(`"${token}`) ||
    trimmedSent.startsWith(`'${token}`);

  if (/^[A-Z][a-z]{2,}$/.test(token) && !startsSentence) {
    const lex = getOfflineLexicon();
    const lemma = lemmatizeWord(token);
    if (!lex.words[lemma]) {
      return `「${token}」疑似人名/地名/纪元专有名词，阅读中做大写定位词即可，建议跳过`;
    }
  }

  return null;
}

function extractConciseContextualMeaning(rawCn: string, word: string, sentence: string): string {
  if (!rawCn) return "结合真题原句理解语境义";
  // Guess likely POS in sentence
  const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const verbHint = new RegExp(`\\b(to|can|could|may|might|will|would|must|has|have|had)\\s+(?:\\w+ly\\s+)?${escaped}\\b`, "i").test(sentence) ||
    /(ed|ing)$/i.test(word);
  const adjHint = new RegExp(`\\b(a|an|the|very|more|most|remain|remains|remained|become|became|is|are|was|were)\\s+(?:\\w+ly\\s+)?${escaped}\\b`, "i").test(sentence);

  const lines = rawCn
    .split(/[；;\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  let chosen = lines[0] || rawCn;
  if (verbHint) {
    const vLine = lines.find((l) => /^(v\.|vt\.|vi\.)/i.test(l));
    if (vLine) chosen = vLine;
  } else if (adjHint) {
    const aLine = lines.find((l) => /^(a\.|adj\.)/i.test(l));
    if (aLine) chosen = aLine;
  }

  // Strip POS prefix & parenthetical clutter, keep first 1-2 crisp senses <= 12 chars
  const cleaned = chosen
    .replace(/^[a-z]+\.\s*/i, "")
    .replace(/（[^）]*）|\([^)]*\)|\[[^\]]*\]/g, "")
    .split(/[，,、；;]/g)
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && !/人名|地名|姓氏/.test(s));

  if (cleaned.length === 0) return chosen.slice(0, 12);
  let out = cleaned[0];
  if (cleaned[1] && out.length + 1 + cleaned[1].length <= 12) {
    out = `${out}；${cleaned[1]}`;
  }
  return out.slice(0, 12);
}

function lookupSynonymsForLemma(lemma: string, lexSy: string): string[] {
  const result = new Set<string>();
  for (const cluster of IELTS_SYNONYM_CLUSTERS) {
    if (cluster.includes(lemma)) {
      for (const item of cluster) {
        if (item !== lemma) result.add(item);
      }
    }
  }
  if (lexSy) {
    for (const part of lexSy.split(/[,;/]+/)) {
      const s = part.trim();
      if (s && s.toLowerCase() !== lemma) result.add(s);
    }
  }
  return Array.from(result).slice(0, 4);
}

function buildRoughChineseSentenceHint(sentence: string): string {
  const lex = getOfflineLexicon();
  const tokens = sentence.match(/[a-zA-Z]{3,}/g) || [];
  const glosses: string[] = [];
  const seen = new Set<string>();

  for (const tok of tokens) {
    const lem = lemmatizeWord(tok);
    if (STOPWORDS.has(lem) || seen.has(lem)) continue;
    seen.add(lem);
    const entry = lex.words[lem];
    if (entry && entry[1]) {
      const brief = extractConciseContextualMeaning(entry[1], tok, sentence).split("；")[0];
      if (brief && brief.length <= 6) {
        glosses.push(`${tok}(${brief})`);
      }
    }
    if (glosses.length >= 5) break;
  }
  if (glosses.length === 0) {
    return "【离线语境锚定】聚焦主句谓语与关键词，可在设置中接入API解锁整句精译";
  }
  return `【离线词汇锚点】${glosses.join(" · ")}`;
}

export function enrichWordOffline(clickedWord: string, sentence: string): WordEnrichmentResult {
  const surfaceForm = normalizeWordToken(clickedWord) || clickedWord.trim();
  const lemma = lemmatizeWord(surfaceForm);
  const skipWarning = detectSkipWarning(surfaceForm, sentence);

  // 1. First check curated IELTS Seed & Extended Pack for gold-standard definitions
  const allCurated = [...INITIAL_ICEBREAKER_SEED, ...EXTENDED_BULK_PACK];
  const curatedHit = allCurated.find(
    (c) => c.lemma.toLowerCase() === lemma || c.surfaceForm.toLowerCase() === surfaceForm.toLowerCase()
  );

  const lex = getOfflineLexicon();
  const lexHit = lex.words[lemma] || lex.words[surfaceForm.toLowerCase()];

  const ph = curatedHit?.ipa || (lexHit?.[0] ? `/${lexHit[0]}/` : "");
  const contextualMeaningZh =
    curatedHit?.contextualMeaningZh ||
    (lexHit?.[1] ? extractConciseContextualMeaning(lexHit[1], surfaceForm, sentence) : "结合原句语境识记");

  const sentenceTranslationZh =
    curatedHit && curatedHit.contextSentence.trim() === sentence.trim()
      ? curatedHit.sentenceTranslationZh
      : buildRoughChineseSentenceHint(sentence);

  const ieltsSynonyms =
    curatedHit?.ieltsSynonyms?.length
      ? curatedHit.ieltsSynonyms
      : lookupSynonymsForLemma(lemma, lexHit?.[5] || "");

  const lv = lexHit?.[2] ?? 3;
  const recommendedTrack: TrackType =
    curatedHit?.track ||
    (LISTENING_SURVIVAL_SET.has(lemma) || (lv <= 2 && lemma.length >= 5 && lemma.length <= 13 && !/(tion|sion|ics|ology)$/.test(lemma) && /^(accom|govern|environ|sched|maint|insur|colleag|facil|assess|curric|exhib|rec|symp|nutr|sust|conseq|phenom|opportun|financ|effic|guarant)/.test(lemma))
      ? "ACTIVE_SPELL"
      : "RECOGNIZE_ONLY");

  const wordRoot = lexHit?.[3]
    ? `${lexHit[3]}${lexHit[4] ? ` (同根: ${lexHit[4].split(",").slice(0, 3).join(", ")})` : ""}`
    : "";
  const homophones = lexHit?.[7] ? lexHit[7].split(",").filter(Boolean) : [];
  const confusables = lexHit?.[8] ? lexHit[8].split(",").filter(Boolean) : [];
  const dsKey = lexHit?.[6] || "";
  const nuanceNote = dsKey && lex.xref[dsKey] ? lex.xref[dsKey] : "";

  return {
    surfaceForm,
    lemma,
    pos: surfaceForm.endsWith("ly") ? "ADV" : /(ed|ing)$/.test(surfaceForm) ? "VERB" : "NOUN",
    itemType: surfaceForm.includes(" ") ? "phrasal_verb" : "word",
    ipa: ph,
    contextualMeaningZh,
    sentenceTranslationZh,
    ieltsSynonyms,
    recommendedTrack,
    skipWarning,
    wordRoot,
    homophones,
    confusables,
    nuanceNote,
    isPolysemyTrap: /^(address|novel|subject|yield|harbor|fine|account|means|terms|findings)$/i.test(lemma),
    frequencyBand: recommendedTrack === "ACTIVE_SPELL" ? "IELTS-179" : lv <= 2 ? "NGSL-2K" : "NAWL-Academic",
    engine: "WINK_LEXICON",
  };
}

// ============================================================================
// MODULE C: DETERMINISTIC OFFLINE 3-SECOND SYNTACTIC X-RAY DISSECTOR
// ============================================================================

const AUX_AND_COPULA = new Set([
  "is", "are", "was", "were", "has", "have", "had",
  "can", "could", "may", "might", "must", "will", "would", "should", "shall",
  "do", "does", "did", "remain", "remains", "remained", "become", "becomes", "became",
  "prove", "proved", "proves", "appear", "appears", "appeared", "seem", "seems", "seemed",
]);

const ACADEMIC_FINITE_VERBS = new Set([
  "undermine", "undermines", "undermined", "deteriorate", "deteriorates", "deteriorated",
  "exacerbate", "exacerbates", "exacerbated", "deplete", "depletes", "depleted",
  "impair", "impairs", "impaired", "erode", "erodes", "eroded",
  "hinder", "hinders", "hindered", "impede", "impedes", "impeded",
  "curb", "curbs", "curbed", "curtail", "curtails", "curtailed",
  "inhibit", "inhibits", "inhibited", "alleviate", "alleviates", "alleviated",
  "mitigate", "mitigates", "mitigated", "trigger", "triggers", "triggered",
  "prompt", "prompts", "prompted", "foster", "fosters", "fostered",
  "facilitate", "facilitates", "facilitated", "stem", "stems", "stemmed",
  "attribute", "attributes", "attributed", "accelerate", "accelerates", "accelerated",
  "bolster", "bolsters", "bolstered", "reinforce", "reinforces", "reinforced",
  "yield", "yields", "yielded", "induce", "induces", "induced",
  "proliferate", "proliferates", "proliferated", "thrive", "thrives", "thrived",
  "fluctuate", "fluctuates", "fluctuated", "diverge", "diverges", "diverged",
  "converge", "converges", "converged", "coincide", "coincides", "coincided",
  "supersede", "supersedes", "superseded", "supplant", "supplants", "supplanted",
  "refute", "refutes", "refuted", "corroborate", "corroborates", "corroborated",
  "substantiate", "substantiates", "substantiated", "scrutinize", "scrutinizes", "scrutinized",
  "postulate", "postulates", "postulated", "overlook", "overlooks", "overlooked",
  "dismiss", "dismisses", "dismissed", "advocate", "advocates", "advocated",
  "perceive", "perceives", "perceived", "discern", "discerns", "discerned",
  "manifest", "manifests", "manifested", "conceal", "conceals", "concealed",
  "obscure", "obscures", "obscured", "allocate", "allocates", "allocated",
  "compile", "compiles", "compiled", "depict", "depicts", "depicted",
  "encompass", "encompasses", "encompassed", "exemplify", "exemplifies", "exemplified",
  "exploit", "exploits", "exploited", "harness", "harnesses", "harnessed",
  "mimic", "mimics", "mimicked", "offset", "offsets", "outweigh", "outweighs", "outweighed",
  "argue", "argues", "argued", "contend", "contends", "contended",
  "suggest", "suggests", "suggested", "indicate", "indicates", "indicated",
  "demonstrate", "demonstrates", "demonstrated", "reveal", "reveals", "revealed",
  "show", "shows", "showed", "provide", "provides", "provided",
  "require", "requires", "required", "enable", "enables", "enabled",
  "allow", "allows", "allowed", "prevent", "prevents", "prevented",
  "cause", "causes", "caused", "produce", "produces", "produced",
  "create", "creates", "created", "reduce", "reduces", "reduced",
  "increase", "increases", "increased", "affect", "affects", "affected",
  "influence", "influences", "influenced", "rely", "relies", "relied",
  "depend", "depends", "depended", "exist", "exists", "existed",
  "occur", "occurs", "occurred", "serve", "serves", "served",
  "act", "acts", "acted", "play", "plays", "played", "hold", "holds", "held",
  "contain", "contains", "contained", "lack", "lacks", "lacked",
  "exert", "exerts", "exerted", "account", "accounts", "accounted",
  "convert", "converts", "converted", "disrupt", "disrupts", "disrupted",
  "delay", "delays", "delayed", "transform", "transforms", "transformed",
  "notice", "noticed", "forced", "force", "forces", "prefer", "prefers",
]);

const SUBORDINATORS = new Set([
  "although", "though", "whereas", "while", "whilst", "because", "since",
  "as", "if", "unless", "when", "whenever", "whereby", "whether", "once",
  "until", "before", "after",
]);

const RELATIVE_STARTERS = new Set([
  "which", "that", "who", "whom", "whose", "where",
]);

const PREPOSITIONS = new Set([
  "in", "of", "with", "by", "from", "for", "during", "despite", "through",
  "across", "between", "among", "under", "without", "within", "along",
  "around", "beneath", "beyond", "into", "onto", "upon", "against",
  "throughout", "toward", "towards", "near", "beside", "regarding",
]);

function isLikelyFiniteVerbToken(word: string, prevWord: string): boolean {
  const w = word.toLowerCase();
  const prev = prevWord.toLowerCase();
  if (prev === "to" || prev === "the" || prev === "a" || prev === "an" || PREPOSITIONS.has(prev)) {
    return false;
  }
  if (AUX_AND_COPULA.has(w) || ACADEMIC_FINITE_VERBS.has(w)) {
    return true;
  }
  // Morphological check using lexicon
  const lex = getOfflineLexicon();
  const lem = lemmatizeWord(w);
  const entry = lex.words[lem];
  const hasVerbSense = entry ? /(^|[；;\s])(v\.|vt\.|vi\.)/i.test(entry[1]) : false;
  if (hasVerbSense && (w.endsWith("ed") || w.endsWith("es") || (w.endsWith("s") && !w.endsWith("ss") && !w.endsWith("ous") && !w.endsWith("is")))) {
    return true;
  }
  return false;
}

export function dissectSentenceOffline(
  rawSentence: string,
  questionStem?: string
): XRayAnalysisResult {
  const sentence = rawSentence.trim().replace(/\s+/g, " ");
  const words = sentence.split(" ");

  // 1. Identify leading subordinate / prepositional / participial clause before comma
  let mainClauseStartIdx = 0;
  const firstClean = normalizeWordToken(words[0] || "").toLowerCase();
  if (
    SUBORDINATORS.has(firstClean) ||
    PREPOSITIONS.has(firstClean) ||
    firstClean === "despite" ||
    /^(using|given|compared|based|faced|driven|having)$/i.test(firstClean) ||
    (firstClean.endsWith("ing") && words.some((w) => w.endsWith(",")))
  ) {
    const commaIdx = words.findIndex((w) => w.endsWith(","));
    if (commaIdx >= 1 && commaIdx < words.length - 2) {
      mainClauseStartIdx = commaIdx + 1;
    }
  }

  // 2. Scan from mainClauseStartIdx to locate the Main Clause Finite Verb at nesting depth 0
  let mainVerbStart = -1;
  let mainVerbEnd = -1;
  let relOrSubDepth = 0;
  let inCommaParenthetical = false;

  for (let i = mainClauseStartIdx; i < words.length; i++) {
    const rawW = words[i];
    const cleanW = normalizeWordToken(rawW).toLowerCase();
    const prevClean = i > 0 ? normalizeWordToken(words[i - 1]).toLowerCase() : "";

    if (i > mainClauseStartIdx && words[i - 1].endsWith(",") && !inCommaParenthetical) {
      // Check appositive or non-restrictive relative clause
      if (RELATIVE_STARTERS.has(cleanW) || cleanW.endsWith("ing") || cleanW.endsWith("ed") || SUBORDINATORS.has(cleanW)) {
        inCommaParenthetical = true;
      }
    } else if (inCommaParenthetical && words[i - 1].endsWith(",")) {
      inCommaParenthetical = false;
    }

    if (RELATIVE_STARTERS.has(cleanW) || (i > mainClauseStartIdx && SUBORDINATORS.has(cleanW))) {
      relOrSubDepth++;
    }

    if (relOrSubDepth === 0 && !inCommaParenthetical && mainVerbStart === -1) {
      if (isLikelyFiniteVerbToken(cleanW, prevClean)) {
        mainVerbStart = i;
        mainVerbEnd = i;
        // Extend auxiliary chain (e.g. "have gradually eroded", "were rapidly introduced", "can significantly impair")
        let cursor = i + 1;
        while (cursor < words.length && cursor <= i + 3) {
          const nextClean = normalizeWordToken(words[cursor]).toLowerCase();
          if (
            nextClean.endsWith("ly") ||
            nextClean === "not" ||
            nextClean === "never" ||
            nextClean === "also" ||
            nextClean === "still" ||
            nextClean === "often" ||
            nextClean === "widely" ||
            nextClean === "been" ||
            nextClean === "being"
          ) {
            cursor++;
            continue;
          }
          if (
            AUX_AND_COPULA.has(cleanW) &&
            (nextClean.endsWith("ed") ||
              nextClean.endsWith("en") ||
              nextClean.endsWith("ing") ||
              ACADEMIC_FINITE_VERBS.has(nextClean) ||
              isLikelyFiniteVerbToken(nextClean, "can"))
          ) {
            mainVerbEnd = cursor;
            cursor++;
            break;
          }
          break;
        }
        break;
      }
    }
  }

  // Fallback if sentence had unusual verb: pick first lexical verb after subject noun
  if (mainVerbStart === -1) {
    mainVerbStart = Math.min(words.length - 1, mainClauseStartIdx + 1);
    mainVerbEnd = mainVerbStart;
  }

  // 3. Build rich XRaySegments with Modifier Brackets (Prep Phrases, Rel Clauses, Adv Clauses, Infinitives)
  const segments: XRaySegment[] = [];
  let segCounter = 1;
  const nextId = () => `seg-${segCounter++}`;

  // 3a. Leading clause before mainClauseStartIdx (if any)
  if (mainClauseStartIdx > 0) {
    const leadText = words.slice(0, mainClauseStartIdx).join(" ");
    const isAdv = SUBORDINATORS.has(firstClean);
    segments.push({
      id: nextId(),
      type: "MODIFIER",
      text: leadText,
      modifierCategory: isAdv ? "ADV_CLAUSE" : "PREP_PHRASE",
      roleTagZh: isAdv ? "前置状语从句" : "前置介短/背景限定",
    });
  }

  // 3b. Subject Zone [mainClauseStartIdx .. mainVerbStart - 1]: separate head subject from post-noun prepositional/relative modifiers!
  if (mainVerbStart > mainClauseStartIdx) {
    const subjWords = words.slice(mainClauseStartIdx, mainVerbStart);
    let prepSplit = -1;
    for (let j = 1; j < subjWords.length; j++) {
      const cw = normalizeWordToken(subjWords[j]).toLowerCase();
      if (PREPOSITIONS.has(cw) || RELATIVE_STARTERS.has(cw) || /^(who|which|that|living|working|exposed|caused|produced|written)$/i.test(cw)) {
        prepSplit = j;
        break;
      }
    }
    if (prepSplit > 0) {
      const headNoun = subjWords.slice(0, prepSplit).join(" ");
      const modText = subjWords.slice(prepSplit).join(" ");
      const starter = normalizeWordToken(subjWords[prepSplit]).toLowerCase();
      segments.push({
        id: nextId(),
        type: "SUBJECT_CORE",
        text: headNoun,
      });
      segments.push({
        id: nextId(),
        type: "MODIFIER",
        text: modText,
        modifierCategory: RELATIVE_STARTERS.has(starter) ? "REL_CLAUSE" : PREPOSITIONS.has(starter) ? "PREP_PHRASE" : "PARTICIPLE",
        roleTagZh: `后置修饰 ${normalizeWordToken(subjWords[prepSplit - 1]) || "主语"}`,
      });
    } else {
      segments.push({
        id: nextId(),
        type: "SUBJECT_CORE",
        text: subjWords.join(" "),
      });
    }
  }

  // 3c. Main Finite Verb Anchor
  const mainVerbText = words.slice(mainVerbStart, mainVerbEnd + 1).join(" ");
  segments.push({
    id: nextId(),
    type: "MAIN_VERB",
    text: mainVerbText,
  });

  // 3d. Post-Verb Object/Complement + Trailing Modifiers
  if (mainVerbEnd + 1 < words.length) {
    const tailWords = words.slice(mainVerbEnd + 1);
    let idx = 0;
    let capturedCoreObject = false;

    while (idx < tailWords.length) {
      const cw = normalizeWordToken(tailWords[idx]).toLowerCase();
      const nextCw = idx + 1 < tailWords.length ? normalizeWordToken(tailWords[idx + 1]).toLowerCase() : "";

      const startsRel = RELATIVE_STARTERS.has(cw);
      const startsSub = SUBORDINATORS.has(cw);
      const startsInf = cw === "to" && nextCw.length > 2 && !PREPOSITIONS.has(nextCw) && capturedCoreObject;
      const startsPrep =
        PREPOSITIONS.has(cw) &&
        capturedCoreObject &&
        !(idx === 0 && /^(in|on|from|with|for|to|of)$/.test(cw));

      if (capturedCoreObject && (startsRel || startsSub || startsInf || startsPrep)) {
        // Find end of this modifier (until next clause starter or end of sentence)
        let endMod = tailWords.length;
        for (let k = idx + 2; k < tailWords.length; k++) {
          const kw = normalizeWordToken(tailWords[k]).toLowerCase();
          if (RELATIVE_STARTERS.has(kw) || SUBORDINATORS.has(kw) || (PREPOSITIONS.has(kw) && !startsRel && !startsSub && k - idx >= 3)) {
            endMod = k;
            break;
          }
        }
        const chunk = tailWords.slice(idx, endMod).join(" ");
        const prevAnchor = idx > 0 ? normalizeWordToken(tailWords[idx - 1]) : "";
        segments.push({
          id: nextId(),
          type: "MODIFIER",
          text: chunk,
          modifierCategory: startsRel
            ? "REL_CLAUSE"
            : startsSub
            ? "ADV_CLAUSE"
            : startsInf
            ? "INFINITIVE"
            : "PREP_PHRASE",
          roleTagZh: startsRel
            ? `定从修饰 ${prevAnchor || "前词"}`
            : startsSub
            ? "状语从句(条件/对比/原因)"
            : startsInf
            ? "不定式目的/结果"
            : `介短限定(${cw})`,
        });
        idx = endMod;
      } else {
        // Collect core object/complement words until first modifier boundary
        let endObj = idx + 1;
        while (endObj < tailWords.length) {
          const ew = normalizeWordToken(tailWords[endObj]).toLowerCase();
          const enext = endObj + 1 < tailWords.length ? normalizeWordToken(tailWords[endObj + 1]).toLowerCase() : "";
          if (
            RELATIVE_STARTERS.has(ew) ||
            SUBORDINATORS.has(ew) ||
            PREPOSITIONS.has(ew) ||
            (ew === "to" && enext.length > 2)
          ) {
            break;
          }
          endObj++;
        }
        segments.push({
          id: nextId(),
          type: "OBJECT_CORE",
          text: tailWords.slice(idx, endObj).join(" "),
        });
        capturedCoreObject = true;
        idx = endObj;
      }
    }
  }

  const subjectCore = segments
    .filter((s) => s.type === "SUBJECT_CORE")
    .map((s) => s.text)
    .join(" ") || words[mainClauseStartIdx] || "";
  const objectCore = segments
    .filter((s) => s.type === "OBJECT_CORE")
    .map((s) => s.text)
    .join(" ");

  const svoSkeletonEn = [subjectCore, mainVerbText, objectCore]
    .filter(Boolean)
    .join(" ")
    .replace(/[,;]+$/g, "");

  // Build concise Chinese skeleton gloss
  const lex = getOfflineLexicon();
  const glossPhrase = (phrase: string) => {
    const toks = (phrase.match(/[a-zA-Z]{3,}/g) || []).filter((t) => !STOPWORDS.has(t.toLowerCase()));
    if (toks.length === 0) return phrase;
    const lastHead = toks[toks.length - 1];
    const lem = lemmatizeWord(lastHead);
    const hit = lex.words[lem];
    const cn = hit?.[1] ? extractConciseContextualMeaning(hit[1], lastHead, sentence).split("；")[0] : lastHead;
    return `${lastHead}(${cn})`;
  };

  const verbLem = lemmatizeWord(normalizeWordToken(words[mainVerbEnd]));
  const verbEntry = lex.words[verbLem];
  const verbCn = verbEntry?.[1]
    ? extractConciseContextualMeaning(verbEntry[1], words[mainVerbEnd], sentence).split("；")[0]
    : mainVerbText;

  const svoSkeletonZh = `主干直抓：${glossPhrase(subjectCore)} ➔ 【${verbCn}】 ➔ ${objectCore ? glossPhrase(objectCore) : "（不及物/系表状态）"}`;

  // Check curated seed sentence translation first
  const allCurated = [...INITIAL_ICEBREAKER_SEED, ...EXTENDED_BULK_PACK];
  const exactSeed = allCurated.find((c) => c.contextSentence.trim() === sentence.trim());
  const fullTranslationZh = exactSeed
    ? exactSeed.sentenceTranslationZh
    : buildRoughChineseSentenceHint(sentence);

  const { paraphrasePairs, trapWarnings } = questionStem?.trim()
    ? matchParaphrasesOffline(sentence, questionStem)
    : { paraphrasePairs: [], trapWarnings: [] };

  return {
    sentence,
    mainVerb: mainVerbText,
    mainVerbs: [mainVerbText],
    coreConnectors: [],
    subjectCore,
    objectCore,
    svoSkeletonEn,
    svoSkeletonZh,
    fullTranslationZh,
    phraseChunks: splitSentenceIntoChunks(sentence),
    detectedConstructions: [
      {
        skillId: "svo_core",
        labelZh: "主句核心脊梁",
        highlightSpan: mainVerbText,
        noteZh: "锁定主句唯一谓语动词。",
      },
    ],
    negationAndScopeNotes: [],
    segments,
    paraphrasePairs,
    trapWarnings,
    scaffold: {
      knownTokenCoverage: 0.85,
      unknownHighUtilityWords: [],
      needsScaffold: false,
      step1MinimalEn: svoSkeletonEn,
      step1MinimalZh: svoSkeletonZh,
      step2BridgeEn: sentence,
      step2BridgeZh: fullTranslationZh,
      step3OriginalEn: sentence,
      step3OriginalZh: fullTranslationZh,
    },
    engine: "WINK_NLP",
  };
}

export function matchParaphrasesOffline(
  passageSentence: string,
  questionStem: string
): { paraphrasePairs: ParaphrasePair[]; trapWarnings: TrapWarning[] } {
  const pTokens = (passageSentence.match(/[a-zA-Z-]+/g) || []).map((t) => ({
    raw: t,
    lem: lemmatizeWord(t),
  }));
  const qTokens = (questionStem.match(/[a-zA-Z-]+/g) || []).map((t) => ({
    raw: t,
    lem: lemmatizeWord(t),
  }));

  const pairs: ParaphrasePair[] = [];
  const usedQ = new Set<string>();
  const lex = getOfflineLexicon();

  for (const qt of qTokens) {
    if (STOPWORDS.has(qt.lem) || qt.lem.length < 3 || usedQ.has(qt.lem)) continue;

    // 1. Direct stem/lemma overlap with different surface form
    const directHit = pTokens.find((pt) => pt.lem === qt.lem && pt.raw.toLowerCase() !== qt.raw.toLowerCase());
    if (directHit) {
      pairs.push({
        questionSpan: qt.raw,
        passageSpan: directHit.raw,
        relationZh: "同根词形转换",
      });
      usedQ.add(qt.lem);
      continue;
    }

    // 2. IELTS Synonym Cluster match
    const qSyns = new Set(lookupSynonymsForLemma(qt.lem, lex.words[qt.lem]?.[5] || ""));
    for (const pt of pTokens) {
      if (STOPWORDS.has(pt.lem) || pt.lem === qt.lem) continue;
      const pSyns = new Set(lookupSynonymsForLemma(pt.lem, lex.words[pt.lem]?.[5] || ""));
      if (qSyns.has(pt.lem) || pSyns.has(qt.lem)) {
        const cnHint = lex.words[pt.lem]?.[1]
          ? extractConciseContextualMeaning(lex.words[pt.lem][1], pt.raw, passageSentence).split("；")[0]
          : "同义替换";
        pairs.push({
          questionSpan: qt.raw,
          passageSpan: pt.raw,
          relationZh: `核心同义替换 (${cnHint})`,
        });
        usedQ.add(qt.lem);
        break;
      }
    }
  }

  // Trap radar for TRUE / FALSE / NOT GIVEN & MCQs
  const traps: TrapWarning[] = [];
  const qExtreme = questionStem.match(/\b(only|all|always|every|never|exclusively|solely|completely|entirely|impossible)\b/gi);
  const pHedge = passageSentence.match(/\b(some|often|sometimes|mostly|predominantly|largely|partially|may|might|can|rarely)\b/gi);
  if (qExtreme && (!pHedge || !passageSentence.toLowerCase().includes(qExtreme[0].toLowerCase()))) {
    traps.push({
      trapType: "SCOPE_SHIFT",
      badgeZh: "⚠️ 绝对化/范围偷换陷阱",
      verdictHintZh: "高度警惕 FALSE / NG",
      explanationZh: `题干出现绝对限定词「${qExtreme.join("/")}」，而原文使用了温和限定「${pHedge ? pHedge.join("/") : "无绝对词"}」，小心范围扩大或绝对化！`,
    });
  }

  const qComp = questionStem.match(/\b(more|less|most|least|better|worse|faster|higher|lower|\w+er\s+than)\b/gi);
  const pComp = passageSentence.match(/\b(more|less|most|least|better|worse|faster|higher|lower|\w+er\s+than|outweigh|exceed)\b/gi);
  if (qComp && !pComp) {
    traps.push({
      trapType: "UNSTATED_COMPARISON",
      badgeZh: "🚨 无中生有比较级陷阱",
      verdictHintZh: "典型 NOT GIVEN 信号",
      explanationZh: `题干强行制造了比较关系「${qComp.join(" ")}」，但原文并未进行两者高低优劣对比！`,
    });
  }

  const negRegex = /\b(not|no|never|hardly|rarely|scarcely|lack|lacks|lacked|without|devoid|fail|failed|refute|refuted|inhibit|inhibits|curb)\b/gi;
  const qNeg = (questionStem.match(negRegex) || []).length;
  const pNeg = (passageSentence.match(negRegex) || []).length;
  if ((qNeg > 0 && pNeg === 0) || (qNeg === 0 && pNeg > 0)) {
    traps.push({
      trapType: "POLARITY_REVERSAL",
      badgeZh: "⚡ 肯定/否定极性反转",
      verdictHintZh: "高度警惕 FALSE (矛盾)",
      explanationZh: "题干与原文的肯定/否定极性不一致（注意隐性否定词如 lack / inhibit / devoid / refute）！",
    });
  }

  if (traps.length === 0 && pairs.length > 0) {
    traps.push({
      trapType: "CLEAN_MATCH",
      badgeZh: "✅ 同义替换链吻合",
      verdictHintZh: "倾向 TRUE / 正确选项",
      explanationZh: "检测到题干与原文核心谓语/修饰词形成同义替换，且未触发绝对词或无中生有比较级警报。",
    });
  }

  return { paraphrasePairs: pairs, trapWarnings: traps };
}

// ============================================================================
// MODULE D STAGE 2: SYNTACTIC PHRASE CHUNKER FOR RECONSTRUCTION
// ============================================================================

export function splitSentenceIntoChunks(sentence: string, _targetWord?: string): string[] {
  const clean = sentence.trim().replace(/\s+/g, " ");
  const words = clean.split(" ");
  if (words.length <= 5) return words;

  const chunks: string[] = [];
  let buffer: string[] = [];

  const BOUNDARY_STARTERS = new Set([
    "although", "whereas", "while", "because", "therefore", "which", "that",
    "who", "where", "when", "if", "once", "unless", "until", "in", "on",
    "at", "for", "with", "by", "from", "during", "despite", "through",
    "across", "along", "near", "beside", "into", "to", "and", "or", "but",
    "rather",
  ]);

  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    const cleanLower = normalizeWordToken(w).toLowerCase();
    const prevEndedComma = buffer.length > 0 && /[,;:]$/.test(buffer[buffer.length - 1]);

    if (
      buffer.length >= 2 &&
      (prevEndedComma || (BOUNDARY_STARTERS.has(cleanLower) && words.length - i >= 2) || buffer.length >= 4)
    ) {
      chunks.push(buffer.join(" "));
      buffer = [w];
    } else {
      buffer.push(w);
    }
  }
  if (buffer.length > 0) {
    if (buffer.length === 1 && chunks.length > 0) {
      chunks[chunks.length - 1] += ` ${buffer[0]}`;
    } else {
      chunks.push(buffer.join(" "));
    }
  }

  // Ensure between 4 and 7 chunks for optimal cognitive load
  while (chunks.length > 7) {
    // Merge shortest adjacent pair
    let minIdx = 0;
    let minLen = Infinity;
    for (let i = 0; i < chunks.length - 1; i++) {
      const combined = chunks[i].length + chunks[i + 1].length;
      if (combined < minLen) {
        minLen = combined;
        minIdx = i;
      }
    }
    chunks.splice(minIdx, 2, `${chunks[minIdx]} ${chunks[minIdx + 1]}`);
  }

  return chunks;
}

// ============================================================================
// CHARACTER-BY-CHARACTER VISUAL SPELLING DIFF (MODULE D STAGE 1)
// ============================================================================

export interface SpellingDiffItem {
  char: string;
  status: "correct" | "wrong" | "missing";
}

export function computeSpellingDiff(expectedRaw: string, actualRaw: string): SpellingDiffItem[] {
  const expected = expectedRaw.trim();
  const actual = actualRaw.trim();
  const m = expected.length;
  const n = actual.length;

  // DP edit distance table (case-insensitive match)
  const dp: number[][] = Array.from({ length: m + 1 }, () => Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      if (expected[i - 1].toLowerCase() === actual[j - 1].toLowerCase()) {
        dp[i][j] = dp[i - 1][j - 1];
      } else {
        dp[i][j] = 1 + Math.min(dp[i - 1][j - 1], dp[i - 1][j], dp[i][j - 1]);
      }
    }
  }

  // Backtrack to build visual character diff
  const ops: SpellingDiffItem[] = [];
  let i = m;
  let j = n;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && expected[i - 1].toLowerCase() === actual[j - 1].toLowerCase()) {
      ops.push({ char: expected[i - 1], status: "correct" });
      i--;
      j--;
    } else if (i > 0 && j > 0 && dp[i][j] === dp[i - 1][j - 1] + 1) {
      ops.push({ char: actual[j - 1], status: "wrong" });
      ops.push({ char: expected[i - 1], status: "missing" });
      i--;
      j--;
    } else if (j > 0 && (i === 0 || dp[i][j] === dp[i][j - 1] + 1)) {
      ops.push({ char: actual[j - 1], status: "wrong" });
      j--;
    } else {
      ops.push({ char: expected[i - 1], status: "missing" });
      i--;
    }
  }

  return ops.reverse();
}

// ============================================================================
// MODULE E: OFFLINE FALLBACKS FOR READING MISTAKE SURGEON & 2000-WORD REWRITER
// ============================================================================

export function diagnoseReadingMistakeOffline(params: {
  question: string;
  passageSentence: string;
  myWrongAnswer: string;
  correctAnswer: string;
}): MistakeDiagnosisResult {
  const { question, passageSentence, myWrongAnswer, correctAnswer } = params;
  const { paraphrasePairs, trapWarnings } = matchParaphrasesOffline(passageSentence, question);

  const locators = (question.match(/\b([A-Z][a-zA-Z0-9-]+|\d{2,4})\b/g) || [])
    .filter((w) => !/^(The|This|These|Those|Although|While|In|On|At|True|False)$/.test(w));

  const locatorCheckZh =
    locators.length > 0
      ? `硬定位锚点【${locators.slice(0, 3).join(" / ")}】已锁定原句；${
          paraphrasePairs.length > 0
            ? `核心考点替换：${paraphrasePairs.map((p) => `${p.questionSpan} === ${p.passageSpan}`).join("；")}`
            : "需重点比对谓语动词与限定副词方向"
        }。`
      : `本题无大写/数字硬定位词，靠实义名词与谓语同义替换定位${
          paraphrasePairs.length > 0
            ? `（${paraphrasePairs.map((p) => `${p.questionSpan} === ${p.passageSpan}`).join("；")}）`
            : ""
        }。`;

  const topTrap = trapWarnings[0];
  const trapMechanismZh = topTrap
    ? `你误选了「${myWrongAnswer}」（正解「${correctAnswer}」）：${topTrap.explanationZh}`
    : `你误选「${myWrongAnswer}」而正解为「${correctAnswer}」：属于原文字面词原词复现干扰，忽略了主句谓语或限定词的真实逻辑边界。`;

  let ironRuleZh = "先抓主句谓语，再验绝对词与比较级！";
  let rootCauseCategory: ErrorRootCauseCategory = "同义替换未识破";
  let needsBinaryDisambiguation = false;
  let disambiguationPromptZh: string | undefined;
  let ambiguousWord: string | undefined;

  if (topTrap?.trapType === "UNSTATED_COMPARISON") {
    ironRuleZh = "原文无比较，题干比高低一律判NG！";
    rootCauseCategory = "无中生有过度推理 (NG误选T/F)";
  } else if (topTrap?.trapType === "SCOPE_SHIFT") {
    ironRuleZh = "题干见only/all先回原文查限定范围！";
    rootCauseCategory = "否定/数量范围误读 (not all / few / hardly)";
  } else if (topTrap?.trapType === "POLARITY_REVERSAL") {
    ironRuleZh = "警惕隐性否定词inhibit/lack反转句意！";
    rootCauseCategory = "否定/数量范围误读 (not all / few / hardly)";
  } else {
    // Ambiguous between vocabulary gap and main-verb syntax misparse -> trigger 5-second binary check!
    const hardWord = (passageSentence.match(/[a-zA-Z]{7,}/g) || [])[0];
    if (hardWord) {
      needsBinaryDisambiguation = true;
      ambiguousWord = hardWord;
      disambiguationPromptZh = `5秒定因追问：做题时原句里的「${hardWord}」意思你认出来了吗？`;
    }
    rootCauseCategory =
      paraphrasePairs.length > 0 ? "同义替换未识破" : "主干谓语找错（把从句/非谓语当主句）";
  }

  return {
    rootCauseCategory,
    needsBinaryDisambiguation,
    disambiguationPromptZh,
    ambiguousWord,
    locatorCheckZh,
    trapMechanismZh,
    ironRuleZh,
    remediationDrills: [
      `【微修复 1】把原句送入 X 光拆句台，先点选主句谓语再看限定范围`,
      `【微修复 2】将句中同义替换对送入 Stage 3 同义陷阱快判池复测`,
    ],
    paraphrasePairs,
    engine: "OFFLINE_RULE",
  };
}

export function rewriteLowVocabCoachOffline(params: {
  input: string;
  mode: "WRITING_TASK2" | "SPEAKING_PART23";
}): RewriteCoachResult {
  const { input, mode } = params;
  const trimmed = input.trim();

  // Detect common topic themes in Chinese or broken English to generate authentic 2000-word Band 6.5 sentences
  const isTech = /科技|手机|网络|远程|电脑|屏幕|AI|internet|phone|online|remote|screen|technology/i.test(trimmed);
  const isEnv = /环境|污染|交通|排放|塑料|城市|保护|environment|pollution|traffic|plastic|carbon|green/i.test(trimmed);
  const isEdu = /教育|学生|大学|课程|学校|孩子|学习|education|student|school|university|study|children/i.test(trimmed);

  let items: RewrittenSentenceItem[] = [];

  if (isTech) {
    items = [
      {
        english: "Although working online saves daily travel time, it often weakens face-to-face communication among colleagues.",
        chineseMeaning: "尽管在线办公节省了日常通勤时间，但它往往削弱同事间的面对面交流。",
        chunks: [
          "Although working online",
          "saves daily travel time,",
          "it often weakens",
          "face-to-face communication",
          "among colleagues.",
        ],
        coreConnector: "Although ... , ...",
        connectorLogicZh: "让步转折骨架：先退一步承认好处，主句再亮核心弊端，稳拿GRA 6.5。",
        keySpellWord: "colleagues",
        keySpellMeaningZh: "同事(词尾gue)",
      },
      {
        english: "People spend too much time on screens, which leads to poor sleep quality and less outdoor exercise.",
        chineseMeaning: "人们在屏幕上花费过多时间，这导致睡眠质量下降且户外锻炼减少。",
        chunks: [
          "People spend too much time",
          "on screens,",
          "which leads to",
          "poor sleep quality",
          "and less outdoor exercise.",
        ],
        coreConnector: ", which leads to ...",
        connectorLogicZh: "非限定定从因果链：用 which 指代前面整件事，消灭中式碎句。",
        keySpellWord: "exercise",
        keySpellMeaningZh: "锻炼；运动",
      },
    ];
  } else if (isEnv) {
    items = [
      {
        english: "The government should invest more money in public transport because cheaper buses encourage people to drive less.",
        chineseMeaning: "政府应当在公共交通上投入更多资金，因为更便宜的公交会鼓励人们少开车。",
        chunks: [
          "The government should invest",
          "more money in public transport",
          "because cheaper buses",
          "encourage people",
          "to drive less.",
        ],
        coreConnector: "... because ...",
        connectorLogicZh: "直接因果链：不堆砌生僻大词，把“政策动作 → 具体改变”讲透直击TR 6.5。",
        keySpellWord: "government",
        keySpellMeaningZh: "政府(别漏中间n)",
      },
      {
        english: "Strict plastic rules may raise costs at first; therefore, small shops need practical financial support.",
        chineseMeaning: "严格的限塑规定起初可能增加成本；因此，小型店铺需要切实的经济支持。",
        chunks: [
          "Strict plastic rules",
          "may raise costs at first;",
          "therefore,",
          "small shops need",
          "practical financial support.",
        ],
        coreConnector: "; therefore, ...",
        connectorLogicZh: "分号递进推导：用 therefore 衔接对策闭环，书面感极强且零语法风险。",
        keySpellWord: "therefore",
        keySpellMeaningZh: "因此；所以",
      },
    ];
  } else if (isEdu) {
    items = [
      {
        english: "Practical skills prepare young people for real jobs, whereas exam subjects build clear logical thinking.",
        chineseMeaning: "实用技能帮助年轻人为真实工作做好准备，而应试学科则培养清晰的逻辑思维。",
        chunks: [
          "Practical skills prepare",
          "young people for real jobs,",
          "whereas exam subjects",
          "build clear",
          "logical thinking.",
        ],
        coreConnector: "... , whereas ...",
        connectorLogicZh: "双边对比神句：一个 whereas 同时对比两类课程价值，双边讨论题万能骨架。",
        keySpellWord: "whereas",
        keySpellMeaningZh: "然而；反观(对比)",
      },
      {
        english: "When students join team projects at school, they learn how to solve problems with different partners.",
        chineseMeaning: "当学生在学校参与团队项目时，他们学会如何与不同搭档一起解决问题。",
        chunks: [
          "When students join",
          "team projects at school,",
          "they learn how to",
          "solve problems",
          "with different partners.",
        ],
        coreConnector: "When ... , they ...",
        connectorLogicZh: "情境条件展开：替代空洞议论，直接给考官呈现具体校园场景。",
        keySpellWord: "projects",
        keySpellMeaningZh: "项目；课题",
      },
    ];
  } else {
    // General high-transferability framing using the user's input idea
    const hasEnglish = /[a-zA-Z]{4,}/.test(trimmed);
    items = [
      {
        english: hasEnglish
          ? `Because daily pressure continues to grow, ${trimmed.replace(/[.!?]+$/, "")}, which leads to long-term habits changing.`
          : "Because modern life moves very fast, people prefer simple solutions, which leads to higher daily efficiency.",
        chineseMeaning: `围绕「${trimmed.slice(0, 28)}」构建的2000词因果定从逻辑句（可在设置填入API Key对任意原话逐字精准改写）。`,
        chunks: hasEnglish
          ? splitSentenceIntoChunks(
              `Because daily pressure continues to grow, ${trimmed.replace(/[.!?]+$/, "")}, which leads to long-term habits changing.`
            )
          : [
              "Because modern life",
              "moves very fast,",
              "people prefer simple solutions,",
              "which leads to",
              "higher daily efficiency.",
            ],
        coreConnector: "Because ... , ... , which leads to ...",
        connectorLogicZh: "前因后果三段式：前挂原因从句 + 主干动作 + 后挂 which 结果链，2000熟词直冲6.5。",
        keySpellWord: "efficiency",
        keySpellMeaningZh: "效率",
      },
      {
        english:
          mode === "SPEAKING_PART23"
            ? "To be honest, although it looks difficult at first, regular practice makes a huge difference within a few weeks."
            : "Although this measure costs extra public money at first, the long-term benefits far outweigh the initial cost.",
        chineseMeaning:
          mode === "SPEAKING_PART23"
            ? "说实话，虽然一开始看着很难，但规律练习在几周内就能带来巨大改变。"
            : "尽管这项措施起初需要额外公共资金，但长期收益远大于初期成本。",
        chunks:
          mode === "SPEAKING_PART23"
            ? [
                "To be honest,",
                "although it looks difficult at first,",
                "regular practice",
                "makes a huge difference",
                "within a few weeks.",
              ]
            : [
                "Although this measure",
                "costs extra public money at first,",
                "the long-term benefits",
                "far outweigh",
                "the initial cost.",
              ],
        coreConnector: "Although ... , ...",
        connectorLogicZh:
          mode === "SPEAKING_PART23"
            ? "口语自然话轮启动器 + 让步转折，开口不卡壳。"
            : "大作文利弊权衡铁骨架（outweigh），全由高频熟词构成。",
        keySpellWord: mode === "SPEAKING_PART23" ? "although" : "outweigh",
        keySpellMeaningZh: mode === "SPEAKING_PART23" ? "尽管；虽然" : "大于；重于",
      },
    ];
  }

  return {
    mode,
    bandTarget: "Band 6.0 - 6.5 (零生僻词·纯逻辑连词提分)",
    items,
    vocabCeilingNoteZh:
      "已严格锁死在高中/雅思核心2000熟词范围内：依靠 although / whereas / because / which leads to 拉满句子连贯度（CC+GRA），拒绝难词拼错扣分。",
    engine: "OFFLINE_RULE",
  };
}
