import { NextResponse } from "next/server";
import {
  getAllLexicalSenseCards,
  insertOrUpdateCard,
} from "@/lib/db";
import {
  detectSkipWarning,
  enrichWordOffline,
  getOfflineLexicon,
} from "@/lib/nlp-offline";
import { lemmatizeWithWink, parseSentenceWithWink } from "@/lib/syntax-bkt";
import { TrackType } from "@/types";

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as {
      action: "analyze_passage" | "preview_batch" | "commit_batch";
      rawText?: string;
      sourceTag?: string;
      items?: {
        surfaceForm: string;
        lemma: string;
        pos?: string;
        ipa?: string;
        contextSentence: string;
        sentenceTranslationZh?: string;
        contextualMeaningZh: string;
        ieltsSynonyms?: string[];
        track: TrackType;
      }[];
    };

    if (body.action === "analyze_passage") {
      const text = (body.rawText || "").trim();
      const rawSentences = text
        .replace(/\r\n/g, "\n")
        .split(/(?<=[.!?])\s+|\n+/)
        .map((s) => s.trim())
        .filter((s) => s.length >= 6);

      const senses = getAllLexicalSenseCards();
      const deckLemmas = new Set(senses.map((s) => s.lemma.toLowerCase()));
      const knownLemmas = new Set(
        senses
          .filter((s) => (s.skills.written_recognize?.reps ?? 0) > 0 || s.isMastered)
          .map((s) => s.lemma.toLowerCase())
      );

      const analyzed = rawSentences.map((sent, idx) => {
        const parsed = parseSentenceWithWink(sent, { knownLemmas });
        return {
          index: idx + 1,
          sentence: sent,
          knownTokenCoverage: parsed.scaffold.knownTokenCoverage,
          isGoldenIPlusOne:
            parsed.scaffold.knownTokenCoverage >= 0.85 &&
            parsed.scaffold.knownTokenCoverage <= 0.96,
          unknownHighUtilityWords: parsed.scaffold.unknownHighUtilityWords,
          mainVerbs: parsed.mainVerbs,
        };
      });

      return NextResponse.json({
        ok: true,
        sentences: analyzed,
        deckLemmas: Array.from(deckLemmas),
      });
    }

    if (body.action === "preview_batch") {
      const text = (body.rawText || "").trim();
      const sentences = text
        .replace(/\r\n/g, "\n")
        .split(/(?<=[.!?])\s+|\n+/)
        .map((s) => s.trim())
        .filter(Boolean);

      const lex = getOfflineLexicon();
      const seenLemma = new Set<string>();
      const candidates = [];

      for (const line of sentences) {
        const words = line.match(/[a-zA-Z]{4,}/g) || [];
        // If line is just a single word/note, synthesize academic context or enrich directly
        if (words.length === 1) {
          const w = words[0];
          const { lemma } = lemmatizeWithWink(w);
          if (seenLemma.has(lemma)) continue;
          seenLemma.add(lemma);
          const enr = enrichWordOffline(w, `Academic researchers closely examined ${w} across multiple field studies.`);
          candidates.push({
            ...enr,
            contextSentence: `Academic researchers closely examined ${w} across multiple field studies.`,
          });
          continue;
        }

        for (const w of words) {
          if (detectSkipWarning(w, line)) continue;
          const { lemma } = lemmatizeWithWink(w);
          if (seenLemma.has(lemma)) continue;
          const lexEntry = lex.words[lemma];
          const lv = lexEntry?.[2] ?? 3;
          // Pick high-value academic/IELTS words (not basic 3-letter words)
          if ((lv >= 2 && lv <= 4) || w.length >= 6) {
            seenLemma.add(lemma);
            const enr = enrichWordOffline(w, line);
            candidates.push({
              ...enr,
              contextSentence: line,
            });
          }
          if (candidates.length >= 35) break;
        }
        if (candidates.length >= 35) break;
      }

      return NextResponse.json({ ok: true, candidates });
    }

    if (body.action === "commit_batch" && Array.isArray(body.items)) {
      let savedCount = 0;
      for (const it of body.items) {
        const enr = enrichWordOffline(it.surfaceForm, it.contextSentence);
        insertOrUpdateCard({
          lemma: it.lemma || enr.lemma,
          surfaceForm: it.surfaceForm,
          pos: it.pos || enr.pos,
          ipa: it.ipa || enr.ipa,
          contextSentence: it.contextSentence,
          sentenceTranslationZh: it.sentenceTranslationZh || enr.sentenceTranslationZh,
          contextualMeaningZh: it.contextualMeaningZh || enr.contextualMeaningZh,
          ieltsSynonyms: it.ieltsSynonyms || enr.ieltsSynonyms,
          track: it.track || enr.recommendedTrack,
          sourceTag: body.sourceTag || "截图OCR与批量导入",
          wordRoot: enr.wordRoot,
          homophones: enr.homophones,
          confusables: enr.confusables,
          nuanceNote: enr.nuanceNote,
        });
        savedCount++;
      }
      return NextResponse.json({ ok: true, savedCount });
    }

    return NextResponse.json({ ok: false, error: "无效操作" }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: (err as Error).message },
      { status: 500 }
    );
  }
}
