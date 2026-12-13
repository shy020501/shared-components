// Loopback test fixture. No file system writes, submissions or request logs.
import { createServer } from "node:http";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { once } from "node:events";
import { pathToFileURL } from "node:url";

const rooms = [
  { id: "A1", name: "나무 공방" },
  { id: "B2", name: "유리 공방" },
  { id: "C3", name: "정비실" },
];
const assets = new Map([
  ["/", ["index.html", "text/html"]], ["/custom", ["index.html", "text/html"]],
  ["/main.css", ["main.css", "text/css"]], ["/main.js", ["main.js", "text/javascript"]],
  ["/licenses.txt", ["licenses.txt", "text/plain"]],
]);
const sha = body => createHash("sha256").update(body).digest("hex");

function available({ room, period, equipment }) {
  const day = value => typeof value === "string" && /^2030-06-(0[1-9]|[12]\d|30)$/.test(value);
  return ["A1", "B2"].includes(room) && typeof equipment === "boolean" &&
    day(period?.start) && day(period?.end) && period.start <= period.end;
}

function json(res, data, status = 200) {
  res.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(data));
}

export async function start(container = false) {
  const counts = { rooms: 0, available: 0, receive: 0, submit: 0, active: 0, peak: 0, closed: 0 };
  const gates = new Set();
  const receiving = new Set();
  const interrupted = { rooms: 0, available: 0, receive: 0, submit: 0 };
  const server = createServer({ requestTimeout: 10000 }, async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Content-Security-Policy", "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src data:; frame-ancestors 'none'");
    const path = req.url;
    const host = req.headers.host;
    if (!/^127\.0\.0\.1:\d+$/.test(host) ||
        (req.headers.origin && req.headers.origin !== "http://" + host)) return res.writeHead(403).end();
    if (req.method === "GET" && assets.has(path)) {
      const [name, type] = assets.get(path);
      return res.writeHead(200, { "Content-Type": type + "; charset=utf-8" }).end(readFileSync("dist/" + name));
    }
    if (req.method !== "POST" || req.headers["x-intake"] !== "fixture") return res.writeHead(403).end();
    if (path === "/stats") {
      return json(res, { ...counts, held: gates.size, receivingSockets: receiving.size, interrupted });
    }
    if (path === "/release") {
      for (const release of gates) release();
      return json(res, {});
    }
    if (!["/rooms", "/available", "/receive", "/submit"].includes(path)) return res.writeHead(404).end();

    counts[path.slice(1)]++;
    const socket = req.socket;
    const upload = path === "/receive";
    if (upload) {
      receiving.add(socket);
      counts.active++;
      counts.peak = Math.max(counts.peak, counts.active);
    }
    const held = req.headers["x-hold"] === "yes";
    if (held) {
      // Count socket closure on the particular held route, not response completion.
      const disconnected = () => { if (!res.writableFinished) interrupted[path.slice(1)]++; };
      socket.once("close", disconnected);
      res.once("finish", () => socket.off("close", disconnected));
    }
    let release;
    res.once("close", () => {
      if (upload) { receiving.delete(socket); counts.active--; }
      if (!res.writableFinished) counts.closed++;
      release?.();
    });

    try {
      let size = 0;
      const chunks = [];
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 4096) return res.writeHead(413).end();
        chunks.push(chunk);
      }
      if (res.destroyed) return;
      const body = Buffer.concat(chunks);
      const text = new TextDecoder("utf-8", { fatal: true }).decode(body);
      const type = req.headers["content-type"];
      let result;
      if (upload) {
        const attempt = Number(req.headers["x-attempt"]);
        if (!size || type !== "text/plain" || !Number.isSafeInteger(attempt) || attempt < 1 ||
            /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(text)) return res.writeHead(422).end();
        result = { bytes: size, sha256: sha(body), attempt };
      } else {
        if (type !== "application/json") return res.writeHead(415).end();
        const data = JSON.parse(text);
        if (path === "/rooms") {
          if (typeof data?.query !== "string") return res.writeHead(422).end();
          result = rooms.filter(room => room.name.includes(data.query));
        } else if (path === "/available") {
          result = { available: available(data) };
        } else {
          const { details, attachment } = data;
          if (!available(data) || (data.equipment ?
              typeof details !== "string" || !details.trim() || details.length > 80 : details !== null) ||
              !Number.isInteger(attachment?.bytes) || attachment.bytes < 1 || attachment.bytes > 4096 ||
              !Number.isSafeInteger(attachment.attempt) || attachment.attempt < 1 ||
              typeof attachment.sha256 !== "string" ||
              !/^[a-f0-9]{64}$/.test(attachment.sha256)) return res.writeHead(422).end();
          result = { accepted: true, sha256: sha(body) };
        }
      }
      // Tests can hold an actual connection until a competing action has occurred.
      await new Promise(resolve => {
        const timer = setTimeout(() => release(), held ? 8000 : upload ? 350 : 70);
        release = () => {
          clearTimeout(timer);
          gates.delete(release);
          resolve();
        };
        if (held) gates.add(release);
      });
      if (!res.destroyed) json(res, result);
    } catch {
      if (!res.destroyed) res.writeHead(400).end();
    }
  });
  server.listen(container ? 8080 : 0, container ? "0.0.0.0" : "127.0.0.1");
  await once(server, "listening");
  return server;
}

export async function stop(server) {
  const closed = once(server, "close");
  server.close();
  server.closeAllConnections();
  await closed;
  const remaining = await new Promise((resolve, reject) =>
    server.getConnections((error, count) => error ? reject(error) : resolve(count)));
  if (remaining !== 0) throw Error("TCP connections remain");
  console.log("Fixture stopped, TCP connections: 0");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const server = await start(process.argv[2] === "--container");
  const shutdown = () => {
    process.off("SIGINT", shutdown);
    process.off("SIGTERM", shutdown);
    return stop(server);
  };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
  if (!process.argv[2]) console.log("http://127.0.0.1:" + server.address().port);
}
