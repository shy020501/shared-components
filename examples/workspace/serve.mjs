import { pathToFileURL } from "node:url";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";

const types = {
  "/": "text/html; charset=utf-8", "/main.js": "text/javascript",
  "/main.css": "text/css", "/licenses.txt": "text/plain; charset=utf-8",
};
const pages = new Map(Object.entries(types).map(([path, type]) => [
  path, { type, body: readFileSync("dist" + (path === "/" ? "/index.html" : path)) },
]));
export function server() {
  return createServer((request, response) => {
    const page = pages.get(request.url.split("?")[0]);
    if (request.method !== "GET" || !page) return response.writeHead(404).end();
    response.writeHead(200, {
      "Content-Type": page.type, "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      "Content-Security-Policy": "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src data: blob:; media-src blob:; frame-ancestors 'none'; base-uri 'none'",
    }).end(page.body);
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const app = server();
  const container = process.argv.includes("--container");
  app.listen(container ? 8080 : 0, container ? "0.0.0.0" : "127.0.0.1", () => {
    console.log("Listening on", app.address());
  });
}
