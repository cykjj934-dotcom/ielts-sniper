import { NextResponse } from "next/server";
import {
  getAllLexicalSenseCards,
  getDb,
  insertOrUpdateCard,
} from "@/lib/db";
import { EXTENDED_BULK_PACK } from "@/lib/seed-data";
import { enrichWordOffline } from "@/lib/nlp-offline";

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const queue = searchParams.get("queue") || "all";
    const q = (searchParams.get("q") || "").trim().toLowerCase();

    let cards = getAllLexicalSenseCards();

    if (queue === "high_utility") {
      cards = cards
        .filter((c) => !c.isLowPriorityJargon && !c.isMastered)
        .sort((a, b) => b.utilityScore - a.utilityScore);
    } else if (queue === "glue_words") {
      cards = cards
        .filter(
          (c) =>
            c.frequencyBand === "Glue-Function" ||
            c.itemType === "function_word" ||
            c.itemType === "phrasal_verb"
        )
        .sort((a, b) => b.utilityScore - a.utilityScore);
    } else if (queue === "polysemy_traps") {
      cards = cards
        .filter((c) => c.isPolysemyTrap)
        .sort((a, b) => b.utilityScore - a.utilityScore);
    } else if (queue === "listening_spell") {
      cards = cards
        .filter(
          (c) =>
            c.track === "ACTIVE_SPELL" ||
            c.homophones.length > 0 ||
            c.confusables.length > 0
        )
        .sort((a, b) => b.utilityScore - a.utilityScore);
    } else if (queue === "jargon_blocked") {
      cards = cards.filter((c) => c.isLowPriorityJargon);
    } else {
      cards = cards.filter((c) => !c.isLowPriorityJargon);
    }

    if (q) {
      cards = cards.filter(
        (c) =>
          c.lemma.toLowerCase().includes(q) ||
          c.surfaceForm.toLowerCase().includes(q) ||
          c.conciseMeaningZh.includes(q) ||
          c.sourceTag.toLowerCase().includes(q)
      );
    }

    return NextResponse.json({
      ok: true,
      total: cards.length,
      cards,
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: (err as Error).message },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as {
      action?: string;
      card?: {
        lemma: string;
        surfaceForm: string;
        pos?: string;
        ipa?: string;
        contextSentence: string;
        sentenceTranslationZh?: string;
        contextualMeaningZh: string;
        ieltsSynonyms?: string[];
        track: "RECOGNIZE_ONLY" | "ACTIVE_SPELL";
        sourceTag?: string;
      };
    };

    if (body.action === "import_extended_pack") {
      let added = 0;
      for (const item of EXTENDED_BULK_PACK) {
        const enriched = enrichWordOffline(item.surfaceForm, item.contextSentence);
        const res = insertOrUpdateCard({
          lemma: item.lemma,
          surfaceForm: item.surfaceForm,
          ipa: item.ipa,
          contextSentence: item.contextSentence,
          sentenceTranslationZh: item.sentenceTranslationZh,
          contextualMeaningZh: item.contextualMeaningZh,
          ieltsSynonyms: item.ieltsSynonyms,
          track: item.track,
          sourceTag: item.sourceTag,
          wordRoot: enriched.wordRoot,
          homophones: enriched.homophones,
          confusables: enriched.confusables,
          nuanceNote: enriched.nuanceNote,
        });
        if (res.created) added++;
      }
      return NextResponse.json({ ok: true, added, totalPack: EXTENDED_BULK_PACK.length });
    }

    if (body.card) {
      const res = insertOrUpdateCard(body.card);
      return NextResponse.json({ ok: true, ...res });
    }

    return NextResponse.json({ ok: false, error: "参数缺失" }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: (err as Error).message },
      { status: 500 }
    );
  }
}

export async function PUT(req: Request) {
  try {
    const body = (await req.json()) as {
      id: number;
      track?: "RECOGNIZE_ONLY" | "ACTIVE_SPELL";
      mnemonicNote?: string;
      isMastered?: boolean;
    };
    const db = getDb();

    if (body.track) {
      db.prepare("UPDATE lexical_senses SET primary_track = ? WHERE id = ?").run(
        body.track,
        body.id
      );
      db.prepare(
        "UPDATE skill_memory_states SET enabled = ? WHERE sense_id = ? AND skill_type = 'active_spell_produce'"
      ).run(body.track === "ACTIVE_SPELL" ? 1 : 0, body.id);
    }
    if (body.mnemonicNote !== undefined) {
      db.prepare("UPDATE lexical_senses SET mnemonic_note = ? WHERE id = ?").run(
        body.mnemonicNote,
        body.id
      );
    }
    if (body.isMastered !== undefined) {
      db.prepare("UPDATE lexical_senses SET is_mastered = ? WHERE id = ?").run(
        body.isMastered ? 1 : 0,
        body.id
      );
    }

    const updated = getAllLexicalSenseCards().find((c) => c.id === body.id);
    return NextResponse.json({ ok: true, card: updated });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: (err as Error).message },
      { status: 500 }
    );
  }
}

export async function DELETE(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const id = Number(searchParams.get("id"));
    if (!id) {
      return NextResponse.json({ ok: false, error: "缺少卡片ID" }, { status: 400 });
    }
    const db = getDb();
    db.prepare("DELETE FROM lexical_senses WHERE id = ?").run(id);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: (err as Error).message },
      { status: 500 }
    );
  }
}
