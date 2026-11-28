import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer, type Server, type RequestListener } from "node:http";
import { test, type TestContext } from "node:test";
import express from "express";
import {
  CLERK_PROXY_PATH,
  createClerkProxyHandler,
} from "./clerkProxyMiddleware";

async function listen(t: TestContext, server: Server): Promise<string> {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise<void>((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
    server.closeAllConnections();
  }));
  const address = server.address();
  assert.ok(address && typeof address === "object");
  return `http://127.0.0.1:${address.port}`;
}

async function proxy(t: TestContext, upstream: RequestListener) {
  const target = await listen(t, createServer(upstream));
  const app = express();
  // Deliberately not a real credential; no workspace secrets are needed.
  app.use(CLERK_PROXY_PATH, createClerkProxyHandler("test-proxy-key", target));
  app.use(express.json());
  return { url: await listen(t, createServer(app)), target };
}

test("forwards mounted paths, query strings, raw POST bodies and Clerk headers", async (t) => {
  const { url, target } = await proxy(t, (req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      const body = JSON.stringify({
        path: req.url,
        method: req.method,
        host: req.headers.host,
        proxyUrl: req.headers["clerk-proxy-url"],
        secret: req.headers["clerk-secret-key"],
        clientIp: req.headers["x-forwarded-for"],
        cookie: req.headers.cookie,
        body: Buffer.concat(chunks).toString(),
      });
      res.writeHead(201, {
        "content-type": "application/json",
        "content-length": Buffer.byteLength(body),
        "set-cookie": ["session=one; HttpOnly", "refresh=two; Secure"],
      });
      res.end(body);
    });
  });
  const response = await fetch(`${url}${CLERK_PROXY_PATH}/v1/client?token=a%2Fb`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-forwarded-proto": "https",
      "x-forwarded-host": "platform.example, internal.example",
      "x-forwarded-for": "192.0.2.10, 192.0.2.11",
      cookie: "visitor=present",
      "clerk-secret-key": "untrusted",
    },
    body: '{"value":"unchanged"}',
  });
  assert.equal(response.status, 201);
  assert.deepEqual(response.headers.getSetCookie(), [
    "session=one; HttpOnly", "refresh=two; Secure",
  ]);
  assert.deepEqual(await response.json(), {
    path: "/v1/client?token=a%2Fb",
    method: "POST",
    host: new URL(target).host,
    proxyUrl: `https://platform.example${CLERK_PROXY_PATH}`,
    secret: "test-proxy-key",
    clientIp: "192.0.2.10",
    cookie: "visitor=present",
    body: '{"value":"unchanged"}',
  });
});

test("normalizes chunked upstream responses without losing status or bytes", async (t) => {
  const { url } = await proxy(t, (_req, res) => {
    res.writeHead(401, { "content-type": "application/json" });
    res.write('{"error":');
    res.end('"unauthorized"}');
  });
  const response = await fetch(`${url}${CLERK_PROXY_PATH}/v1/client`);
  const body = await response.text();
  assert.equal(response.status, 401);
  assert.equal(body, '{"error":"unauthorized"}');
  assert.equal(response.headers.get("content-length"), String(Buffer.byteLength(body)));
  assert.equal(response.headers.get("transfer-encoding"), null);
});

for (const status of [200, 204, 304]) {
  test(`preserves bodyless responses (${status})`, async (t) => {
    const { url } = await proxy(t, (_req, res) => {
      res.writeHead(status, status === 200 ? { "content-length": "123" } : {});
      res.end();
    });
    const response = await fetch(`${url}${CLERK_PROXY_PATH}/v1/client`, {
      method: status === 200 ? "HEAD" : "GET",
    });
    assert.equal(response.status, status);
    assert.equal(await response.text(), "");
    if (status === 200) assert.equal(response.headers.get("content-length"), "123");
  });
}

test("returns 502 instead of an unhandled rejection on an upstream disconnect", async (t) => {
  const { url } = await proxy(t, (req) => req.socket.destroy());
  const response = await fetch(`${url}${CLERK_PROXY_PATH}/v1/client`);
  assert.equal(response.status, 502);
  assert.equal(await response.text(), "");
});
