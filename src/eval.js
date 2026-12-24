import { askRag } from "./rag.js";

/**
 * Sample evaluation set for `data/nova byte technology.pdf`.
 * Customize these questions and expected keywords for your own PDFs.
 */
const EVAL_CASES = [
  {
    id: "leave-carry-forward",
    question: "How many unused leaves can a Nova Byte employee carry forward?",
    expectedKeywords: ["leave", "carry"],
    outOfScope: false,
  },
  {
    id: "working-hours",
    question: "What are the working hours or work policy at Nova Byte Technology?",
    expectedKeywords: ["hour", "work"],
    outOfScope: false,
  },
  {
    id: "out-of-scope-crypto",
    question: "What is the current stock price of Apple on NASDAQ?",
    expectedKeywords: ["don't know"],
    outOfScope: true,
  },
];

const CONFIGS = [
  { label: "topK=3, rerank=off", topK: 3, useRerank: false, minScore: 0.05 },
  { label: "topK=5, rerank=on", topK: 5, useRerank: true, minScore: 0.05 },
];

function scoreAnswer(answer, expectedKeywords) {
  const lower = answer.toLowerCase();
  const hits = expectedKeywords.filter((kw) => lower.includes(kw.toLowerCase()));
  return {
    matched: hits.length,
    total: expectedKeywords.length,
    pass: hits.length === expectedKeywords.length,
  };
}

async function runEval() {
  console.log("Running RAG evaluation...\n");
  const summary = [];

  for (const cfg of CONFIGS) {
    console.log(`=== Config: ${cfg.label} ===`);
    let passed = 0;
    let totalMs = 0;
    let totalSources = 0;

    for (const tc of EVAL_CASES) {
      try {
        const res = await askRag({
          question: tc.question,
          topK: cfg.topK,
          useRerank: cfg.useRerank,
          minScore: cfg.minScore,
          useMemory: false,
        });
        const check = scoreAnswer(res.answer, tc.expectedKeywords);
        if (check.pass) passed += 1;
        totalMs += res.metrics.totalMs;
        totalSources += res.metrics.sourceCount;

        console.log(
          `  [${check.pass ? "PASS" : "FAIL"}] ${tc.id} | keywords ${check.matched}/${check.total} | sources=${res.metrics.sourceCount} | ${res.metrics.totalMs}ms`
        );
      } catch (err) {
        console.log(`  [ERR ] ${tc.id} | ${err.message}`);
      }
    }

    summary.push({
      config: cfg.label,
      passRate: `${passed}/${EVAL_CASES.length}`,
      avgLatencyMs: Math.round(totalMs / EVAL_CASES.length),
      avgSources: (totalSources / EVAL_CASES.length).toFixed(1),
    });
    console.log("");
  }

  console.log("=== Summary ===");
  console.table(summary);
}

runEval().catch((err) => {
  console.error("Evaluation failed:", err.message);
  process.exit(1);
});
