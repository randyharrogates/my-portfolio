// The built site in a real browser. Nothing leaves this machine except the
// Google Fonts stylesheet: the chat's Worker and Turnstile are faked or cut
// off here, so no live service and no paid model can be reached.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ORDER } from "../../src/site/data.ts";
import { launch } from "./chrome.mjs";
import { openPage, sleep } from "./page.mjs";
import { BASE } from "./server.mjs";

export const FAKE_WORKER = "https://fit-worker.verify.invalid";
export const FAKE_SITE_KEY = "verify-fake-key";
const FONTS = ["fonts.googleapis.com", "fonts.gstatic.com"];

const FLAGS = [
  // Software WebGPU and WebGL: the same picture on any machine, and no load on the
  // GPU. The Vulkan pair is what makes a WebGPU canvas show up in a screenshot.
  "--enable-unsafe-webgpu",
  "--enable-unsafe-swiftshader",
  "--enable-features=Vulkan",
  "--use-vulkan=swiftshader",
  "--use-webgpu-adapter=swiftshader",
  "--use-angle=swiftshader",
  // The second lock behind request interception: no other host resolves at all.
  `--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, ${FONTS.map((h) => "EXCLUDE " + h).join(", ")}`,
];

// KNOWN: faults that were on the live site when this script was written
// (December 2026). They are printed on every run and do not fail it. Fix them and
// remove them from here; never add to the list to get a pass.
//  1. /blog's status dot keeps pulsing under "reduce motion".
//  2. /hall now and then opens blank: the canvas is resized after the WebGPU
//     renderer started, and every frame is then rejected.
const KNOWN_MOTION = { "#/blog": "statusPulse" };

const RECORD_GPU_ERRORS = `
  window.__gpuErrors = [];
  const request = window.GPUAdapter?.prototype.requestDevice;
  if (request) GPUAdapter.prototype.requestDevice = function (...args) {
    return request.apply(this, args).then((device) => {
      device.addEventListener("uncapturederror", (e) => window.__gpuErrors.push(e.error.message));
      return device;
    });
  };`;

const b64 = (text) => Buffer.from(text).toString("base64");
const sse = (frames) => frames.map((f) => `data: ${JSON.stringify(f)}\n\n`).join("");

// `state.worker` is "down" (unreachable) or "fake" (answers from a recorded run).
function interceptor(origin, state) {
  return async ({ requestId, request }, send) => {
    const url = new URL(request.url);
    const reply = (status, type, body, extra = {}) =>
      send("Fetch.fulfillRequest", {
        requestId,
        responseCode: status,
        responseHeaders: Object.entries({ "Content-Type": type, "Access-Control-Allow-Origin": "*", ...extra }).map(([name, value]) => ({ name, value })),
        body: b64(body),
      });
    if (url.origin === origin || url.protocol === "data:" || url.protocol === "blob:" || FONTS.includes(url.host)) return send("Fetch.continueRequest", { requestId });
    if (url.origin === FAKE_WORKER) {
      state.calls.push({ method: request.method, path: url.pathname, body: request.postData ?? "" });
      if (state.worker === "down" || (state.worker === "dies" && url.pathname !== "/status")) return send("Fetch.failRequest", { requestId, errorReason: "ConnectionRefused" });
      if (request.method === "OPTIONS") return reply(204, "text/plain", "", { "Access-Control-Allow-Headers": "Content-Type, X-Visitor", "Access-Control-Allow-Methods": "GET, POST" });
      if (url.pathname === "/status") return reply(200, "application/json", JSON.stringify({ live: true }));
      if (url.pathname === "/run") return reply(200, "text/event-stream", state.run);
      if (url.pathname === "/ask") return reply(200, "text/event-stream", state.ask);
    }
    if (url.host === "challenges.cloudflare.com") {
      return reply(200, "text/javascript", 'window.turnstile={render:(el,o)=>{window.__verify=o;return "w"},execute:()=>setTimeout(()=>window.__verify.callback("verify-token"),10),reset(){}};');
    }
    state.strays.push(request.url);
    return send("Fetch.failRequest", { requestId, errorReason: "BlockedByClient" });
  };
}

export async function checkSite({ server, root, shots, check, known, note }) {
  const replays = JSON.parse(await readFile(join(root, "site/fit/replays.json"), "utf8"));
  const askText = "A made-up answer from the verify script.";
  const state = {
    worker: "down",
    calls: [],
    strays: [],
    run: sse(replays[0].frames.map(({ t, ...f }) => (f.type === "outcome" ? { ...f, reportId: "a".repeat(64), runsLeft: 4 } : f))),
    ask: sse([
      { type: "answer", answer: { kind: "grounded", text: askText, evidence: [], actions: ["email"] } },
      { type: "outcome", outcome: { status: "answered" }, questionsLeft: 9, suggestions: [] },
    ]),
  };
  const chrome = await launch(FLAGS);
  const home = `${server.origin}${BASE}`;
  try {
    for (const device of [
      { name: "desktop", width: 1440, height: 890 },
      { name: "phone", width: 390, height: 844, mobile: true },
    ]) {
      await visitSite(device);
      await reducedMotion(device);
      await chat(device);
    }
    check("no request to any other host", state.strays.length === 0, [...new Set(state.strays)].join(", "));
    const missing = [...new Set(server.sent.filter((s) => s.status === 404).map((s) => s.path))];
    check("every file the site asked for exists", missing.length === 0, "404: " + missing.join(", "));
  } finally {
    await chrome.close();
  }

  // Errors a visitor's console would show. The cut-off Worker is expected to
  // fail; a font that cannot be fetched is the network's fault, not the site's.
  function report(page, label) {
    const real = [];
    for (const p of page.problems) {
      if (p.url.startsWith(FAKE_WORKER) && state.worker !== "fake") continue;
      if (FONTS.some((host) => p.url.includes(host))) note(`font not fetched (${label}): ${p.text}`);
      else real.push(`${p.kind}: ${p.text.split("\n")[0]}${p.url ? ` (${p.url})` : ""}`);
    }
    page.problems.length = 0;
    check(`${label}: no console errors`, real.length === 0, [...new Set(real)].slice(0, 6).join(" | "));
  }

  async function open(device) {
    return openPage(chrome, { ...device, intercept: interceptor(server.origin, state) });
  }

  // Asks for the lazy pictures too, then lists any that did not load.
  async function brokenImages(page) {
    await page.evaluate(() => [...document.images].forEach((i) => (i.loading = "eager")));
    await page.until(() => [...document.images].every((i) => i.complete));
    return page.evaluate(() =>
      [...document.images].filter((i) => !(i.complete && i.naturalWidth > 0)).map((i) => i.getAttribute("src") || "(no src)"),
    );
  }

  async function overflow(page) {
    return page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  }

  async function visitSite(device) {
    const where = device.name;
    state.worker = "down";
    const page = await open(device);
    const links = new Set();
    const collect = async () => (await page.evaluate(() => [...document.querySelectorAll("a")].map((a) => a.getAttribute("href") ?? ""))).forEach((h) => links.add(h));
    const has = (selector, text) =>
      page.until((s, t) => [...document.querySelectorAll(s)].some((e) => e.textContent.includes(t)), [selector, text]);

    async function look(name, label) {
      await page.idle();
      const broken = await brokenImages(page);
      check(`${label}: images load`, broken.length === 0, broken.join(", "));
      if (device.mobile) {
        const wide = await overflow(page);
        check(`${label}: fits the screen width`, wide <= 1, `${wide}px wider than the screen`);
      }
      await collect();
      await page.shot(join(shots, `${where}-${name}.png`));
      report(page, label);
    }

    for (const [name, path, selector, text] of [
      ["home", "", "h1", "AI software engineer"],
      ["work", "#/work", "h1", "Projects"],
      ["about", "#/about", "h1", "About"],
      ["resume", "#/resume", "h1", "Résumé"],
      ["blog", "#/blog", ".terminal-content", "judge"],
      ["fit", "#/fit", "h1", "Paste a job description"],
    ]) {
      await page.goto(home + path);
      check(`${where} /${name}: page shows`, await has(selector, text), `no "${text}" in ${selector}`);
      if (name === "blog") {
        await sleep(1500);
        const scene = await page.canvasPixels(join(shots, `${where}-blog-3d.png`));
        check(`${where} /blog: the 3D background draws`, scene.colours >= 4 && scene.painted > 0.001, JSON.stringify({ colours: scene.colours, painted: scene.painted }));
      }
      await look(name, `${where} /${name}`);
    }

    // Open a project the way a visitor does: a click on its row.
    await page.goto(home + "#/work");
    const listed = await page.until(() => document.querySelectorAll("a.prow").length);
    check(`${where} /work: lists all ${ORDER.length} projects`, listed === ORDER.length, `${listed} rows`);
    await page.evaluate(() => document.querySelector("a.prow")?.click());
    check(`${where}: a click opens a project`, await has("h1", ORDER[0].title), "its title did not appear");
    await look("project", `${where} project ${ORDER[0].id}`);

    // Every other case study, for missing pictures and errors.
    const bad = [];
    for (const project of ORDER) {
      await page.goto(home + "#/work/" + project.id, 100);
      if (!(await has("h1", project.title))) bad.push(`${project.id}: no title`);
      const broken = await brokenImages(page);
      if (broken.length) bad.push(`${project.id}: ${broken.join(", ")}`);
      if (device.mobile && (await overflow(page)) > 1) bad.push(`${project.id}: wider than the screen`);
      await collect();
    }
    check(`${where}: all ${ORDER.length} case studies show with their pictures`, bad.length === 0, bad.join("; "));
    report(page, `${where} case studies`);

    await page.goto(home + "#/");
    await page.evaluate(() => document.querySelector("#askBtn")?.click());
    await page.evaluate(() => document.querySelector(".qa")?.click());
    check(`${where}: Ask answers a question`, await page.until(() => document.querySelector("#palAnswer p")?.textContent), "no answer");

    for (const [from, to] of [["#/projects", "#/work"], ["#/projects/kyb-pipeline", "#/work/credit-memo"], ["#/skills", "#/about"], ["#/contact", "#/about"]]) {
      await page.goto(home + from);
      check(`${where}: old address ${from} leads to ${to}`, await page.until((h) => location.hash === h, [to], 4000), await page.evaluate(() => location.hash));
    }

    for (const link of await hall(device)) links.add(link);
    await checkLinks(page, where, links);
    await page.close();
  }

  // The Hall gets a browser of its own: in one that has drawn several pages,
  // software WebGPU can leave the canvas blank. A blank Hall fails, except for
  // known fault 3, recognised by its own GPU error and then tried again.
  async function hall(device) {
    const where = device.name;
    for (let attempt = 1; ; attempt++) {
      const browser = await launch(FLAGS);
      try {
        const page = await openPage(browser, { ...device, intercept: interceptor(server.origin, state) });
        await page.send("Page.addScriptToEvaluateOnNewDocument", { source: RECORD_GPU_ERRORS });
        await page.goto(home + "#/hall");
        const there = await page.until(() => location.hash.startsWith("#/hall") && !!document.querySelector(".hall-scene canvas"), [], 30000);
        let scene = { colours: 0, painted: 0 };
        const drawn = () => scene.colours >= 64 && scene.painted > 0.2;
        if (there) {
          await page.idle(1500, 90000);
          for (let tries = 0; tries < 12 && !drawn(); tries++) {
            await sleep(1000);
            scene = await page.canvasPixels(join(shots, `${where}-hall-3d.png`));
          }
        }
        const lostRace = there && !drawn() && (await page.evaluate(() => (window.__gpuErrors ?? []).some((m) => m.includes("resolve target"))));
        if (lostRace) {
          known(`${where} /hall: now and then opens blank (renderer sized after it started)`, false);
          if (attempt < 3) continue;
        }
        check(`${where} /hall: the 3D Hall opens`, there, "no canvas (without WebGPU the Hall sends the visitor home)");
        if (there) {
          check(`${where} /hall: the 3D scene draws`, drawn(), JSON.stringify({ colours: scene.colours, painted: scene.painted, attempt }));
          await page.shot(join(shots, `${where}-hall.png`));
        }
        report(page, `${where} /hall`);
        return await page.evaluate(() => [...document.querySelectorAll("a")].map((a) => a.getAttribute("href") ?? ""));
      } finally {
        await browser.close();
      }
    }
  }

  // Links inside the site must lead where they say; files must exist. Links to
  // other sites are not followed.
  async function checkLinks(page, where, links) {
    const broken = [];
    let checked = 0;
    for (const href of links) {
      if (/^(https:\/\/|mailto:|tel:)/.test(href)) continue;
      checked++;
      if (!href || href === "#") broken.push(`empty link "${href}"`);
      else if (href === "#/hall") continue; // already opened and looked at
      else if (href.startsWith("#/")) {
        await page.goto(home + href);
        const same = await page.until((h) => location.hash === h, [href], 4000);
        if (!same) broken.push(`${href} lands on ${await page.evaluate(() => location.hash)}`);
      } else {
        const res = await fetch(new URL(href, home), { method: "HEAD" });
        if (!res.ok) broken.push(`${href} (${res.status})`);
      }
    }
    check(`${where}: ${checked} links inside the site work`, checked > 0 && broken.length === 0, broken.join(", "));
    report(page, `${where} link check`);
  }

  async function reducedMotion(device) {
    const where = device.name;
    state.worker = "down";
    const running = () => document.getAnimations().filter((a) => a.playState === "running").map((a) => a.animationName || "transition");
    const page = await open(device);
    // First without the setting, so a page that never animates cannot pass the check by default.
    await page.goto(home);
    check(`${where}: the home page animates by default (control)`, await page.until(() => document.getAnimations().some((a) => a.playState === "running"), [], 4000), "no running animation, so the reduced-motion check proves nothing");
    await page.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
    const moving = [];
    for (const path of ["", "#/work", "#/work/" + ORDER[0].id, "#/about", "#/resume", "#/fit", "#/blog"]) {
      await page.goto(home + path);
      await sleep(600);
      const names = await page.evaluate(running);
      if (path in KNOWN_MOTION) known(`${where}: reduced motion stills /blog's status dot`, !names.includes(KNOWN_MOTION[path]));
      const other = names.filter((n) => n !== KNOWN_MOTION[path]);
      if (other.length) moving.push(`/${path.slice(2)}: ${other.join(" ")}`);
    }
    check(`${where}: reduced motion stops the animations`, moving.length === 0, "still animating: " + moving.join(", "));
    // Still on /blog: its 3D background must hold still too.
    await sleep(1000);
    const first = await page.canvasPixels();
    await sleep(1500);
    const second = await page.canvasPixels();
    check(`${where}: reduced motion stills the 3D background`, first.data === second.data, "the picture changed");
    report(page, `${where} reduced motion`);
    await page.close();
  }

  // The role-fit chat: with its Worker unreachable, dying mid-way, and answering.
  async function chat(device) {
    const where = device.name;
    const page = await open(device);
    await page.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] }); // recorded runs play at once
    const button = async (label) => page.until((l) => document.querySelector("form button[type=submit]")?.textContent.includes(l), [label]);
    const paste = async () => {
      await page.until(() => document.querySelector("textarea"));
      await page.evaluate(() => document.querySelector("textarea").focus());
      await page.send("Input.insertText", { text: "We need an AI engineer to build multi-agent systems, retrieval pipelines and evaluation in production." });
      await page.evaluate(() => document.querySelector("form button[type=submit]").click());
    };
    const reload = async () => {
      await page.evaluate(() => localStorage.clear());
      await page.goto("about:blank");
      await page.goto(home + "#/fit");
    };

    state.worker = "down";
    state.calls.length = 0;
    await page.goto(home + "#/fit");
    check(`${where} worker unreachable: /fit says live runs are off`, await button("Live runs are off"), "button text");
    check(`${where} worker unreachable: the site asked it for status`, state.calls.some((c) => c.path === "/status"), "no /status call: was the build given the fake address?");
    await page.evaluate(() => document.querySelector(".fit-replays button")?.click());
    check(`${where} worker unreachable: a recorded run replays`, await page.until(() => document.querySelector(".fit-tally")), "no finished report");
    await page.shot(join(shots, `${where}-fit-offline-replay.png`));
    report(page, `${where} worker unreachable`);

    state.worker = "dies";
    await reload();
    await button("Check the fit");
    await paste();
    check(`${where} worker dies mid-way: the page says so`, await page.until(() => document.body.textContent.includes("couldn’t reach the server")), "no message");
    report(page, `${where} worker dies`);

    state.worker = "fake";
    state.calls.length = 0;
    await reload();
    check(`${where} fake worker: live runs are offered`, await button("Check the fit"), "button text");
    await paste();
    check(`${where} fake worker: a run finishes`, await page.until(() => document.querySelector(".fit-tally")), "no finished report");
    check(`${where} fake worker: the run sent the human check`, state.calls.some((c) => c.path === "/run" && c.body.includes("verify-token")), "no token in /run");
    // A phone shows one pane at a time: open the conversation first.
    const tab = (name) => page.evaluate((n) => [...document.querySelectorAll(".fit-tabs button")].find((b) => b.textContent === n)?.click(), name);
    if (device.mobile) await tab("Chat");
    const canType = await page.until(() => !!document.querySelector("#fit-q")?.offsetParent, [], 2000);
    check(`${where} fake worker: the conversation is shown after a run`, canType, "the question box is hidden");
    await page.evaluate(() => document.querySelector("#fit-q")?.focus());
    await page.send("Input.insertText", { text: "What did you build with MCP?" });
    await page.evaluate(() => document.querySelector(".fit-ask button")?.click());
    check(`${where} fake worker: a follow-up is answered`, await page.until((t) => document.querySelector(".fit-chat")?.offsetParent && document.querySelector(".fit-chat").textContent.includes(t), [askText]), "no answer on screen");
    if (device.mobile) {
      await page.shot(join(shots, `${where}-fit-chat.png`));
      await tab("Report");
      check(`${where} fake worker: the report is still there after a question`, await page.until(() => !!document.querySelector(".fit-report")?.offsetParent, [], 2000), "hidden");
    }
    await page.shot(join(shots, `${where}-fit-live.png`));
    report(page, `${where} fake worker`);
    await page.close();
  }
}
