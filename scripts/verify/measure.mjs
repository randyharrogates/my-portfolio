// What a visitor has to download, and how long the first page takes. Sizes come
// from the build and from what the local server sends; times from Chrome on a
// slowed connection, so that they follow the size of the site more than the
// speed of this machine. Fonts from Google are not counted.
import { readdir, readFile, stat } from "node:fs/promises";
import { availableParallelism, loadavg } from "node:os";
import { extname, join, relative } from "node:path";
import { gzipSync } from "node:zlib";
import { launch } from "./chrome.mjs";
import { openPage, sleep } from "./page.mjs";
import { BASE, serve } from "./server.mjs";

export const NETWORK = { mbitDown: 10, latencyMs: 40 };
const IMAGES = new Set([".png", ".jpg", ".jpeg", ".webp", ".gif", ".avif"]);

async function files(root) {
  const entries = await readdir(root, { recursive: true, withFileTypes: true });
  return Promise.all(
    entries
      .filter((e) => e.isFile() && !e.name.endsWith(".map"))
      .map(async (e) => {
        const path = join(e.parentPath, e.name);
        return { path: relative(root, path), ext: extname(e.name), bytes: (await stat(path)).size };
      }),
  );
}

export async function measure(root) {
  const all = await files(root);
  const sum = (list) => list.reduce((n, f) => n + f.bytes, 0);
  const largest = (list) => list.reduce((a, b) => (b.bytes > a.bytes ? b : a), { path: "", bytes: 0 });
  const gzipped = async (ext) =>
    Promise.all(all.filter((f) => f.ext === ext).map(async (f) => ({ path: f.path, bytes: gzipSync(await readFile(join(root, f.path))).length })));
  const js = await gzipped(".js");
  const ownJs = js.filter((f) => f.path.startsWith("static/"));

  const chrome = await launch(["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"]);
  const server = await serve(root);
  const loads = [];
  const paints = [];
  let firstPageBytes = 0;
  try {
    for (let run = 0; run < 3; run++) {
      const page = await openPage(chrome, { width: 1440, height: 890 }); // a new visitor, nothing cached
      await page.send("Network.setCacheDisabled", { cacheDisabled: true });
      await page.send("Network.emulateNetworkConditions", {
        offline: false,
        latency: NETWORK.latencyMs,
        downloadThroughput: (NETWORK.mbitDown * 1e6) / 8,
        uploadThroughput: (NETWORK.mbitDown * 1e6) / 8,
      });
      await page.send("Page.addScriptToEvaluateOnNewDocument", {
        source: "new PerformanceObserver((l) => (window.__lcp = l.getEntries().at(-1).startTime)).observe({ type: 'largest-contentful-paint', buffered: true });",
      });
      server.sent.length = 0;
      await page.goto(`${server.origin}${BASE}`);
      await page.idle(1000, 60000);
      await sleep(200);
      const t = await page.evaluate(() => ({ load: performance.getEntriesByType("navigation")[0].loadEventEnd, lcp: window.__lcp }));
      loads.push(t.load);
      paints.push(t.lcp);
      firstPageBytes = Math.max(firstPageBytes, server.sent.reduce((n, s) => n + s.bytes, 0));
      await page.close();
    }
  } finally {
    await server.close();
    await chrome.close();
  }
  // The best of the visits: other work on the machine only ever makes one slower.
  const best = (list) => Math.round(Math.min(...list));

  return {
    firstPageBytes,
    loadMs: best(loads),
    largestPaintMs: best(paints),
    allJsGzipBytes: sum(ownJs),
    largestJsGzipBytes: largest(ownJs).bytes,
    largestImageBytes: largest(all.filter((f) => IMAGES.has(f.ext))).bytes,
    largestFileBytes: largest(all).bytes,
    buildBytes: sum(all),
    largest: {
      js: largest(ownJs).path,
      image: largest(all.filter((f) => IMAGES.has(f.ext))).path,
      file: largest(all).path,
    },
  };
}

// Size limits always apply. A time over its limit fails only where times can be
// compared: not on a CI runner, and not on a machine with more work than cores.
// Then it is reported as not applied, never passed.
export function checkBudgets(values, budgets, check, skip) {
  const busy = loadavg()[0] / availableParallelism();
  const unfair = process.env.GITHUB_ACTIONS
    ? "GitHub's runners are not the machine the limits were measured on"
    : busy > 1
      ? `this machine is busy (load ${loadavg()[0].toFixed(1)} on ${availableParallelism()} cores)`
      : "";
  const show = (key, v) => (key.endsWith("Ms") ? `${v} ms` : `${(v / 1000).toFixed(1)} kB`);
  for (const [key, limit] of Object.entries(budgets)) {
    const value = values[key];
    const what = key.replace(/(Gzip)?(Bytes|Ms)$/, "").replace(/[A-Z]/g, (c) => " " + c.toLowerCase());
    const name = `${what}: ${show(key, value ?? 0)} (limit ${show(key, limit)})`;
    if (key.endsWith("Ms") && value > limit && unfair) skip(name, unfair);
    else check(name, value > 0 && value <= limit, "over the limit in scripts/verify/budgets.json");
  }
}
