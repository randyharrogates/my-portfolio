// One browser tab: what it loaded, what it logged, and helpers to look at it.
import { writeFile } from "node:fs/promises";

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function openPage(chrome, { width, height, mobile = false, intercept }) {
  const { browserContextId } = await chrome.send("Target.createBrowserContext"); // a fresh visitor
  const { targetId } = await chrome.send("Target.createTarget", { url: "about:blank", browserContextId });
  const { sessionId } = await chrome.send("Target.attachToTarget", { targetId, flatten: true });
  const send = (method, params) => chrome.send(method, params, sessionId);

  const problems = []; // { kind, text, url }
  const inflight = new Map();
  let quietSince = Date.now();
  const off = chrome.on(({ method, params, sessionId: from }) => {
    if (from !== sessionId) return;
    if (method === "Runtime.exceptionThrown") {
      const d = params.exceptionDetails;
      problems.push({ kind: "exception", text: d.exception?.description ?? d.text, url: d.url ?? "" });
    } else if (method === "Runtime.consoleAPICalled" && (params.type === "error" || params.type === "assert")) {
      const text = params.args.map((a) => a.value ?? a.description ?? "").join(" ");
      problems.push({ kind: "console", text, url: params.stackTrace?.callFrames[0]?.url ?? "" });
    } else if (method === "Log.entryAdded" && params.entry.level === "error") {
      problems.push({ kind: "browser", text: params.entry.text, url: params.entry.url ?? "" });
    } else if (method === "Network.requestWillBeSent") {
      inflight.set(params.requestId, params.request.url);
    } else if (method === "Network.loadingFinished" || method === "Network.loadingFailed") {
      inflight.delete(params.requestId);
      quietSince = Date.now();
    } else if (method === "Fetch.requestPaused") {
      intercept(params, send).catch(() => {});
    }
  });
  await send("Page.enable");
  await send("Runtime.enable");
  await send("Log.enable");
  await send("Network.enable");
  await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile });
  if (mobile) await send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  if (intercept) await send("Fetch.enable", { patterns: [{ urlPattern: "*" }] });

  const evaluate = async (fn, ...args) => {
    const { result, exceptionDetails } = await send("Runtime.evaluate", {
      expression: `(${fn})(...${JSON.stringify(args)})`,
      awaitPromise: true,
      returnByValue: true,
    });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  };

  // Waits until `fn` returns something truthy in the page. Returns false on timeout.
  const until = async (fn, args = [], timeout = 8000) => {
    const end = Date.now() + timeout;
    while (Date.now() < end) {
      // a found element cannot be sent back from the page, so it counts as true
      const value = await evaluate(`async (...a) => { const v = await (${fn})(...a); return v instanceof Node ? true : v; }`, ...args).catch(() => false);
      if (value) return value;
      await sleep(80);
    }
    return false;
  };

  const idle = async (quiet = 400, timeout = 20000) => {
    const end = Date.now() + timeout;
    quietSince = Date.now();
    while (Date.now() < end) {
      if (inflight.size === 0 && Date.now() - quietSince >= quiet) return true;
      await sleep(80);
    }
    return false;
  };

  const goto = async (url, quiet) => {
    await send("Page.navigate", { url });
    await idle(quiet);
  };

  // A picture of the whole page (capped, so a long page stays readable).
  const shot = async (file) => {
    const { cssContentSize } = await send("Page.getLayoutMetrics");
    const { data } = await send("Page.captureScreenshot", {
      format: "png",
      captureBeyondViewport: true,
      clip: { x: 0, y: 0, width, height: Math.min(Math.max(cssContentSize.height, height), 6000), scale: 1 },
    });
    await writeFile(file, Buffer.from(data, "base64"));
  };

  // Only what the canvases paint: everything else is hidden for the picture.
  const canvasPixels = async (file) => {
    await evaluate(() => {
      const style = document.createElement("style");
      style.id = "verify-canvas-only";
      style.textContent = "*,*::before,*::after{visibility:hidden!important}canvas{visibility:visible!important}";
      document.head.appendChild(style);
    });
    await sleep(150);
    const { data } = await send("Page.captureScreenshot", { format: "png" });
    await evaluate(() => document.getElementById("verify-canvas-only")?.remove());
    if (file) await writeFile(file, Buffer.from(data, "base64"));
    const stats = await evaluate(async (png) => {
      const image = new Image();
      image.src = "data:image/png;base64," + png;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = image.width;
      canvas.height = image.height;
      const context = canvas.getContext("2d");
      context.drawImage(image, 0, 0);
      const pixels = context.getImageData(0, 0, image.width, image.height).data;
      const seen = new Map();
      for (let i = 0; i < pixels.length; i += 4) {
        const key = ((pixels[i] >> 3) << 10) | ((pixels[i + 1] >> 3) << 5) | (pixels[i + 2] >> 3);
        seen.set(key, (seen.get(key) ?? 0) + 1);
      }
      const total = pixels.length / 4;
      return { colours: seen.size, painted: 1 - Math.max(...seen.values()) / total };
    }, data);
    return { ...stats, data };
  };

  const close = async () => {
    off();
    await chrome.send("Target.disposeBrowserContext", { browserContextId });
  };

  return { send, evaluate, until, idle, goto, shot, canvasPixels, problems, close };
}
