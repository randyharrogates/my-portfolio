// A small driver for the Chrome already on the machine, over the DevTools
// protocol (a pipe, so no port is opened and Node needs no extra package).
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const CANDIDATES = [
  process.env.CHROME_PATH,
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
];

export async function launch(extraFlags = []) {
  const binary = CANDIDATES.find((p) => p && existsSync(p));
  if (!binary) throw new Error("Chrome not found. Set CHROME_PATH to a Chrome or Chromium binary.");
  const profile = mkdtempSync(join(tmpdir(), "verify-chrome-"));
  const child = spawn(
    binary,
    [
      "--headless=new",
      "--remote-debugging-pipe",
      `--user-data-dir=${profile}`,
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-background-networking",
      "--disable-component-update",
      "--disable-sync",
      "--mute-audio",
      "--hide-scrollbars",
      ...extraFlags,
      "about:blank",
    ],
    // its own process group, so close() takes every helper process with it
    { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"], detached: true },
  );
  const [, , , toChrome, fromChrome] = child.stdio;
  const pending = new Map();
  const listeners = new Set();
  let nextId = 0;
  let buffer = "";
  let dead = false;
  fromChrome.setEncoding("utf8");
  fromChrome.on("data", (chunk) => {
    buffer += chunk;
    let end;
    while ((end = buffer.indexOf("\0")) >= 0) {
      const message = JSON.parse(buffer.slice(0, end));
      buffer = buffer.slice(end + 1);
      if (message.id) {
        const call = pending.get(message.id);
        pending.delete(message.id);
        if (message.error) call?.reject(new Error(`${call.method}: ${message.error.message}`));
        else call?.resolve(message.result);
      } else listeners.forEach((fn) => fn(message));
    }
  });
  const fail = () => {
    dead = true;
    pending.forEach((call) => call.reject(new Error(`Chrome closed during ${call.method}`)));
    pending.clear();
  };
  child.on("exit", fail);
  child.on("error", fail);
  toChrome.on("error", () => {});

  const send = (method, params = {}, sessionId) =>
    new Promise((resolve, reject) => {
      if (dead) return reject(new Error(`Chrome is closed (${method})`));
      const id = ++nextId;
      pending.set(id, { resolve, reject, method });
      toChrome.write(JSON.stringify({ id, method, params, sessionId }) + "\0");
    });

  const kill = () => {
    try {
      process.kill(-child.pid, "SIGKILL");
    } catch {
      /* already gone */
    }
  };
  // If the script is stopped part-way, take Chrome and its profile with it.
  const onExit = () => {
    kill();
    rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  };
  process.on("exit", onExit);
  const close = async () => {
    const exited = new Promise((resolve) => (child.exitCode !== null || child.signalCode !== null ? resolve() : child.once("exit", resolve)));
    kill();
    await exited;
    rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    process.off("exit", onExit);
  };

  return { send, on: (fn) => (listeners.add(fn), () => listeners.delete(fn)), close, kill, pid: child.pid };
}
