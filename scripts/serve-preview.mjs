// Serves the static preview (out/) on http://localhost:3100 with caching turned off,
// so a reload always shows the latest build. Usage: node scripts/serve-preview.mjs [port]
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "out");
const port = Number(process.env.PORT || process.argv[2] || 3100);
const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon", ".json": "application/json", ".webmanifest": "application/manifest+json", ".woff2": "font/woff2", ".txt": "text/plain" };

async function resolve(urlPath) {
  const clean = path.normalize(decodeURIComponent(urlPath.split("?")[0])).replace(/^[\/]+/, "");
  const file = path.join(root, clean);
  if (!file.startsWith(root)) return null;
  for (const candidate of [file, path.join(file, "index.html"), `${file}.html`]) {
    try { if ((await stat(candidate)).isFile()) return candidate; } catch { /* try the next one */ }
  }
  return null;
}

createServer(async (request, response) => {
  const file = await resolve(request.url || "/");
  if (!file) { response.writeHead(404, { "Cache-Control": "no-store" }); response.end("Not found"); return; }
  response.writeHead(200, { "Content-Type": types[path.extname(file)] || "application/octet-stream", "Cache-Control": "no-store" });
  response.end(await readFile(file));
}).listen(port, "127.0.0.1", () => console.log(`Static preview on http://localhost:${port} (no caching)`));
