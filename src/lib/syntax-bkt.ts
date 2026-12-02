import winkNLP, { WinkMethods } from "wink-nlp";
import model from "wink-eng-lite-web-model";
import {
  GrammarSkillNode,
  SentenceScaffoldLadder,
  XRayAnalysisResult,
  XRaySegment,
} from "@/types";
import {
  getOfflineLexicon,
  matchParaphrasesOffline,
  splitSentenceIntoChunks,
} from "./nlp-offline";

let winkInstance: WinkMethods | null = null;

export function getWinkNlp(): WinkMethods {
  if (!winkInstance) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    winkInstance = winkNLP(model as any);
  }
  return winkInstance;
}

const PROTECTED_LEXICALIZED_FORMS = new Set([
  "findings",
  "means",
  "terms",
  "species",
  "series",
  "goods",
  "grounds",
  "savings",
  "proceedings",
  "data",
  "bacteria",
  "media",
  "criteria",
  "phenomena",
]);

export function lemmatizeWithWink(rawWord: string): {
  lemma: string;
  pos: string;
} {
  const clean = rawWord.trim().replace(/^[^a-zA-Z-]+|[^a-zA-Z-]+$/g, "");
  if (!clean) return { lemma: "", pos: "X" };
  const lower = clean.toLowerCase();
  if (PROTECTED_LEXICALIZED_FORMS.has(lower)) {
    return { lemma: lower, pos: "NOUN" };
  }

  const nlp = getWinkNlp();
  const doc = nlp.readDoc(clean);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const lemmas = doc.tokens().out(nlp.its.lemma as any) as unknown as string[];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const poses = doc.tokens().out(nlp.its.pos as any) as unknown as string[];
  const lemma = (lemmas[0] || lower).toLowerCase();
  const pos = poses[0] || "NOUN";
  if (lemma === "specie") return { lemma: "species", pos: "NOUN" };
  return { lemma, pos };
}

// ============================================================================
// 16-NODE IELTS SYNTACTIC BKT GRAPH (WITH PREREQUISITE DAG EDGES)
// ============================================================================

export const GRAMMAR_SKILL_GRAPH_SEED: Omit<
  GrammarSkillNode,
  "evidenceCount" | "lastUpdatedAt"
>[] = [
  {
    id: "svo_core",
    nameZh: "01. 主谓宾/主系表核心脊梁",
    categoryZh: "基础主干层",
    descriptionZh: "在 25+ 词长句中 3 秒锁定主语核心词与主句谓语动词",
    prerequisites: [],
    pKnown: 0.62,
    pLearn: 0.14,
    pGuess: 0.2,
    pSlip: 0.1,
  },
  {
    id: "finite_vs_nonfinite",
    nameZh: "02. 限定谓语 vs 非谓语动词区分",
    categoryZh: "基础主干层",
    descriptionZh: "区分真正做谓语的动词与 to do / doing / done 修饰成分",
    prerequisites: ["svo_core"],
    pKnown: 0.45,
    pLearn: 0.12,
    pGuess: 0.2,
    pSlip: 0.12,
  },
  {
    id: "passive_voice",
    nameZh: "03. 被动语态与情态复合谓语",
    categoryZh: "基础主干层",
    descriptionZh: "识别 be + V-ed / has been V-ed / may have been V-ed 的施受方向",
    prerequisites: ["svo_core"],
    pKnown: 0.54,
    pLearn: 0.13,
    pGuess: 0.2,
    pSlip: 0.1,
  },
  {
    id: "coord_clauses",
    nameZh: "04. 并列主句与多谓语协同",
    categoryZh: "复合并列层",
    descriptionZh: "识别 and / but / whereas / ; therefore 连接的双主干与双谓语",
    prerequisites: ["svo_core"],
    pKnown: 0.52,
    pLearn: 0.12,
    pGuess: 0.2,
    pSlip: 0.1,
  },
  {
    id: "prep_chain",
    nameZh: "05. 连续介词短语括号剥离",
    categoryZh: "后置修饰层",
    descriptionZh: "剥离 A of B in C with D 连环介短，找准真正中心名词 A",
    prerequisites: ["svo_core"],
    pKnown: 0.48,
    pLearn: 0.13,
    pGuess: 0.2,
    pSlip: 0.1,
  },
  {
    id: "reduced_relative",
    nameZh: "06. 过去/现在分词后置定语 (Reduced Relative)",
    categoryZh: "后置修饰层",
    descriptionZh: "绝不把 policies introduced in 1990 中的 introduced 误判为主句谓语！",
    prerequisites: ["finite_vs_nonfinite", "passive_voice"],
    pKnown: 0.34,
    pLearn: 0.11,
    pGuess: 0.18,
    pSlip: 0.12,
  },
  {
    id: "relative_clause",
    nameZh: "07. 定语从句与介词+which挂载",
    categoryZh: "从句嵌套层",
    descriptionZh: "精准定位 which / who / whose / whereby / in which 修饰的先行词",
    prerequisites: ["finite_vs_nonfinite", "prep_chain"],
    pKnown: 0.44,
    pLearn: 0.12,
    pGuess: 0.2,
    pSlip: 0.1,
  },
  {
    id: "adverbial_concession",
    nameZh: "08. 让步/对比状语从句重心法则",
    categoryZh: "从句嵌套层",
    descriptionZh: "识别 although / albeit / notwithstanding / whereas 后面的主句才是考点重心",
    prerequisites: ["coord_clauses"],
    pKnown: 0.46,
    pLearn: 0.13,
    pGuess: 0.2,
    pSlip: 0.1,
  },
  {
    id: "adverbial_condition_cause",
    nameZh: "09. 条件与因果方向状语从句",
    categoryZh: "从句嵌套层",
    descriptionZh: "精准区分 provided that / unless / stem from / attribute to 的前果后因",
    prerequisites: ["svo_core"],
    pKnown: 0.49,
    pLearn: 0.13,
    pGuess: 0.2,
    pSlip: 0.1,
  },
  {
    id: "noun_clause",
    nameZh: "10. 主语/宾语/同位语名词性从句",
    categoryZh: "从句嵌套层",
    descriptionZh: "拆解 contention that... / whether... 整块充当名词成分的从句",
    prerequisites: ["finite_vs_nonfinite"],
    pKnown: 0.42,
    pLearn: 0.11,
    pGuess: 0.2,
    pSlip: 0.11,
  },
  {
    id: "appositive_parenthetical",
    nameZh: "11. 双逗号/破折号插入语与同位语跨接",
    categoryZh: "高阶结构层",
    descriptionZh: "跳过主谓之间隔开 10 个词的双逗号/破折号解释段，直接缝合主谓",
    prerequisites: ["prep_chain", "relative_clause"],
    pKnown: 0.41,
    pLearn: 0.12,
    pGuess: 0.2,
    pSlip: 0.1,
  },
  {
    id: "existential_there",
    nameZh: "12. There be / Remain 存在句型",
    categoryZh: "基础主干层",
    descriptionZh: "识别 There remains little consensus that... 中真正的主语在动词之后",
    prerequisites: ["svo_core"],
    pKnown: 0.58,
    pLearn: 0.14,
    pGuess: 0.22,
    pSlip: 0.09,
  },
  {
    id: "cleft_emphasis",
    nameZh: "13. It is...that 强调句与形式主语",
    categoryZh: "高阶结构层",
    descriptionZh: "区分强调句焦点的锁定（常对应阅读单选题答案）与 it takes/is clear that",
    prerequisites: ["noun_clause", "relative_clause"],
    pKnown: 0.39,
    pLearn: 0.11,
    pGuess: 0.2,
    pSlip: 0.11,
  },
  {
    id: "inversion_negative",
    nameZh: "14. 否定词置于句首的部分倒装",
    categoryZh: "高阶结构层",
    descriptionZh: "拆解 Not only did... / Seldom have... / Only after... did... 还原正常语序",
    prerequisites: ["passive_voice", "adverbial_concession"],
    pKnown: 0.33,
    pLearn: 0.11,
    pGuess: 0.18,
    pSlip: 0.12,
  },
  {
    id: "negation_quantifier_scope",
    nameZh: "15. 隐性否定与数量辖域 (few / hardly / not all)",
    categoryZh: "逻辑陷阱层",
    descriptionZh: "精准识别 hardly/seldom/devoid 全否定 vs not all/not necessarily 部分否定 vs few/a few",
    prerequisites: ["svo_core"],
    pKnown: 0.37,
    pLearn: 0.13,
    pGuess: 0.2,
    pSlip: 0.11,
  },
  {
    id: "comparative_ellipsis",
    nameZh: "16. 比较级结构与 that/those 指代省略",
    categoryZh: "逻辑陷阱层",
    descriptionZh: "还原 than that of / outweigh / twice as...as 省略对象，识破 NG 无中生有比较",
    prerequisites: ["prep_chain", "relative_clause"],
    pKnown: 0.4,
    pLearn: 0.12,
    pGuess: 0.2,
    pSlip: 0.11,
  },
];

export function computeBktPosterior(
  node: Pick<GrammarSkillNode, "pKnown" | "pLearn" | "pGuess" | "pSlip">,
  isCorrect: boolean
): number {
  const L = Math.min(0.99, Math.max(0.01, node.pKnown));
  const T = node.pLearn;
  const G = node.pGuess;
  const S = node.pSlip;

  let posteriorGivenObs: number;
  if (isCorrect) {
    const denom = L * (1 - S) + (1 - L) * G;
    posteriorGivenObs = denom > 0 ? (L * (1 - S)) / denom : L;
  } else {
    const denom = L * S + (1 - L) * (1 - G);
    posteriorGivenObs = denom > 0 ? (L * S) / denom : L;
  }

  const updated = posteriorGivenObs + (1 - posteriorGivenObs) * T;
  return Number(Math.min(0.995, Math.max(0.02, updated)).toFixed(4));
}

// ============================================================================
// WINK-NLP MULTI-CLAUSE, PASSIVE, REDUCED-RELATIVE & NEGATION PARSER
// ============================================================================

interface TokenInfo {
  idx: number;
  value: string;
  lower: string;
  pos: string;
  lemma: string;
}

const SUBORD_CONJ = new Set([
  "although",
  "though",
  "albeit",
  "whereas",
  "while",
  "whilst",
  "because",
  "since",
  "if",
  "unless",
  "once",
  "until",
  "when",
  "whenever",
  "whereby",
  "whether",
  "notwithstanding",
]);

const REL_PRONOUNS = new Set(["which", "who", "whom", "whose", "where"]);

const COORD_CONJ_SET = new Set(["and", "but", "yet", "or"]);

const AUX_FINITE = new Set([
  "is",
  "are",
  "was",
  "were",
  "am",
  "has",
  "have",
  "had",
  "can",
  "could",
  "may",
  "might",
  "must",
  "will",
  "would",
  "should",
  "shall",
  "do",
  "does",
  "did",
]);

export function parseSentenceWithWink(
  rawSentence: string,
  options?: {
    questionStem?: string;
    knownLemmas?: Set<string>;
  }
): XRayAnalysisResult {
  const sentence = rawSentence.trim().replace(/\s+/g, " ");
  const nlp = getWinkNlp();
  const doc = nlp.readDoc(sentence);

  const values = doc.tokens().out(nlp.its.value) as string[];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const poses = doc.tokens().out(nlp.its.pos as any) as unknown as string[];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const lemmas = doc.tokens().out(nlp.its.lemma as any) as unknown as string[];

  const tokens: TokenInfo[] = values.map((v, idx) => ({
    idx,
    value: v,
    lower: v.toLowerCase(),
    pos: poses[idx] || "X",
    lemma: PROTECTED_LEXICALIZED_FORMS.has(v.toLowerCase())
      ? v.toLowerCase()
      : (lemmas[idx] || v).toLowerCase(),
  }));

  const detectedConstructions: XRayAnalysisResult["detectedConstructions"] = [
    {
      skillId: "svo_core",
      labelZh: "主句核心脊梁",
      highlightSpan: "",
      noteZh: "先锁定深度为 0 的主句限定谓语动词，再看前后主宾。",
    },
  ];
  const negationAndScopeNotes: string[] = [];

  // 1. Detect Negative Inversion / Existential / Cleft / Quantifier Scope
  const lowerSent = sentence.toLowerCase();
  if (/^(not only|seldom|rarely|hardly|scarcely|never|little)\s+(did|do|does|have|has|had|can|could|was|were|is|are)\b/i.test(sentence)) {
    const m = sentence.match(/^([A-Za-z]+\s+[A-Za-z]+(?:\s+[A-Za-z]+)?)/);
    detectedConstructions.push({
      skillId: "inversion_negative",
      labelZh: "否定词句首部分倒装",
      highlightSpan: m?.[1] || values.slice(0, 3).join(" "),
      noteZh: "否定副词置于句首触发助动词提前倒装，主语紧跟在助动词之后！",
    });
  }

  if (/^there\s+(is|are|was|were|remains?|existed|appears?)\b/i.test(sentence)) {
    detectedConstructions.push({
      skillId: "existential_there",
      labelZh: "There be 存在句型",
      highlightSpan: values.slice(0, 3).join(" "),
      noteZh: "There 仅为引导词，真正被陈述的核心主语名词在系动词/存在动词之后。",
    });
  }

  if (/^it\s+(is|was)\s+[^,]{2,45}\s+(that|who)\b/i.test(sentence)) {
    detectedConstructions.push({
      skillId: "cleft_emphasis",
      labelZh: "It is...that 强调结构",
      highlightSpan: "It is/was ... that",
      noteZh: "被夹在 is/was 与 that 之间的成分是作者刻意聚光的唯一考点重心。",
    });
  }

  // Negation & quantifier scope radar
  if (/\bnot\s+(all|every|always|necessarily|entirely|completely)\b/i.test(sentence)) {
    const m = sentence.match(/\bnot\s+(?:all|every|always|necessarily|entirely|completely)\b/i);
    negationAndScopeNotes.push(
      `【部分否定辖域】「${m?.[0]}」表示“并非全部/不一定”，绝不等同于“全部不(none/never)”！`
    );
    detectedConstructions.push({
      skillId: "negation_quantifier_scope",
      labelZh: "部分否定辖域",
      highlightSpan: m?.[0] || "not all",
      noteZh: "雅思 T/F/NG 高频坑：部分否定常被题干偷换为全盘否定。",
    });
  }
  if (/\b(hardly|scarcely|seldom|rarely|devoid of|free of)\b/i.test(sentence)) {
    const m = sentence.match(/\b(hardly|scarcely|seldom|rarely|devoid of|free of)\b/i);
    negationAndScopeNotes.push(
      `【隐性否定词】句中不含 not，但「${m?.[0]}」将整句谓语极性反转为否定（几乎不/完全没有）！`
    );
    detectedConstructions.push({
      skillId: "negation_quantifier_scope",
      labelZh: "隐性准否定词",
      highlightSpan: m?.[0] || "hardly",
      noteZh: "不含 no/not 但表达否定意义，阅读时给谓语打上负号 (-)。",
    });
  }
  if (/\bfew\b/i.test(sentence) && !/\ba\s+few\b/i.test(sentence) && !/\bfewer\b/i.test(sentence)) {
    negationAndScopeNotes.push("【数量极性警示】裸用「few」意为“几乎没有（否定极性）”，注意与「a few（有一些）」严格区分！");
    detectedConstructions.push({
      skillId: "negation_quantifier_scope",
      labelZh: "few 否定极性",
      highlightSpan: "few",
      noteZh: "裸 few = 几乎没有（否定）；a few = 有几个（肯定）。",
    });
  }
  if (/\blittle\b/i.test(sentence) && !/\ba\s+little\b/i.test(sentence)) {
    negationAndScopeNotes.push("【数量极性警示】裸用「little」意为“几乎没有/微乎其微（否定极性）”！");
  }
  if (/\b(more|less|fewer|outweigh|outweighs|exceed|exceeds|than\s+that\s+of|than\s+those\s+of)\b/i.test(lowerSent)) {
    const m = sentence.match(/\b(more|less|fewer|outweighs?|exceeds?|than\s+that\s+of|than\s+those\s+of)\b/i);
    detectedConstructions.push({
      skillId: "comparative_ellipsis",
      labelZh: "比较级与指代结构",
      highlightSpan: m?.[0] || "than",
      noteZh: "核对比较双方是否对等，警惕题干掉包比较维度。",
    });
  }

  // 2. Clause Depth & Finite Verb vs Reduced Relative Disambiguation
  // Track clause boundaries across tokens
  let leadingSubordEnd = -1;
  if (
    tokens.length > 4 &&
    (SUBORD_CONJ.has(tokens[0].lower) ||
      (tokens[0].lower === "prior" && tokens[1]?.lower === "to") ||
      (tokens[0].lower === "in" && tokens[1]?.lower === "spite") ||
      tokens[0].lower === "despite" ||
      tokens[0].pos === "ADP" ||
      (tokens[0].pos === "VERB" && (tokens[0].lower.endsWith("ing") || tokens[0].lower.endsWith("ed"))))
  ) {
    const commaPos = tokens.findIndex((t) => t.value === ",");
    if (commaPos >= 2 && commaPos < tokens.length - 2) {
      leadingSubordEnd = commaPos;
      if (SUBORD_CONJ.has(tokens[0].lower) || tokens[0].lower === "despite" || tokens[0].lower === "notwithstanding") {
        detectedConstructions.push({
          skillId:
            /^(although|though|albeit|whereas|while|despite|notwithstanding)$/.test(tokens[0].lower)
              ? "adverbial_concession"
              : "adverbial_condition_cause",
          labelZh: /^(although|though|albeit|whereas|while|despite|notwithstanding)$/.test(tokens[0].lower)
            ? "前置让步/对比从句"
            : "前置条件/原因状从",
          highlightSpan: tokens
            .slice(0, Math.min(commaPos, 4))
            .map((t) => t.value)
            .join(" "),
          noteZh: "逗号前为铺垫/让步背景，逗号后的主句才是真正的信息重心！",
        });
      }
    }
  }

  // Scan main clause region (depth 0) for ONE OR MORE coordinated finite predicates!
  const mainVerbSpans: { start: number; end: number; text: string }[] = [];
  const coreConnectors: string[] = [];
  let subordDepth = 0;
  let parenDepth = 0;
  let foundFirstMainVerbInClause = false;

  const startScan = leadingSubordEnd >= 0 ? leadingSubordEnd + 1 : 0;
  if (leadingSubordEnd >= 0) {
    coreConnectors.push(tokens[0].value);
  }

  for (let i = startScan; i < tokens.length; i++) {
    const tok = tokens[i];
    const prev = i > 0 ? tokens[i - 1] : null;
    const next = i + 1 < tokens.length ? tokens[i + 1] : null;

    if (tok.value === "(" || tok.value === "—") {
      parenDepth++;
      continue;
    }
    if (tok.value === ")" || (parenDepth > 0 && tok.value === "—")) {
      parenDepth = Math.max(0, parenDepth - 1);
      continue;
    }

    // Check relative / subordinate clause entry
    const isProvidedThat = tok.lower === "provided" && next?.lower === "that";
    if (
      isProvidedThat ||
      SUBORD_CONJ.has(tok.lower) ||
      REL_PRONOUNS.has(tok.lower) ||
      (tok.lower === "that" &&
        prev &&
        (prev.pos === "NOUN" || prev.pos === "VERB" || prev.pos === "ADJ"))
    ) {
      subordDepth++;
      coreConnectors.push(isProvidedThat ? "provided that" : tok.value);
      if (REL_PRONOUNS.has(tok.lower) || (tok.lower === "that" && prev?.pos === "NOUN")) {
        detectedConstructions.push({
          skillId: "relative_clause",
          labelZh: "定语从句挂载",
          highlightSpan: `${prev?.value || ""} ${tok.value}`.trim(),
          noteZh: `${tok.value} 引导定语从句后置修饰先行词 ${prev?.value || "名词"}。`,
        });
      } else if (tok.lower === "that" && (prev?.pos === "VERB" || prev?.lemma === "contention" || prev?.lemma === "hypothesis")) {
        detectedConstructions.push({
          skillId: "noun_clause",
          labelZh: "名词性宾语/同位语从句",
          highlightSpan: `${prev?.value || ""} that`,
          noteZh: "that 后的完整从句是核心观点内容本身！",
        });
      }
      continue;
    }

    // Semicolon or comma + coordinating conjunction at depth 0 resets for a SECOND coordinated main predicate!
    if (
      tok.value === ";" ||
      (COORD_CONJ_SET.has(tok.lower) && prev?.value === "," && foundFirstMainVerbInClause)
    ) {
      subordDepth = 0;
      foundFirstMainVerbInClause = false;
      coreConnectors.push(tok.value === ";" && next ? `; ${next.value}` : tok.value);
      detectedConstructions.push({
        skillId: "coord_clauses",
        labelZh: "并列双主句结构",
        highlightSpan: tok.value,
        noteZh: "连接两个地位平等的并列主句，前后各有一个主句谓语！",
      });
      continue;
    }

    // Also allow coordinated VP ("provide access and narrow the gap")
    if (
      subordDepth === 0 &&
      parenDepth === 0 &&
      COORD_CONJ_SET.has(tok.lower) &&
      foundFirstMainVerbInClause &&
      next &&
      (next.pos === "VERB" || AUX_FINITE.has(next.lower) || (next.pos === "ADV" && tokens[i + 2]?.pos === "VERB"))
    ) {
      foundFirstMainVerbInClause = false;
      coreConnectors.push(tok.value);
      detectedConstructions.push({
        skillId: "coord_clauses",
        labelZh: "并列双谓语动作",
        highlightSpan: `${tok.value} ${next.value}`,
        noteZh: "同一个主语连续发出两个并列谓语动作。",
      });
      continue;
    }

    if (subordDepth > 0 || parenDepth > 0) continue;

    // Crucial Reduced Relative Check!
    // Pattern: [NOUN] + [V-ed] + [by/in/from/for/on/with/during/across/to] ... followed LATER by a real finite verb!
    // Example: "Basalt cores analyzed via paleomagnetism confirmed periodic reversals."
    if (
      !foundFirstMainVerbInClause &&
      (tok.pos === "VERB" || tok.pos === "ADJ") &&
      tok.lower.endsWith("ed") &&
      prev &&
      (prev.pos === "NOUN" || prev.pos === "PROPN") &&
      next &&
      (next.pos === "ADP" || next.lower === "via")
    ) {
      // Look ahead to see if another finite verb / aux occurs at depth 0 before clause end!
      const hasLaterFiniteVerb = tokens.slice(i + 2).some((later, offset) => {
        const absIdx = i + 2 + offset;
        const pTok = tokens[absIdx - 1];
        if (SUBORD_CONJ.has(later.lower) || REL_PRONOUNS.has(later.lower)) return false;
        return (
          AUX_FINITE.has(later.lower) ||
          (later.pos === "VERB" &&
            pTok?.lower !== "to" &&
            pTok?.pos !== "ADP" &&
            pTok?.pos !== "DET")
        );
      });

      if (hasLaterFiniteVerb) {
        detectedConstructions.push({
          skillId: "reduced_relative",
          labelZh: "过去分词后置定语 (非主句谓语!)",
          highlightSpan: `${prev.value} ${tok.value} ${next.value}`,
          noteZh: `切勿把「${tok.value}」当成主句谓语！它是省略了 which were 的后置分词修饰「${prev.value}」，真正的主句谓语在后面！`,
        });
        continue;
      }
    }

    // Check if tok starts a true finite verb phrase at depth 0
    const isInfinitive = prev?.lower === "to";
    const isGerundSubject = i === startScan && tok.lower.endsWith("ing");
    const afterPrep = prev?.pos === "ADP" || prev?.pos === "DET" || prev?.pos === "ADJ";

    if (
      !foundFirstMainVerbInClause &&
      !isInfinitive &&
      !isGerundSubject &&
      !afterPrep &&
      (AUX_FINITE.has(tok.lower) || tok.pos === "AUX" || tok.pos === "VERB")
    ) {
      let endIdx = i;
      let hasPassive = false;

      // Absorb auxiliary + adverb + lexical verb chain (e.g., "are exacerbated", "have gradually eroded", "can significantly impair")
      let k = i + 1;
      while (k < tokens.length && k <= i + 4) {
        const cand = tokens[k];
        if (
          cand.pos === "ADV" ||
          cand.lower === "not" ||
          cand.lower === "never" ||
          cand.lower === "been" ||
          cand.lower === "being"
        ) {
          k++;
          continue;
        }
        if (
          (AUX_FINITE.has(tok.lower) || tok.pos === "AUX") &&
          (cand.pos === "VERB" || cand.pos === "AUX" || cand.lower.endsWith("ed") || cand.lower.endsWith("en") || cand.lower.endsWith("ing"))
        ) {
          if (
            (/^(is|are|was|were|been|be)$/.test(tok.lower) || tokens.slice(i, k).some((x) => /^(be|been|being)$/.test(x.lower))) &&
            (cand.lower.endsWith("ed") || cand.lower.endsWith("en"))
          ) {
            hasPassive = true;
          }
          endIdx = k;
          k++;
          continue;
        }
        // Phrasal verb particle (e.g., accounted for, stemmed from)
        if (
          k === endIdx + 1 &&
          ((tokens[endIdx].lemma === "account" && cand.lower === "for") ||
            (tokens[endIdx].lemma === "stem" && cand.lower === "from") ||
            (tokens[endIdx].lemma === "rely" && cand.lower === "on") ||
            (tokens[endIdx].lemma === "lead" && cand.lower === "to") ||
            (tokens[endIdx].lemma === "result" && (cand.lower === "in" || cand.lower === "from")))
        ) {
          endIdx = k;
        }
        break;
      }

      const spanText = joinTokensClean(tokens.slice(i, endIdx + 1));
      mainVerbSpans.push({ start: i, end: endIdx, text: spanText });
      foundFirstMainVerbInClause = true;

      if (hasPassive) {
        detectedConstructions.push({
          skillId: "passive_voice",
          labelZh: "被动语态谓语",
          highlightSpan: spanText,
          noteZh: "主语是动作的承受者，注意 by 短语后的真正施事者。",
        });
      }
      i = endIdx;
    }
  }

  // Fallback if wink POS tagged a rare denominal verb as NOUN (e.g. "harbor", "curb", "offset", "outweigh")
  if (mainVerbSpans.length === 0 && tokens.length >= 2) {
    const fallbackIdx = Math.min(tokens.length - 1, startScan + 1);
    mainVerbSpans.push({
      start: fallbackIdx,
      end: fallbackIdx,
      text: tokens[fallbackIdx].value,
    });
  }

  // 3. Build Ordered Visual XRaySegments
  const segments: XRaySegment[] = [];
  let segSeq = 1;
  const makeId = () => `seg-${segSeq++}`;

  const firstVerb = mainVerbSpans[0];

  if (leadingSubordEnd >= 0) {
    segments.push({
      id: makeId(),
      type: "MODIFIER",
      text: joinTokensClean(tokens.slice(0, leadingSubordEnd + 1)),
      modifierCategory: SUBORD_CONJ.has(tokens[0].lower) ? "ADV_CLAUSE" : "PREP_PHRASE",
      roleTagZh: SUBORD_CONJ.has(tokens[0].lower) ? "前置状语从句" : "前置介短限定",
    });
  }

  // Subject zone [startScan .. firstVerb.start - 1]
  if (firstVerb.start > startScan) {
    const subjTokens = tokens.slice(startScan, firstVerb.start);
    // Split post-noun prepositional/reduced-relative modifier inside subject!
    const modStartInSubj = subjTokens.findIndex(
      (t, idx) =>
        idx >= 1 &&
        (t.pos === "ADP" ||
          REL_PRONOUNS.has(t.lower) ||
          (t.lower.endsWith("ed") && subjTokens[idx + 1]?.pos === "ADP") ||
          (t.lower.endsWith("ing") && idx >= 1 && subjTokens[idx - 1]?.pos === "NOUN"))
    );

    if (modStartInSubj > 0) {
      const headSubj = joinTokensClean(subjTokens.slice(0, modStartInSubj));
      const postMod = joinTokensClean(subjTokens.slice(modStartInSubj));
      const modTok = subjTokens[modStartInSubj];
      if (modTok.pos === "ADP") {
        detectedConstructions.push({
          skillId: "prep_chain",
          labelZh: "主语后置介短剥离",
          highlightSpan: postMod,
          noteZh: `剥掉「${postMod}」后，真正和谓语搭配的主语核心只有「${headSubj}」！`,
        });
      }
      segments.push({ id: makeId(), type: "SUBJECT_CORE", text: headSubj });
      segments.push({
        id: makeId(),
        type: "MODIFIER",
        text: postMod,
        modifierCategory: REL_PRONOUNS.has(modTok.lower)
          ? "REL_CLAUSE"
          : modTok.pos === "ADP"
          ? "PREP_PHRASE"
          : "REDUCED_REL",
        roleTagZh: `后置修饰 ${subjTokens[modStartInSubj - 1]?.value || "主语"}`,
      });
    } else {
      segments.push({
        id: makeId(),
        type: "SUBJECT_CORE",
        text: joinTokensClean(subjTokens),
      });
    }
  }

  // Iterate through main verbs & post-verb spans
  for (let vIdx = 0; vIdx < mainVerbSpans.length; vIdx++) {
    const vSpan = mainVerbSpans[vIdx];
    const nextVerbStart =
      vIdx + 1 < mainVerbSpans.length ? mainVerbSpans[vIdx + 1].start : tokens.length;

    segments.push({
      id: makeId(),
      type: "MAIN_VERB",
      text: vSpan.text,
    });

    if (vSpan.end + 1 < nextVerbStart) {
      const betweenTokens = tokens.slice(vSpan.end + 1, nextVerbStart);
      // Partition into core object/complement + modifier brackets + coordinating conjunction
      let ptr = 0;
      let hasObjCore = false;
      while (ptr < betweenTokens.length) {
        const cur = betweenTokens[ptr];
        if (COORD_CONJ_SET.has(cur.lower) && vIdx + 1 < mainVerbSpans.length && ptr >= betweenTokens.length - 4) {
          segments.push({
            id: makeId(),
            type: "COORD_CONJ",
            text: joinTokensClean(betweenTokens.slice(ptr)),
          });
          break;
        }

        const isModStarter =
          hasObjCore &&
          (REL_PRONOUNS.has(cur.lower) ||
            SUBORD_CONJ.has(cur.lower) ||
            (cur.pos === "ADP" && cur.lower !== "of") ||
            (cur.lower === "to" && betweenTokens[ptr + 1]?.pos === "VERB"));

        if (isModStarter) {
          let modEnd = betweenTokens.length;
          for (let m = ptr + 2; m < betweenTokens.length; m++) {
            const mt = betweenTokens[m];
            if (
              (COORD_CONJ_SET.has(mt.lower) && vIdx + 1 < mainVerbSpans.length && m >= betweenTokens.length - 4) ||
              REL_PRONOUNS.has(mt.lower) ||
              SUBORD_CONJ.has(mt.lower)
            ) {
              modEnd = m;
              break;
            }
          }
          segments.push({
            id: makeId(),
            type: "MODIFIER",
            text: joinTokensClean(betweenTokens.slice(ptr, modEnd)),
            modifierCategory: REL_PRONOUNS.has(cur.lower)
              ? "REL_CLAUSE"
              : SUBORD_CONJ.has(cur.lower)
              ? "ADV_CLAUSE"
              : cur.lower === "to"
              ? "INFINITIVE"
              : "PREP_PHRASE",
            roleTagZh: REL_PRONOUNS.has(cur.lower)
              ? "定语从句后置解释"
              : SUBORD_CONJ.has(cur.lower)
              ? "状语从句(条件/对比/让步)"
              : cur.lower === "to"
              ? "不定式目的/结果"
              : `介短限定(${cur.value})`,
          });
          ptr = modEnd;
        } else {
          let objEnd = ptr + 1;
          while (objEnd < betweenTokens.length) {
            const ot = betweenTokens[objEnd];
            if (
              (COORD_CONJ_SET.has(ot.lower) && vIdx + 1 < mainVerbSpans.length && objEnd >= betweenTokens.length - 4) ||
              REL_PRONOUNS.has(ot.lower) ||
              SUBORD_CONJ.has(ot.lower) ||
              (ot.pos === "ADP" && ot.lower !== "of") ||
              (ot.lower === "to" && betweenTokens[objEnd + 1]?.pos === "VERB")
            ) {
              break;
            }
            objEnd++;
          }
          segments.push({
            id: makeId(),
            type: "OBJECT_CORE",
            text: joinTokensClean(betweenTokens.slice(ptr, objEnd)),
          });
          hasObjCore = true;
          ptr = objEnd;
        }
      }
    }
  }

  const subjectCore = segments
    .filter((s) => s.type === "SUBJECT_CORE")
    .map((s) => s.text)
    .join(" ");
  const objectCore = segments
    .filter((s) => s.type === "OBJECT_CORE")
    .map((s) => s.text)
    .join(" / ");
  const mainVerbs = mainVerbSpans.map((m) => m.text);
  const mainVerbJoined = mainVerbs.join(" + ");

  detectedConstructions[0].highlightSpan = mainVerbJoined;

  const svoSkeletonEn = segments
    .filter((s) => s.type !== "MODIFIER")
    .map((s) => s.text)
    .join(" ")
    .replace(/\s+([,.;!?])/g, "$1");

  const lex = getOfflineLexicon();
  const glossHead = (span: string) => {
    const words = span.match(/[a-zA-Z]{3,}/g) || [];
    if (words.length === 0) return span;
    const head = words[words.length - 1];
    const { lemma } = lemmatizeWithWink(head);
    const hit = lex.words[lemma];
    const cn = hit?.[1]
      ? hit[1].replace(/^[a-z]+\.\s*/i, "").split(/[，,；;]/)[0].slice(0, 6)
      : head;
    return `${head}(${cn})`;
  };

  const svoSkeletonZh = `脊梁直译：${glossHead(subjectCore || "主语")} ➔ 【${mainVerbs
    .map((v) => glossHead(v))
    .join(" 并列 ")}】 ➔ ${objectCore ? glossHead(objectCore) : "状态补足"}`;

  const scaffold = computeSentenceScaffold(tokens, svoSkeletonEn, svoSkeletonZh, sentence, options?.knownLemmas);

  const { paraphrasePairs, trapWarnings } = options?.questionStem?.trim()
    ? matchParaphrasesOffline(sentence, options.questionStem)
    : { paraphrasePairs: [], trapWarnings: [] };

  // Deduplicate detectedConstructions by skillId
  const uniqueConstructions = Array.from(
    new Map(detectedConstructions.map((c) => [c.skillId, c])).values()
  );

  return {
    sentence,
    mainVerb: mainVerbs[0] || "",
    mainVerbs,
    coreConnectors,
    subjectCore,
    objectCore,
    svoSkeletonEn,
    svoSkeletonZh,
    fullTranslationZh: scaffold.step3OriginalZh,
    phraseChunks: splitSentenceIntoChunks(sentence),
    detectedConstructions: uniqueConstructions,
    negationAndScopeNotes,
    segments,
    paraphrasePairs,
    trapWarnings,
    scaffold,
    engine: "WINK_NLP",
  };
}

function joinTokensClean(toks: TokenInfo[]): string {
  let out = "";
  for (let i = 0; i < toks.length; i++) {
    const val = toks[i].value;
    if (i === 0) {
      out = val;
    } else if (/^[,.;:!?%)]$/.test(val) || val === "'s" || val === "n't") {
      out += val;
    } else if (toks[i - 1].value === "(" || toks[i - 1].value === "-") {
      out += val;
    } else if (val === "-") {
      out += val;
    } else {
      out += ` ${val}`;
    }
  }
  return out;
}

function computeSentenceScaffold(
  tokens: TokenInfo[],
  svoSkeletonEn: string,
  svoSkeletonZh: string,
  originalSentence: string,
  knownLemmas?: Set<string>
): SentenceScaffoldLadder {
  const lex = getOfflineLexicon();
  const wordTokens = tokens.filter((t) => /^[a-zA-Z]{2,}$/.test(t.value));
  let knownCount = 0;
  const unknownHighUtility: string[] = [];

  for (const t of wordTokens) {
    const lexEntry = lex.words[t.lemma];
    const lv = lexEntry?.[2] ?? 4;
    const isBasicKnown =
      t.pos === "DET" ||
      t.pos === "PRON" ||
      t.pos === "AUX" ||
      t.pos === "PART" ||
      t.pos === "CCONJ" ||
      (lv === 1 && t.lemma.length <= 6) ||
      (knownLemmas?.has(t.lemma) ?? false);

    if (isBasicKnown) {
      knownCount++;
    } else if (lv <= 3 && !unknownHighUtility.includes(t.value)) {
      unknownHighUtility.push(t.value);
    }
  }

  const coverage =
    wordTokens.length > 0
      ? Number((knownCount / wordTokens.length).toFixed(2))
      : 1.0;

  const needsScaffold = coverage < 0.8 || wordTokens.length >= 18;

  // Step 1: Minimal core preserving logical connector if any
  const leadConnectorMatch = originalSentence.match(
    /^(Although|Whereas|While|Because|Despite|Notwithstanding|If|Unless)\b[^,]+,/i
  );
  const step1MinimalEn = leadConnectorMatch
    ? `${leadConnectorMatch[1]} [condition], ${svoSkeletonEn}.`
    : `${svoSkeletonEn}.`;

  // Step 2: Intermediate bridge keeping first modifier layer + glossing top 2 unknown words
  const glossedOriginal = unknownHighUtility.slice(0, 3).reduce((acc, w) => {
    const { lemma } = lemmatizeWithWink(w);
    const cn = lex.words[lemma]?.[1]
      ?.replace(/^[a-z]+\.\s*/i, "")
      .split(/[，,；;]/)[0]
      .slice(0, 6);
    if (!cn) return acc;
    return acc.replace(new RegExp(`\\b${w}\\b`), `${w} [${cn}]`);
  }, originalSentence);

  return {
    knownTokenCoverage: coverage,
    unknownHighUtilityWords: unknownHighUtility.slice(0, 5),
    needsScaffold,
    step1MinimalEn,
    step1MinimalZh: `[AI 辅助极简脊梁] ${svoSkeletonZh}`,
    step2BridgeEn: glossedOriginal,
    step2BridgeZh: `[中阶词汇搭桥] 已为句中 ${unknownHighUtility.slice(0, 3).join(", ") || "核心词"} 挂载括号微释义，先连词块再读全句。`,
    step3OriginalEn: originalSentence,
    step3OriginalZh: `已知词覆盖率 ${Math.round(coverage * 100)}% · ${
      coverage >= 0.85 && coverage <= 0.96
        ? "处于黄金 i+1 可理解输入区"
        : coverage < 0.8
        ? "低于 80% 覆盖阈值，建议从 Step 1 极简阶梯逐级递进"
        : "词汇覆盖充足，直接冲刺 3 秒抓主干"
    }`,
  };
}
