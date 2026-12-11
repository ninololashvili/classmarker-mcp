// A small fake ClassMarker API used only by the tests. It checks the
// signature and records every request so tests can assert paths and bodies.
import http from "node:http";
import { signature } from "../src/client.js";

export const KEY = "test-key";
export const SECRET = "test-secret";

export function startMock() {
  const requests = [];
  const server = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      const url = new URL(req.url, "http://x");
      const q = Object.fromEntries(url.searchParams);
      const body = raw ? JSON.parse(raw) : undefined;
      requests.push({ method: req.method, path: url.pathname, query: q, body });
      const send = (obj) => {
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify(obj));
      };
      const ts = Number(q.timestamp);
      if (q.api_key !== KEY || q.signature !== signature(KEY, SECRET, ts)) {
        res.statusCode = 401;
        return send({ status: "error", error: { error_code: "invalidSignature", error_message: "Bad signature" } });
      }
      if (url.pathname === "/v1/questions/999.json") {
        return send({ status: "error", error: { error_code: "rateLimitExceeded", error_message: "Too many requests", next_request_after: 1800000000 } });
      }
      send({ status: "ok", request_path: url.pathname, echo: body ?? null });
    });
  });
  return new Promise((resolve) =>
    server.listen(0, "127.0.0.1", () =>
      resolve({ url: `http://127.0.0.1:${server.address().port}`, requests, close: () => server.close() })
    )
  );
}
