import { askRag } from "./rag.js";

const DEFAULT_QUESTION =
  "How many unused leaves can a nova byte employee carry forward?";
const question = process.argv.slice(2).join(" ").trim() || DEFAULT_QUESTION;

try {
  console.log(`Question: ${question}\n`);
  const result = await askRag({ question });
  console.log("Answer:\n" + result.answer);

  if (result.sources.length) {
    console.log("\nSources:");
    for (const s of result.sources) {
      const page = s.page ? `p.${s.page}` : "p.?";
      console.log(`  [${s.ref}] ${s.source} (${page}) — score: ${s.score}`);
    }
  }

  console.log(
    `\nMetrics: total=${result.metrics.totalMs}ms | retrieval=${result.metrics.retrievalMs}ms | generation=${result.metrics.generationMs}ms | reranked=${result.metrics.reranked}`
  );
} catch (err) {
  console.error("Query failed:", err.message);
  process.exit(1);
}
