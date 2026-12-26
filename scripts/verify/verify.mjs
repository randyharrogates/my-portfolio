// `npm run verify`: does the real site still work, and has it got slower or larger?
// Unit tests, the Worker's checks, a production build, then that build in a real
// browser. Ends in PASSED or FAILED; pictures and numbers are left in .verify/.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { loadavg } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { checkBudgets, measure } from "./measure.mjs";
import { serve } from "./server.mjs";
import { checkSite, FAKE_SITE_KEY, FAKE_WORKER } from "./site-checks.mjs";

const repo = join(dirname(fileURLToPath(import.meta.url)), "../..");
const out = join(repo, ".verify");
const root = join(out, "build"); // its own folder: a build made for testing is never the one deployed
const shots = join(out, "shots");
const started = Date.now();
const failures = [];
const skipped = [];
const elapsed = () => `${Math.round((Date.now() - started) / 1000)}s`;

const check = (name, ok, detail = "") => {
  if (!ok) failures.push(name);
  console.log(`${ok ? "  ok  " : "  FAIL"} ${name}${ok || !detail ? "" : ": " + detail}`);
};
const skip = (name, why) => {
  skipped.push(name);
  console.log(`  NOT APPLIED ${name}: ${why}`);
};
const note = (text) => console.log(`  note ${text}`);
const section = (name) => console.log(`\n== ${name} (${elapsed()})`);

let child = null;
const killChild = () => {
  if (child) try { process.kill(-child.pid, "SIGKILL"); } catch { /* gone */ }
};
process.on("exit", killChild);
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(signal, () => process.exit(130)); // chrome exits with its pipe
// A hang is a failure, not a wait. (A GitHub runner draws the Hall much more slowly.)
const minutes = process.env.GITHUB_ACTIONS ? 15 : 8;
setTimeout(() => {
  console.log(`\nFAILED: not finished after ${minutes} minutes`);
  process.exit(1);
}, minutes * 60 * 1000).unref();

function run(name, command, args, { cwd = repo, env = {} } = {}) {
  return new Promise((resolve) => {
    const childEnv = { ...process.env, CI: "true", FORCE_COLOR: "0", ...env };
    delete childEnv.OPENAI_API_KEY; // nothing here may reach a paid model
    let output = "";
    child = spawn(command, args, { cwd, env: childEnv, detached: true, stdio: ["ignore", "pipe", "pipe"] });
    child.stdout.on("data", (d) => (output += d));
    child.stderr.on("data", (d) => (output += d));
    child.on("close", (code) => {
      killChild(); // anything it left running
      child = null;
      check(name, code === 0);
      if (code !== 0) console.log(output.trim().split("\n").slice(-30).join("\n"));
      resolve(code === 0);
    });
  });
}

if (!existsSync(join(repo, "node_modules")) || !existsSync(join(repo, "worker/node_modules"))) {
  console.log("FAILED: install first: npm ci && (cd worker && npm ci)");
  process.exit(1);
}
const node = process.versions.node.split(".").map(Number);
if (node[0] < 24) {
  console.log("FAILED: verify needs Node 24 or newer");
  process.exit(1);
}
await rm(out, { recursive: true, force: true });
await mkdir(shots, { recursive: true });
console.log(`load average at start: ${loadavg().map((n) => n.toFixed(1)).join(" ")}`);

section("unit tests");
// The fake address and key take the place of any real ones in .env files or in the shell.
const fake = { REACT_APP_FIT_API: FAKE_WORKER, REACT_APP_TURNSTILE_SITE_KEY: FAKE_SITE_KEY };
await run("site tests", "npm", ["test", "--", "--watchAll=false"], { env: fake });
await run("worker typecheck and tests", "npm", ["run", "check"], { cwd: join(repo, "worker") });

section("production build");
// Built with the fake address, so what gets tested has no way to name the live Worker.
const built = await run("build (warnings are errors, as in the deploy)", "npm", ["run", "build"], {
  env: { BUILD_PATH: root, ...fake },
});

if (built) {
  try {
    section("speed and size");
    const values = await measure(root);
    const budgets = JSON.parse(await readFile(join(dirname(fileURLToPath(import.meta.url)), "budgets.json"), "utf8"));
    checkBudgets(values, budgets, check, skip);
    await writeFile(join(out, "measurements.json"), JSON.stringify(values, null, 2) + "\n");

    section("the built site in Chrome, desktop and phone");
    const server = await serve(root);
    try {
      await checkSite({ server, root, shots, check, note });
    } finally {
      await server.close();
    }
  } catch (error) {
    check("the browser checks ran to the end", false, error.stack);
  }
}

console.log(`\npictures: ${shots}`);
console.log(`load average at end: ${loadavg().map((n) => n.toFixed(1)).join(" ")}, took ${elapsed()}`);
if (skipped.length) console.log(`time limits NOT APPLIED to: ${skipped.join("; ")}`);
const partly = skipped.length ? ` (${skipped.length} time limits not applied, see above)` : "";
console.log(failures.length ? `FAILED (${failures.length}): ${failures.join("; ")}` : "PASSED" + partly);
process.exit(failures.length ? 1 : 0);
