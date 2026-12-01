// Local preview server: node tools/serve.mjs, then open http://127.0.0.1:3000/
// Serves the game with the same headers as production (vercel.json), so modules, fonts and the CSP behave the same.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const PORT = Number(process.env.PORT) || 3000;
const TYPES = { ".html": "text/html; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8", ".jpg": "image/jpeg", ".png": "image/png", ".woff2": "font/woff2", ".svg": "image/svg+xml" };
const vercel = JSON.parse(fs.readFileSync(path.join(ROOT, "vercel.json"), "utf8"));
const csp = (p) => {
  let value = null;
  for (const rule of vercel.headers) {
    if (!new RegExp(`^${rule.source.replace(/\(\.\*\)/g, ".*")}$`).test(p)) continue;
    for (const h of rule.headers) if (h.key === "Content-Security-Policy") value = h.value;
  }
  return value;
};

http
  .createServer((req, res) => {
    const url = new URL(req.url, "http://localhost");
    let p = decodeURIComponent(url.pathname);
    if (p.endsWith("/")) p += "index.html";
    const file = path.normalize(path.join(ROOT, p));
    if (!file.startsWith(ROOT + path.sep) || /[\\/](tools|tests|node_modules|\.git)[\\/]/.test(file.slice(ROOT.length)) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404, { "Content-Type": TYPES[".html"] });
      return res.end(fs.readFileSync(path.join(ROOT, "404.html")));
    }
    const headers = { "Content-Type": TYPES[path.extname(file)] || "application/octet-stream", "X-Content-Type-Options": "nosniff" };
    const policy = csp(url.pathname);
    if (policy) headers["Content-Security-Policy"] = policy;
    res.writeHead(200, headers);
    fs.createReadStream(file).pipe(res);
  })
  .listen(PORT, "127.0.0.1", () => console.log(`NFL Auction Draft on http://127.0.0.1:${PORT}/`));
