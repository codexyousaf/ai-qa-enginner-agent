import "dotenv/config";
import { runEvalBenchmark } from "./evalRunner.ts";

// CLI entry point for Block 7: npx tsx src/agent/evalCli.ts [url] [runs]
const targetUrl = process.argv[2] || "http://127.0.0.1:3000/target-app/index.html";
const runsCount = Math.min(5, Math.max(1, Number(process.argv[3]) || 3));

async function main() {
  console.log(`Running ${runsCount}x evaluation against ${targetUrl}...`);
  const results = await runEvalBenchmark(targetUrl, runsCount, (ev) => {
    if (ev.type === "status" || ev.type === "complete") {
      console.log(ev.message);
    }
  });

  for (const r of results.runs) {
    console.log(
      `Run ${r.run_index}: caught ${r.caught_count}/${r.total_planted} (IDs: ${r.caught_ids.join(", ") || "none"}), false positives: ${r.false_positives}`
    );
  }
  console.log(
    `Average: ${results.average_caught}/${results.total_planted} planted bugs, ${results.average_false_positives} false positives -> saved eval/results.json`
  );
}

main().catch((err) => {
  console.error("Evaluation failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});
