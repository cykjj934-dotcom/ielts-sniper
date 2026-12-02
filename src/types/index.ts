export type TrackType = "RECOGNIZE_ONLY" | "ACTIVE_SPELL";

export type SkillType =
  | "written_recognize"
  | "auditory_recognize"
  | "active_spell_produce";

export type TransferStage = 0 | 1 | 2 | 3;
// 0 = 未验证, 1 = 原句识记, 2 = 异构新句迁移, 3 = 同义替换实战通关

export type LexemeItemType =
  | "word"
  | "collocation"
  | "phrasal_verb"
  | "function_word";

export type ErrorRootCauseCategory =
  | "核心词不认识"
  | "熟词僻义误判"
  | "主干谓语找错（把从句/非谓语当主句）"
  | "修饰挂载或指代错位"
  | "否定/数量范围误读 (not all / few / hardly)"
  | "同义替换未识破"
  | "原文定位跑偏"
  | "无中生有过度推理 (NG误选T/F)"
  | "听音连读吞音未切分"
  | "听懂但拼写/单复数失误";

export interface SkillMemoryState {
  id: number;
  senseId: number;
  skillType: SkillType;
  enabled: boolean;
  fsrsState: number; // 0=New, 1=Learning, 2=Review, 3=Relearning
  stability: number;
  difficulty: number;
  elapsedDays: number;
  scheduledDays: number;
  learningSteps: number;
  due: string;
  reps: number;
  lapses: number;
  lastReview: string | null;
  medianLatencyMs: number;
  recentLatencies: number[];
  hintDependencyRate: number;
  hintUses: number;
  contextDiversityCount: number;
  verifiedTransferStage: TransferStage;
  stage2ReadyAt: string | null;
  retrievability: number;
}

export interface LexicalSenseCard {
  id: number; // sense_id (also synced with legacy card id where applicable)
  lexemeId: number;
  lemma: string;
  surfaceForm: string;
  pos: string;
  senseKey: string;
  itemType: LexemeItemType;
  ipa: string;
  conciseMeaningZh: string;
  contextualMeaningZh: string; // alias for compatibility
  contextSentence: string;
  sentenceTranslationZh: string;
  stage2TransferSentence: string;
  stage2TransferTranslationZh: string;
  stage2DomainTag: string;
  stage3QuestionStem: string;
  stage3PassageSnippet: string;
  stage3ExpectedLabel: "TRUE" | "FALSE" | "NOT_GIVEN";
  stage3ExplanationZh: string;
  ieltsSynonyms: string[];
  track: TrackType;
  sourceTag: string;
  wordRoot: string;
  homophones: string[];
  confusables: string[];
  nuanceNote: string;
  mnemonicNote: string;
  isPolysemyTrap: boolean;
  isLowPriorityJargon: boolean;
  isMastered: boolean;
  frequencyBand: string; // e.g., "NGSL-1K", "NAWL-Core", "Glue-Function", "IELTS-538", "IELTS-179"
  utilityScore: number;
  utilityBreakdown: {
    coverageGain: number;
    ieltsRelevance: number;
    transferBreadth: number;
    urgencyBoost: number;
    masteryProb: number;
    learningCost: number;
  };
  skills: Record<SkillType, SkillMemoryState>;
  createdAt: string;
}

// Backward-compatible alias used in v1 helpers
export interface VocabCard {
  id: number;
  lemma: string;
  surfaceForm: string;
  ipa: string;
  contextSentence: string;
  sentenceTranslationZh: string;
  contextualMeaningZh: string;
  ieltsSynonyms: string[];
  track: TrackType;
  sourceTag: string;
  wordRoot: string;
  homophones: string[];
  confusables: string[];
  nuanceNote: string;
  mnemonicNote: string;
  isMastered: boolean;
  due: string;
  stability: number;
  difficulty: number;
  elapsedDays: number;
  scheduledDays: number;
  reps: number;
  lapses: number;
  state: number;
  lastReview: string | null;
  createdAt: string;
}

export interface SprintSettings {
  examDate: string;
  targetBand: string;
  dailyBudgetMinutes: number; // default 240 (180-480)
  restIntervalMinutes: number; // default 50
  llmBaseUrl: string;
  llmApiKey: string; // Masked when returned to client!
  hasApiKey?: boolean;
  llmModel: string;
  llmVisionModel: string;
  speechAccent: "en-GB" | "en-AU" | "en-US";
  speechRate: number;
  enableSoundEffects: boolean;
  enableSlowReplayOnError: boolean;
  desiredRetention: number; // 0.85 - 0.93, default 0.90
  captureToken: string;
  courseProgressNote: string;
}

export interface ReviewPreviewIntervals {
  again: string;
  hard: string;
  good: string;
  easy: string;
  sprintFactor: number;
  daysUntilExam: number;
}

export interface QueueReviewItem {
  sense: LexicalSenseCard;
  activeSkill: SkillType;
  skillState: SkillMemoryState;
  isRefresherOnly: boolean;
  drillStage: 1 | 2 | 3; // 1 = Stage A (Original), 2 = Stage B (Delayed Transfer), 3 = Stage C (Paraphrase Trap)
  intervals: ReviewPreviewIntervals;
  chunks: string[];
}

export interface GrammarSkillNode {
  id: string;
  nameZh: string;
  categoryZh: string;
  descriptionZh: string;
  prerequisites: string[];
  pKnown: number;
  pLearn: number;
  pGuess: number;
  pSlip: number;
  evidenceCount: number;
  lastUpdatedAt: string;
}

export interface XRaySegment {
  id: string;
  type: "SUBJECT_CORE" | "MAIN_VERB" | "COORD_CONJ" | "OBJECT_CORE" | "MODIFIER" | "NEGATION_SCOPE";
  text: string;
  modifierCategory?:
    | "PREP_PHRASE"
    | "REL_CLAUSE"
    | "REDUCED_REL"
    | "ADV_CLAUSE"
    | "NOUN_CLAUSE"
    | "PARTICIPLE"
    | "APPOSITIVE"
    | "INFINITIVE"
    | "INVERSION_CLEFT"
    | "EXISTENTIAL";
  roleTagZh?: string;
}

export interface ParaphrasePair {
  questionSpan: string;
  passageSpan: string;
  relationZh: string;
}

export interface TrapWarning {
  trapType:
    | "SCOPE_SHIFT"
    | "POLARITY_REVERSAL"
    | "UNSTATED_COMPARISON"
    | "CAUSAL_CONFUSION"
    | "CLEAN_MATCH";
  badgeZh: string;
  verdictHintZh: string;
  explanationZh: string;
}

export interface SentenceScaffoldLadder {
  knownTokenCoverage: number;
  unknownHighUtilityWords: string[];
  needsScaffold: boolean;
  step1MinimalEn: string;
  step1MinimalZh: string;
  step2BridgeEn: string;
  step2BridgeZh: string;
  step3OriginalEn: string;
  step3OriginalZh: string;
}

export interface XRayAnalysisResult {
  sentence: string;
  mainVerb: string;
  mainVerbs: string[]; // Supports coordinated multiple predicates!
  coreConnectors: string[];
  subjectCore: string;
  objectCore: string;
  svoSkeletonEn: string;
  svoSkeletonZh: string;
  fullTranslationZh: string;
  phraseChunks: string[];
  detectedConstructions: {
    skillId: string;
    labelZh: string;
    highlightSpan: string;
    noteZh: string;
  }[];
  negationAndScopeNotes: string[];
  segments: XRaySegment[];
  paraphrasePairs: ParaphrasePair[];
  trapWarnings: TrapWarning[];
  scaffold: SentenceScaffoldLadder;
  engine: "LLM" | "WINK_NLP";
}

export interface WordEnrichmentResult {
  surfaceForm: string;
  lemma: string;
  pos: string;
  itemType: LexemeItemType;
  ipa: string;
  contextualMeaningZh: string;
  sentenceTranslationZh: string;
  ieltsSynonyms: string[];
  recommendedTrack: TrackType;
  skipWarning: string | null;
  wordRoot: string;
  homophones: string[];
  confusables: string[];
  nuanceNote: string;
  isPolysemyTrap: boolean;
  frequencyBand: string;
  engine: "LLM" | "WINK_LEXICON";
}

export interface NextBestActionRecommendation {
  actionId:
    | "review_due"
    | "exam_refresher"
    | "transfer_stage2"
    | "syntax_bkt_drill"
    | "gap_foundation"
    | "listening_ab"
    | "baseline_diagnostic";
  titleZh: string;
  durationMinutes: number;
  whySelectedZh: string;
  expectedGainZh: string;
  targetTab:
    | "review"
    | "xray"
    | "gap"
    | "juicer"
    | "listening"
    | "diagnostic"
    | "coaches"
    | "assessment";
  ctaTextZh: string;
  secondaryParam?: string;
}

export interface HomeCommandPayload {
  examDate: string;
  daysRemaining: number;
  nextBestAction: NextBestActionRecommendation;
  budget: {
    dailyBudgetMinutes: number;
    predictedDueMinutes: number;
    completedMinutesToday: number;
    utilizationPct: number;
    circuitBreakerTripped: boolean;
    allowedNewItemsToday: number;
    restIntervalMinutes: number;
  };
  queues: {
    dueWrittenCount: number;
    dueAuditoryCount: number;
    dueSpellCount: number;
    dueTotalCount: number;
    stage2PendingCount: number;
    examRefresherCount: number;
    reviewedEventsToday: number;
    canUndoLastReview: boolean;
  };
  topBottlenecks: {
    kind: "GRAMMAR" | "VOCAB_GAP" | "ERROR_ROOT" | "LATENCY";
    titleZh: string;
    metricZh: string;
    actionTab: string;
  }[];
  coverageSummary: {
    estimatedReadingCoverageLowPct: number;
    estimatedReadingCoverageHighPct: number;
    verifiedStage2Count: number;
    verifiedStage3Count: number;
    totalSenses: number;
  };
}

export interface MistakeDiagnosisResult {
  rootCauseCategory: ErrorRootCauseCategory;
  needsBinaryDisambiguation: boolean;
  disambiguationPromptZh?: string;
  ambiguousWord?: string;
  locatorCheckZh: string;
  trapMechanismZh: string;
  ironRuleZh: string;
  remediationDrills: string[];
  paraphrasePairs: ParaphrasePair[];
  engine: "LLM" | "OFFLINE_RULE";
}

export interface RewrittenSentenceItem {
  english: string;
  chineseMeaning: string;
  chunks: string[];
  coreConnector: string;
  connectorLogicZh: string;
  keySpellWord: string;
  keySpellMeaningZh: string;
}

export interface RewriteCoachResult {
  mode: "WRITING_TASK2" | "SPEAKING_PART23";
  bandTarget: string;
  items: RewrittenSentenceItem[];
  vocabCeilingNoteZh: string;
  engine: "LLM" | "OFFLINE_RULE";
}

export interface DailyScheduleBlock {
  id: string;
  timeRange: string;
  titleZh: string;
  detailZh: string;
  moduleLink: "review" | "juicer" | "xray" | "coaches" | "deck";
  completed: boolean;
}

export interface SpellingErrorStat {
  cardId: number;
  lemma: string;
  surfaceForm: string;
  contextualMeaningZh: string;
  errorCount: number;
  lastWrongInput: string;
  lastErrorAt: string;
}

export interface DashboardPayload {
  examDate: string;
  daysRemaining: number;
  sprintCompressionFactor: number;
  lexicalCoverage: {
    baselinePct: number;
    icebreakTargetPct: number;
    lauferTargetPct: number;
    currentEstimatedPct: number;
    totalCards: number;
    recognizeCount: number;
    activeSpellCount: number;
    reviewedCards: number;
    matureCards: number;
    masteredShieldedCount: number;
  };
  queues: {
    dueNowTotal: number;
    dueRecognize: number;
    dueActiveSpell: number;
    newUnseenCount: number;
    reviewedTodayCount: number;
    morningQueueCount: number;
    nightQueueCount: number;
  };
  dailySchedule: DailyScheduleBlock[];
  spellingBlacklist: SpellingErrorStat[];
}
