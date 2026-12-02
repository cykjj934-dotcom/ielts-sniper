import crypto from "crypto";
import { z } from "zod";
import {
  ErrorRootCauseCategory,
  MistakeDiagnosisResult,
  RewriteCoachResult,
  WordEnrichmentResult,
  XRayAnalysisResult,
} from "@/types";
import {
  getAllLexicalSenseCards,
  getDb,
  getGrammarSkills,
  getSprintSettingsInternal,
  insertOrUpdateCard,
} from "./db";
import {
  diagnoseReadingMistakeOffline,
  enrichWordOffline,
  rewriteLowVocabCoachOffline,
  splitSentenceIntoChunks,
} from "./nlp-offline";
import { lemmatizeWithWink, parseSentenceWithWink } from "./syntax-bkt";

function isLlmConfigured(baseUrl: string, apiKey: string): boolean {
  if (apiKey && apiKey.trim().length > 3) return true;
  if (/localhost:(11434|1234)|127\.0\.0\.1:(11434|1234)/.test(baseUrl)) return true;
  return false;
}

function normalizeEndpoint(baseUrl: string): string {
  const clean = baseUrl.trim().replace(/\/+$/, "");
  if (clean.endsWith("/chat/completions")) return clean;
  if (clean.endsWith("/v1")) return `${clean}/chat/completions`;
  return `${clean}/v1/chat/completions`;
}

function makeSemanticCacheKey(taskType: string, payload: unknown): string {
  const norm = JSON.stringify(payload).toLowerCase().trim();
  const digest = crypto.createHash("sha256").update(`${taskType}::${norm}`).digest("hex");
  return `${taskType}_${digest.slice(0, 32)}`;
}

function readAiCache<T>(cacheKey: string): T | null {
  try {
    const db = getDb();
    const row = db
      .prepare("SELECT response_json FROM ai_cache WHERE cache_key = ?")
      .get(cacheKey) as { response_json: string } | undefined;
    if (!row) return null;
    db.prepare("UPDATE ai_cache SET hit_count = hit_count + 1 WHERE cache_key = ?").run(
      cacheKey
    );
    return JSON.parse(row.response_json) as T;
  } catch {
    return null;
  }
}

function writeAiCache(cacheKey: string, taskType: string, value: unknown, estTokens = 320) {
  try {
    const db = getDb();
    db.prepare(
      `INSERT OR REPLACE INTO ai_cache (
        cache_key, task_type, response_json, hit_count, estimated_tokens_saved, created_at
      ) VALUES (?, ?, ?, 0, ?, ?)`
    ).run(cacheKey, taskType, JSON.stringify(value), estTokens, new Date().toISOString());
  } catch {
    // ignore cache write failure
  }
}

function extractJsonObject(raw: string): unknown | null {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  const firstBrace = candidate.indexOf("{");
  const lastBrace = candidate.lastIndexOf("}");
  if (firstBrace === -1 || lastBrace === -1 || lastBrace <= firstBrace) {
    return null;
  }
  try {
    return JSON.parse(candidate.slice(firstBrace, lastBrace + 1));
  } catch {
    return null;
  }
}

async function callValidatedLlmJson<T>(
  taskType: string,
  cachePayload: unknown,
  schema: z.ZodType<T>,
  messages: unknown[],
  useVisionModel = false,
  timeoutMs = 16000
): Promise<T | null> {
  const settings = getSprintSettingsInternal();
  if (!isLlmConfigured(settings.llmBaseUrl, settings.llmApiKey)) {
    return null;
  }

  const cacheKey = makeSemanticCacheKey(taskType, cachePayload);
  if (!useVisionModel) {
    const hit = readAiCache<T>(cacheKey);
    if (hit) {
      const check = schema.safeParse(hit);
      if (check.success) return check.data;
    }
  }

  const endpoint = normalizeEndpoint(settings.llmBaseUrl);
  const model = useVisionModel
    ? settings.llmVisionModel || settings.llmModel
    : settings.llmModel;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (settings.llmApiKey.trim()) {
      headers.Authorization = `Bearer ${settings.llmApiKey.trim()}`;
    }

    const res = await fetch(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify({ model, messages, temperature: 0.15 }),
      signal: controller.signal,
    });

    if (!res.ok) return null;
    const data = (await res.json()) as {
      choices?: { message?: { content?: string } }[];
    };
    const content = data?.choices?.[0]?.message?.content;
    if (!content) return null;

    const rawObj = extractJsonObject(content);
    if (!rawObj) return null;

    const parsed = schema.safeParse(rawObj);
    if (!parsed.success) return null;

    if (!useVisionModel) {
      writeAiCache(cacheKey, taskType, parsed.data, 350);
    }
    return parsed.data;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// ============================================================================
// ZOD SCHEMAS FOR LLM RESPONSES & EXTERNAL IMPORTS
// ============================================================================

const WordEnrichSchema = z.object({
  lemma: z.string().min(1),
  pos: z.string().optional(),
  ipa: z.string().optional(),
  contextualMeaningZh: z.string().min(1).max(20),
  sentenceTranslationZh: z.string().min(2),
  ieltsSynonyms: z.array(z.string()).max(6).optional(),
  recommendedTrack: z.enum(["RECOGNIZE_ONLY", "ACTIVE_SPELL"]).optional(),
  skipWarning: z.string().nullable().optional(),
});

const XRayLlmRefineSchema = z.object({
  mainVerbs: z.array(z.string()).min(1),
  svoSkeletonEn: z.string().min(3),
  svoSkeletonZh: z.string().min(2),
  fullTranslationZh: z.string().min(2),
});

const MistakeDiagnosisSchema = z.object({
  rootCauseCategory: z.string(),
  locatorCheckZh: z.string().min(2),
  trapMechanismZh: z.string().min(2),
  ironRuleZh: z.string().min(2).max(28),
  remediationDrills: z.array(z.string()).optional(),
});

const RewriteCoachSchema = z.object({
  items: z
    .array(
      z.object({
        english: z.string().min(5),
        chineseMeaning: z.string().min(2),
        chunks: z.array(z.string()).optional(),
        coreConnector: z.string().optional(),
        connectorLogicZh: z.string().optional(),
        keySpellWord: z.string().optional(),
        keySpellMeaningZh: z.string().optional(),
      })
    )
    .min(1),
  vocabCeilingNoteZh: z.string().optional(),
});

export async function enrichWordSmart(
  clickedWord: string,
  sentence: string
): Promise<WordEnrichmentResult> {
  const offline = enrichWordOffline(clickedWord, sentence);
  const { lemma: winkLem, pos: winkPos } = lemmatizeWithWink(offline.surfaceForm);

  const llm = await callValidatedLlmJson(
    "enrich_word",
    { w: offline.surfaceForm, s: sentence },
    WordEnrichSchema,
    [
      {
        role: "system",
        content:
          "你是雅思词汇数字孪生架构师。针对句子中的目标词输出严格JSON，剥离无关义项，仅保留该句中的唯一精准语境义（≤12汉字），标注词性 pos (VERB/NOUN/ADJ/ADV/PHRASE)，给出2-3个雅思同义替换词，并判断轨道 RECOGNIZE_ONLY 或 ACTIVE_SPELL。",
      },
      {
        role: "user",
        content: JSON.stringify({ clickedWord: offline.surfaceForm, sentence }),
      },
    ]
  );

  if (!llm) {
    return {
      ...offline,
      lemma: winkLem || offline.lemma,
      pos: winkPos || offline.pos,
    };
  }

  return {
    ...offline,
    lemma: llm.lemma.toLowerCase(),
    pos: llm.pos || winkPos || offline.pos,
    ipa: llm.ipa || offline.ipa,
    contextualMeaningZh: llm.contextualMeaningZh.slice(0, 14),
    sentenceTranslationZh: llm.sentenceTranslationZh,
    ieltsSynonyms:
      llm.ieltsSynonyms && llm.ieltsSynonyms.length > 0
        ? llm.ieltsSynonyms.slice(0, 4)
        : offline.ieltsSynonyms,
    recommendedTrack: llm.recommendedTrack || offline.recommendedTrack,
    skipWarning: llm.skipWarning ?? offline.skipWarning,
    engine: "LLM",
  };
}

export async function dissectSentenceSmart(
  sentence: string,
  questionStem?: string
): Promise<XRayAnalysisResult> {
  const senses = getAllLexicalSenseCards();
  const knownLemmas = new Set(
    senses
      .filter((s) => (s.skills.written_recognize?.reps ?? 0) > 0 || s.isMastered)
      .map((s) => s.lemma.toLowerCase())
  );

  const winkParsed = parseSentenceWithWink(sentence, {
    questionStem,
    knownLemmas,
  });

  const llm = await callValidatedLlmJson(
    "xray_refine",
    { s: sentence, q: questionStem || "" },
    XRayLlmRefineSchema,
    [
      {
        role: "system",
        content:
          "你是雅思长难句谓语手术专家。返回严格JSON：{ mainVerbs: string[], svoSkeletonEn: string, svoSkeletonZh: string, fullTranslationZh: string }。",
      },
      {
        role: "user",
        content: JSON.stringify({ sentence, questionStem: questionStem || null }),
      },
    ]
  );

  if (!llm) {
    return winkParsed;
  }

  return {
    ...winkParsed,
    mainVerb: llm.mainVerbs[0] || winkParsed.mainVerb,
    mainVerbs: llm.mainVerbs,
    svoSkeletonEn: llm.svoSkeletonEn,
    svoSkeletonZh: llm.svoSkeletonZh,
    fullTranslationZh: llm.fullTranslationZh,
    engine: "LLM",
  };
}

export async function extractVisionOcrWordsSmart(imageBase64DataUrl: string): Promise<{
  items: { word: string; sentence: string }[];
  usedVisionLlm: boolean;
}> {
  const VisionSchema = z.object({
    items: z.array(z.object({ word: z.string().min(1), sentence: z.string().min(4) })),
  });

  const llm = await callValidatedLlmJson(
    "vision_ocr",
    { len: imageBase64DataUrl.length },
    VisionSchema,
    [
      {
        role: "system",
        content:
          "请从图片中提取标记或高价值的雅思学术词/听力考点词及其完整原句，排除冷门人名地名。返回严格JSON: { \"items\": [{ \"word\": \"...\", \"sentence\": \"...\" }] }。",
      },
      {
        role: "user",
        content: [
          { type: "text", text: "提取重点词及原句JSON" },
          { type: "image_url", image_url: { url: imageBase64DataUrl } },
        ],
      },
    ],
    true,
    24000
  );

  if (llm && llm.items.length > 0) {
    return { items: llm.items, usedVisionLlm: true };
  }
  return { items: [], usedVisionLlm: false };
}

export async function diagnoseReadingMistakeSmart(params: {
  question: string;
  passageSentence: string;
  myWrongAnswer: string;
  correctAnswer: string;
}): Promise<MistakeDiagnosisResult> {
  const offline = diagnoseReadingMistakeOffline(params);
  const llm = await callValidatedLlmJson(
    "mistake_diag",
    params,
    MistakeDiagnosisSchema,
    [
      {
        role: "system",
        content:
          "你是雅思错题根因诊断专家。请将错因归入十类之一（核心词不认识 / 熟词僻义误判 / 主干谓语找错（把从句/非谓语当主句） / 修饰挂载或指代错位 / 否定/数量范围误读 (not all / few / hardly) / 同义替换未识破 / 原文定位跑偏 / 无中生有过度推理 (NG误选T/F) / 听音连读吞音未切分 / 听懂但拼写/单复数失误），输出严格JSON。",
      },
      { role: "user", content: JSON.stringify(params) },
    ]
  );

  if (!llm) return offline;

  return {
    ...offline,
    rootCauseCategory: (llm.rootCauseCategory as ErrorRootCauseCategory) || offline.rootCauseCategory,
    locatorCheckZh: llm.locatorCheckZh,
    trapMechanismZh: llm.trapMechanismZh,
    ironRuleZh: llm.ironRuleZh.slice(0, 22),
    remediationDrills:
      llm.remediationDrills && llm.remediationDrills.length > 0
        ? llm.remediationDrills
        : offline.remediationDrills,
    engine: "LLM",
  };
}

export async function rewriteLowVocabCoachSmart(params: {
  input: string;
  mode: "WRITING_TASK2" | "SPEAKING_PART23";
}): Promise<RewriteCoachResult> {
  const offline = rewriteLowVocabCoachOffline(params);
  const llm = await callValidatedLlmJson(
    "rewrite_2000",
    params,
    RewriteCoachSchema,
    [
      {
        role: "system",
        content:
          "你是雅思口写2000熟词6.5分改写教练。严禁生僻大词，100%使用高频熟词 + 逻辑连词 (although / whereas / because / therefore / which leads to) 输出2句改写JSON。",
      },
      { role: "user", content: JSON.stringify(params) },
    ]
  );

  if (!llm) return offline;

  return {
    mode: params.mode,
    bandTarget: "Band 6.0 - 6.5 (2000熟词+逻辑连接词)",
    items: llm.items.map((it) => ({
      english: it.english,
      chineseMeaning: it.chineseMeaning,
      chunks:
        it.chunks && it.chunks.length >= 3
          ? it.chunks
          : splitSentenceIntoChunks(it.english),
      coreConnector: it.coreConnector || "逻辑连接词",
      connectorLogicZh: it.connectorLogicZh || "熟词串联因果转折",
      keySpellWord: it.keySpellWord || "therefore",
      keySpellMeaningZh: it.keySpellMeaningZh || "重点必拼词",
    })),
    vocabCeilingNoteZh: llm.vocabCeilingNoteZh || offline.vocabCeilingNoteZh,
    engine: "LLM",
  };
}

// ============================================================================
// PILLAR 6.3: CHATGPT & ONLINE COURSE CO-PILOT BRIDGE (SANITIZED ZOD IMPORT)
// ============================================================================

function sanitizeText(raw: string, maxLen = 400): string {
  return raw
    .replace(/<[^>]*>/g, "")
    .replace(/[\u0000-\u001F\u007F]/g, " ")
    .replace(/ignore\s+previous\s+instructions/gi, "[filtered]")
    .trim()
    .slice(0, maxLen);
}

export function buildChatGptTutorContextPack() {
  const db = getDb();
  const settings = getSprintSettingsInternal();
  const grammar = getGrammarSkills()
    .sort((a, b) => a.pKnown - b.pKnown)
    .slice(0, 5);
  const senses = getAllLexicalSenseCards();
  const weakPolysemy = senses
    .filter((s) => s.isPolysemyTrap && (s.skills.written_recognize?.verifiedTransferStage ?? 0) < 2)
    .slice(0, 8)
    .map((s) => `${s.lemma} (${s.pos}: ${s.conciseMeaningZh})`);

  const errorDist = db
    .prepare(
      "SELECT root_cause_category as cat, COUNT(*) as cnt FROM error_diagnoses GROUP BY root_cause_category ORDER BY cnt DESC LIMIT 6"
    )
    .all() as { cat: string; cnt: number }[];

  const markdownPrompt = [
    "# IELTS-Sniper V2 学习者实时数字孪生诊断包（可直接发给 ChatGPT 私教）",
    `- 目标首考日期：${settings.examDate}（目标分数：Band ${settings.targetBand}）`,
    `- 当前网课进度备注：${settings.courseProgressNote || "未填写"}`,
    `- 核心画像：阅读词汇起步期，重点攻克「逻辑胶水词 + 熟词僻义 + 3秒抓主句谓语」。`,
    "",
    "## 1. 当前 Top 5 语法结构薄弱点 (BKT 追踪)",
    ...grammar.map(
      (g, i) => `${i + 1}. ${g.nameZh} — 掌握概率 ${Math.round(g.pKnown * 100)}%`
    ),
    "",
    "## 2. 待突破熟词僻义坑词",
    weakPolysemy.join(" | ") || "暂无",
    "",
    "## 3. 近期错题根因分布",
    ...(errorDist.length > 0
      ? errorDist.map((e) => `- ${e.cat}: ${e.cnt} 次`)
      : ["- 暂无错题归因记录"]),
    "",
    "## 请按以下 JSON 格式为我生成 3-5 条针对性剑雅风格微训练卡（我可直接粘贴回 IELTS-Sniper 导入）：",
    '```json\n{\n  "cards": [\n    {\n      "word": "albeit",\n      "pos": "CONJ",\n      "conciseMeaningZh": "尽管；虽然",\n      "contextSentence": "Reforestation restored canopy cover, albeit with lower species diversity.",\n      "sentenceTranslationZh": "重新造林恢复了树冠覆盖，尽管物种多样性较低。",\n      "ieltsSynonyms": ["although", "even though"],\n      "track": "RECOGNIZE_ONLY"\n    }\n  ]\n}\n```',
  ].join("\n");

  return {
    generatedAt: new Date().toISOString(),
    courseProgressNote: settings.courseProgressNote,
    topGrammarBottlenecks: grammar,
    weakPolysemy,
    errorDist,
    markdownPrompt,
  };
}

const ExternalPackSchema = z.object({
  cards: z
    .array(
      z.object({
        word: z.string().min(1).max(60),
        pos: z.string().max(20).optional(),
        conciseMeaningZh: z.string().min(1).max(30),
        contextSentence: z.string().min(8).max(400),
        sentenceTranslationZh: z.string().max(400).optional(),
        ieltsSynonyms: z.array(z.string().max(40)).max(6).optional(),
        track: z.enum(["RECOGNIZE_ONLY", "ACTIVE_SPELL"]).optional(),
      })
    )
    .min(1)
    .max(60),
});

export function validateAndImportExternalPack(rawText: string): {
  importedCount: number;
} {
  const obj = extractJsonObject(rawText);
  if (!obj) {
    throw new Error("未检测到合法的 JSON 对象，请复制包含 { \"cards\": [...] } 的完整内容");
  }
  const parsed = ExternalPackSchema.safeParse(obj);
  if (!parsed.success) {
    throw new Error(`JSON 字段校验未通过: ${parsed.error.issues[0]?.message || "格式不符"}`);
  }

  let count = 0;
  for (const item of parsed.data.cards) {
    const cleanWord = sanitizeText(item.word, 50);
    const cleanSent = sanitizeText(item.contextSentence, 360);
    const enriched = enrichWordOffline(cleanWord, cleanSent);
    insertOrUpdateCard({
      lemma: enriched.lemma,
      surfaceForm: cleanWord,
      pos: item.pos ? sanitizeText(item.pos, 16).toUpperCase() : enriched.pos,
      ipa: enriched.ipa,
      contextualMeaningZh: sanitizeText(item.conciseMeaningZh, 16),
      contextSentence: cleanSent,
      sentenceTranslationZh: item.sentenceTranslationZh
        ? sanitizeText(item.sentenceTranslationZh, 360)
        : enriched.sentenceTranslationZh,
      ieltsSynonyms: (item.ieltsSynonyms || enriched.ieltsSynonyms).map((s) =>
        sanitizeText(s, 30)
      ),
      track: item.track || enriched.recommendedTrack,
      sourceTag: "AI私教与网课同步导入",
      wordRoot: enriched.wordRoot,
      homophones: enriched.homophones,
      confusables: enriched.confusables,
      nuanceNote: enriched.nuanceNote,
    });
    count++;
  }

  return { importedCount: count };
}
