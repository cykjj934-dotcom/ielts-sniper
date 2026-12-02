import {
  Card as FSRSCard,
  createEmptyCard,
  default_w,
  fsrs,
  generatorParameters,
  Grade,
  Rating,
  State,
} from "ts-fsrs";
import {
  ReviewPreviewIntervals,
  SkillMemoryState,
  VocabCard,
} from "@/types";

export function computeDaysUntilExam(examDateStr: string, now: Date = new Date()): number {
  const parsed = new Date(`${examDateStr}T09:00:00`);
  if (Number.isNaN(parsed.getTime())) return 28;
  const diffMs = parsed.getTime() - now.getTime();
  return Math.max(1, Math.ceil(diffMs / (1000 * 60 * 60 * 24)));
}

export function computeSprintCompressionFactor(daysUntilExam: number): number {
  // V2 keeps FSRS intervals honest (1.0) and routes pre-exam cramming to the isolated Refresher Pool
  return daysUntilExam <= 21 ? 1.0 : 1.0;
}

/**
 * FSRS Power-Law Retrievability R(t) = (1 + (19/81) * t / S)^(-0.5)
 */
export function computeRetrievability(
  stability: number,
  lastReviewIso: string | null,
  reps: number,
  now: Date = new Date()
): number {
  if (reps <= 0 || stability <= 0 || !lastReviewIso) return 0;
  const elapsedDays = Math.max(
    0,
    (now.getTime() - new Date(lastReviewIso).getTime()) / (1000 * 60 * 60 * 24)
  );
  const factor = 19 / 81;
  const r = Math.pow(1 + (factor * elapsedDays) / Math.max(0.05, stability), -0.5);
  return Number(Math.min(0.999, Math.max(0.01, r)).toFixed(4));
}

export function buildHonestFSRS(
  desiredRetention: number = 0.9,
  customWeights?: number[]
) {
  const clampedRetention = Math.min(0.93, Math.max(0.85, desiredRetention));
  const params = generatorParameters({
    request_retention: clampedRetention,
    maximum_interval: 365,
    enable_fuzz: false,
    enable_short_term: true,
    ...(customWeights && customWeights.length === default_w.length ? { w: customWeights } : {}),
  });
  return fsrs(params);
}

export function skillStateToFSRSCard(
  st: Pick<
    SkillMemoryState,
    | "due"
    | "stability"
    | "difficulty"
    | "elapsedDays"
    | "scheduledDays"
    | "learningSteps"
    | "reps"
    | "lapses"
    | "fsrsState"
    | "lastReview"
  >
): FSRSCard {
  if (st.reps === 0 && st.fsrsState === 0) {
    return createEmptyCard(new Date(st.due || Date.now()));
  }
  return {
    due: new Date(st.due),
    stability: st.stability,
    difficulty: st.difficulty,
    scheduled_days: st.scheduledDays,
    learning_steps: st.learningSteps,
    reps: st.reps,
    lapses: st.lapses,
    state: st.fsrsState as State,
    last_review: st.lastReview ? new Date(st.lastReview) : undefined,
  };
}

export function formatIntervalZh(due: Date, now: Date): string {
  const diffSec = Math.max(60, Math.round((due.getTime() - now.getTime()) / 1000));
  if (diffSec < 3600) {
    return `${Math.max(1, Math.round(diffSec / 60))}分钟`;
  }
  if (diffSec < 86400) {
    return `${Math.max(1, Math.round(diffSec / 3600))}小时`;
  }
  const days = diffSec / 86400;
  if (days < 1.4) return "1天";
  return `${Math.round(days)}天`;
}

export function previewSkillRatings(
  st: SkillMemoryState,
  examDateStr: string,
  desiredRetention: number = 0.9,
  customWeights?: number[],
  now: Date = new Date()
): ReviewPreviewIntervals {
  const scheduler = buildHonestFSRS(desiredRetention, customWeights);
  const fsrsCard = skillStateToFSRSCard(st);
  const record = scheduler.repeat(fsrsCard, now);
  const daysUntilExam = computeDaysUntilExam(examDateStr, now);

  return {
    again: formatIntervalZh(record[Rating.Again].card.due, now),
    hard: formatIntervalZh(record[Rating.Hard].card.due, now),
    good: formatIntervalZh(record[Rating.Good].card.due, now),
    easy: formatIntervalZh(record[Rating.Easy].card.due, now),
    sprintFactor: 1.0,
    daysUntilExam,
  };
}

export function scheduleSkillReview(params: {
  skillState: SkillMemoryState;
  rating: 1 | 2 | 3 | 4;
  hadSpellingError?: boolean;
  usedHint?: boolean;
  latencyMs?: number;
  isRefresherOnly?: boolean;
  desiredRetention?: number;
  customWeights?: number[];
  now?: Date;
}) {
  const {
    skillState,
    rating,
    hadSpellingError = false,
    usedHint = false,
    latencyMs = 2200,
    isRefresherOnly = false,
    desiredRetention = 0.9,
    customWeights,
    now = new Date(),
  } = params;

  // Cap rating if hint used or spelling error occurred
  let effectiveRatingNum: number = rating;
  if (hadSpellingError) effectiveRatingNum = Math.min(effectiveRatingNum, 2);
  if (usedHint && effectiveRatingNum > 2) effectiveRatingNum = 2;
  // Flag slow written recognition (> 4,000 ms) by capping Easy -> Good
  if (
    skillState.skillType === "written_recognize" &&
    latencyMs > 4000 &&
    effectiveRatingNum === 4
  ) {
    effectiveRatingNum = 3;
  }
  const effectiveRating = effectiveRatingNum as Grade;

  const isActuallyDue = new Date(skillState.due).getTime() <= now.getTime();

  // Compute updated rolling median latency (last 7 attempts)
  const prevLatencies = Array.isArray(skillState.recentLatencies)
    ? skillState.recentLatencies
    : [];
  const nextLatencies = [...prevLatencies.slice(-6), Math.max(150, Math.round(latencyMs))];
  const sortedLat = [...nextLatencies].sort((a, b) => a - b);
  const medianLatencyMs = sortedLat[Math.floor(sortedLat.length / 2)] || latencyMs;

  const nextReps = skillState.reps + 1;
  const nextHintUses = skillState.hintUses + (usedHint ? 1 : 0);
  const hintDependencyRate = Number((nextHintUses / Math.max(1, nextReps)).toFixed(3));

  // Pillar 2.2: Non-destructive Pre-Exam Refresher Isolation!
  // If reviewing in Exam Refresher Pool BEFORE item is due and learner passes (rating >= 2),
  // do NOT overwrite true FSRS long-term stability/due! Only trigger honest relearning if failed (rating === 1).
  if (isRefresherOnly && !isActuallyDue && effectiveRating >= Rating.Hard) {
    return {
      effectiveRating: Number(effectiveRating) as 1 | 2 | 3 | 4,
      fsrsState: skillState.fsrsState,
      due: skillState.due,
      stability: skillState.stability,
      difficulty: skillState.difficulty,
      elapsedDays: skillState.elapsedDays,
      scheduledDays: skillState.scheduledDays,
      learningSteps: skillState.learningSteps,
      reps: nextReps,
      lapses: skillState.lapses,
      lastReview: skillState.lastReview || now.toISOString(),
      medianLatencyMs,
      recentLatencies: nextLatencies,
      hintUses: nextHintUses,
      hintDependencyRate,
    };
  }

  const scheduler = buildHonestFSRS(desiredRetention, customWeights);
  const fsrsCard = skillStateToFSRSCard(skillState);
  const elapsedDays = skillState.lastReview
    ? Math.max(0, Math.round((now.getTime() - new Date(skillState.lastReview).getTime()) / 86400000))
    : 0;

  const scheduled = scheduler.repeat(fsrsCard, now)[effectiveRating].card;

  return {
    effectiveRating: Number(effectiveRating) as 1 | 2 | 3 | 4,
    fsrsState: Number(scheduled.state),
    due: scheduled.due.toISOString(),
    stability: Number(scheduled.stability.toFixed(4)),
    difficulty: Number(scheduled.difficulty.toFixed(4)),
    elapsedDays,
    scheduledDays: scheduled.scheduled_days,
    learningSteps: scheduled.learning_steps ?? 0,
    reps: scheduled.reps,
    lapses: scheduled.lapses,
    lastReview: now.toISOString(),
    medianLatencyMs,
    recentLatencies: nextLatencies,
    hintUses: nextHintUses,
    hintDependencyRate,
  };
}

/**
 * Pillar 3.2: Interpretable Expected-Utility Ranking
 * Utility = (0.35 * CoverageGain + 0.30 * IELTSQuestionRelevance + 0.20 * TransferBreadth + 0.15 * UrgencyBoost)
 *           * (1 - MasteryProb) / EstimatedLearningCost
 */
export function computeExpectedUtility(params: {
  frequencyBand: string;
  itemType: string;
  isPolysemyTrap: boolean;
  isLowPriorityJargon: boolean;
  track: string;
  wordLength: number;
  retrievability: number;
  verifiedTransferStage: number;
  daysUntilExam: number;
  lapses: number;
}) {
  if (params.isLowPriorityJargon) {
    return {
      utilityScore: 0.02,
      breakdown: {
        coverageGain: 0.05,
        ieltsRelevance: 0.05,
        transferBreadth: 0.05,
        urgencyBoost: 0.05,
        masteryProb: params.retrievability,
        learningCost: 2.2,
      },
    };
  }

  const coverageMap: Record<string, number> = {
    "Glue-Function": 0.98,
    "NGSL-1K": 0.95,
    "NGSL-2K": 0.86,
    "NAWL-Academic": 0.88,
    "IELTS-538": 0.92,
    "IELTS-179": 0.89,
  };
  const coverageGain = coverageMap[params.frequencyBand] ?? 0.74;

  const ieltsRelevance = params.isPolysemyTrap
    ? 0.97
    : params.frequencyBand === "IELTS-538" || params.frequencyBand === "IELTS-179"
    ? 0.95
    : params.frequencyBand === "Glue-Function"
    ? 0.93
    : 0.78;

  const transferBreadth =
    params.itemType === "function_word" || params.itemType === "phrasal_verb"
      ? 0.95
      : params.track === "ACTIVE_SPELL"
      ? 0.88
      : 0.76;

  const urgencyBoost = Math.min(
    1.0,
    (params.daysUntilExam <= 21 ? 0.85 : 0.55) + Math.min(0.15, params.lapses * 0.05)
  );

  // Mastery combines FSRS retrievability with verified transfer stage
  const stageFactor =
    params.verifiedTransferStage >= 3
      ? 1.0
      : params.verifiedTransferStage === 2
      ? 0.92
      : params.verifiedTransferStage === 1
      ? 0.75
      : 0.4;
  const masteryProb = Number(Math.min(0.98, params.retrievability * stageFactor).toFixed(3));

  const learningCost = Number(
    Math.max(
      0.8,
      (params.track === "ACTIVE_SPELL" ? 1.25 : 0.9) +
        (params.wordLength > 11 ? 0.2 : 0)
    ).toFixed(2)
  );

  const weightedBenefit =
    0.35 * coverageGain +
    0.3 * ieltsRelevance +
    0.2 * transferBreadth +
    0.15 * urgencyBoost;

  const utilityScore = Number(
    (((weightedBenefit * (1 - masteryProb)) / learningCost) * 100).toFixed(1)
  );

  return {
    utilityScore,
    breakdown: {
      coverageGain,
      ieltsRelevance,
      transferBreadth,
      urgencyBoost: Number(urgencyBoost.toFixed(2)),
      masteryProb,
      learningCost,
    },
  };
}

/**
 * Pillar 2.1: Time-ordered Split Log-Loss Calibration Evaluator (>= 400 non-undone events required)
 */
export function evaluateAndCalibrateFsrs(
  events: {
    elapsedDays: number;
    prevStability: number;
    recalled: boolean;
  }[]
): {
  unlocked: boolean;
  eventCount: number;
  defaultLogLoss: number | null;
  calibratedLogLoss: number | null;
  improved: boolean;
  calibratedWeights: number[];
  messageZh: string;
} {
  if (events.length < 400) {
    return {
      unlocked: false,
      eventCount: events.length,
      defaultLogLoss: null,
      calibratedLogLoss: null,
      improved: false,
      calibratedWeights: [...default_w],
      messageZh: `当前有效复习事件 ${events.length} / 400 条：为防止过拟合，需满 400 条真实非撤销复习记录后自动解锁时间序列交叉验证校准（当前安全使用官方 FSRS 默认权重）。`,
    };
  }

  const splitIdx = Math.floor(events.length * 0.8);
  const train = events.slice(0, splitIdx);
  const val = events.slice(splitIdx);

  const calcLogLoss = (
    subset: typeof events,
    scaleStability: number
  ): number => {
    let sum = 0;
    for (const ev of subset) {
      const s = Math.max(0.1, (ev.prevStability || 1.5) * scaleStability);
      const p = Math.min(
        0.999,
        Math.max(0.001, Math.pow(1 + ((19 / 81) * Math.max(0.05, ev.elapsedDays)) / s, -0.5))
      );
      const y = ev.recalled ? 1 : 0;
      sum += -(y * Math.log(p) + (1 - y) * Math.log(1 - p));
    }
    return Number((sum / Math.max(1, subset.length)).toFixed(5));
  };

  const defaultValLoss = calcLogLoss(val, 1.0);

  // Grid search stability scaling factor on train split, then strictly validate on future 20% split!
  let bestScale = 1.0;
  let bestTrainLoss = calcLogLoss(train, 1.0);
  for (let scale = 0.7; scale <= 1.35; scale += 0.05) {
    const loss = calcLogLoss(train, scale);
    if (loss < bestTrainLoss) {
      bestTrainLoss = loss;
      bestScale = Number(scale.toFixed(2));
    }
  }

  const calibratedValLoss = calcLogLoss(val, bestScale);
  const improved = calibratedValLoss < defaultValLoss - 0.0005;

  const tunedWeights = [...default_w];
  if (improved) {
    for (let i = 0; i < 4; i++) {
      tunedWeights[i] = Number((tunedWeights[i] * bestScale).toFixed(4));
    }
  }

  return {
    unlocked: true,
    eventCount: events.length,
    defaultLogLoss: defaultValLoss,
    calibratedLogLoss: calibratedValLoss,
    improved,
    calibratedWeights: improved ? tunedWeights : [...default_w],
    messageZh: improved
      ? `校准成功！验证集 Log-Loss 从 ${defaultValLoss} 降至 ${calibratedValLoss}，已生成新版个性化记忆权重（支持随时一键回滚默认权重）。`
      : `已完成 80/20 时序验证：官方默认权重 Log-Loss (${defaultValLoss}) 优于或持平候选参数 (${calibratedValLoss})，系统自动保持默认权重防止退化。`,
  };
}

// Legacy v1 compatibility exports
export function previewCardRatings(
  card: VocabCard,
  examDateStr: string,
  desiredRetention: number = 0.9
): ReviewPreviewIntervals {
  const mockSkill: SkillMemoryState = {
    id: card.id,
    senseId: card.id,
    skillType: card.track === "ACTIVE_SPELL" ? "active_spell_produce" : "written_recognize",
    enabled: true,
    fsrsState: card.state,
    stability: card.stability,
    difficulty: card.difficulty,
    elapsedDays: card.elapsedDays,
    scheduledDays: card.scheduledDays,
    learningSteps: 0,
    due: card.due,
    reps: card.reps,
    lapses: card.lapses,
    lastReview: card.lastReview,
    medianLatencyMs: 2000,
    recentLatencies: [],
    hintDependencyRate: 0,
    hintUses: 0,
    contextDiversityCount: 1,
    verifiedTransferStage: 0,
    stage2ReadyAt: null,
    retrievability: 0,
  };
  return previewSkillRatings(mockSkill, examDateStr, desiredRetention);
}
