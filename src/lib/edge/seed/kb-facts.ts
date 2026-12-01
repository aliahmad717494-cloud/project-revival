// @ts-nocheck — knowledge-base seed data index.
// The 909 facts from Main migration 0023, split into 3 chunk files so
// no single file is unwieldy. KB_FACTS is the full ordered array;
// KB_FACT_COUNT must stay 909 (see the seed handler's status check).
import { KB_FACTS_1 } from "./kb-facts-1.ts";
import { KB_FACTS_2 } from "./kb-facts-2.ts";
import { KB_FACTS_3 } from "./kb-facts-3.ts";

/** One knowledge_facts row (drizzle/migrations/0000 columns). */
export interface KbFact {
  id: string;
  category: string;
  language: string;
  question: string;
  patterns: string[];
  answer: string;
  sourceFile: string;
  sourceLine: number;
  createdBy: string;
}

export const KB_FACTS: KbFact[] = [...KB_FACTS_1, ...KB_FACTS_2, ...KB_FACTS_3];

export const KB_FACT_COUNT = KB_FACTS.length;

/** Target row count in knowledge_facts after seeding (12 starter + 909 − 9 overlap). */
export const KB_TARGET_TOTAL = 912;
