// Capture one page. Usage:
//   node scripts/capture.ts <url> <out.png> [--wait ms] [--eval "js"]
//
// Uses the isolated, PID-scoped browser in scripts/browser.ts.

import { Browser } from "./browser.ts";

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const url = args[0];
  const out = args[1];
  if (!url || !out) {
    process.stderr.write("usage: capture <url> <out.png> [--wait ms] [--eval js]\n");
    process.exit(2);
  }
  const wi = args.indexOf("--wait");
  const wait = wi >= 0 ? Number(args[wi + 1] ?? 1200) : 1400;
  const ei = args.indexOf("--eval");
  const script = ei >= 0 ? args[ei + 1] ?? "" : "";
  const b = await Browser.launch();
  try {
    await b.goto(url);
    if (script) await b.evalJs(script);
    await new Promise((r) => setTimeout(r, Math.max(0, wait)));
    await b.screenshot(out);
    process.stdout.write(`captured ${out}\n`);
  } finally {
    await b.close();
  }
}

main().catch((e) => {
  process.stderr.write("capture: " + (e as Error).message + "\n");
  process.exit(1);
});
