// Serves a build the way GitHub Pages does: under /my-portfolio/, text gzipped.
// It counts the bytes it sends, which is what a first visit has to download.
import { createReadStream } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, normalize, sep } from "node:path";
import { gzipSync } from "node:zlib";

export const BASE = "/my-portfolio/";
const TYPES = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json",
  ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".ico": "image/x-icon",
  ".pdf": "application/pdf", ".glb": "model/gltf-binary", ".wav": "audio/wav", ".wasm": "application/wasm",
  ".ktx2": "image/ktx2", ".hdr": "application/octet-stream", ".txt": "text/plain",
};
export const COMPRESSED = new Set([".html", ".js", ".css", ".json", ".svg", ".txt", ".wasm"]);

export async function serve(root) {
  const sent = []; // { path, status, bytes }
  const server = createServer(async (req, res) => {
    const path = decodeURIComponent(new URL(req.url, "http://x").pathname);
    const miss = () => {
      sent.push({ path, status: 404, bytes: 0 });
      res.writeHead(404).end("not found");
    };
    if (!path.startsWith(BASE)) return miss();
    const file = normalize(join(root, path.slice(BASE.length) || "index.html"));
    if (!file.startsWith(root + sep)) return miss();
    try {
      const info = await stat(file);
      if (!info.isFile()) return miss();
      const ext = extname(file);
      const headers = { "Content-Type": TYPES[ext] ?? "application/octet-stream", "Cache-Control": "no-store" };
      if (COMPRESSED.has(ext)) {
        const body = gzipSync(await readFile(file));
        sent.push({ path, status: 200, bytes: body.length });
        res.writeHead(200, { ...headers, "Content-Encoding": "gzip", "Content-Length": body.length });
        return res.end(req.method === "HEAD" ? undefined : body);
      }
      sent.push({ path, status: 200, bytes: info.size });
      res.writeHead(200, { ...headers, "Content-Length": info.size });
      if (req.method === "HEAD") return res.end();
      createReadStream(file).pipe(res);
    } catch {
      miss();
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve)); // any free port
  return {
    origin: `http://127.0.0.1:${server.address().port}`,
    sent,
    close: () => new Promise((resolve) => (server.closeAllConnections(), server.close(resolve))),
  };
}
