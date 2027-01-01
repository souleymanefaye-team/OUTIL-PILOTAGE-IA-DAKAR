import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import worker from "../src/index.js";

test("Worker entrypoint serves the bundled API version", async () => {
  const response = await worker.fetch(
    new Request("https://example.test/api/version"),
    { DB: {} },
    {}
  );

  assert.equal(response.status, 200);
  assert.equal((await response.json()).version, "2027-01-06");
});

test("Worker entrypoint serves static assets through its binding", async () => {
  let fetchedRequest;
  const expected = new Response("static asset");
  const response = await worker.fetch(
    new Request("https://example.test/tableau-de-bord.html"),
    {
      ASSETS: {
        fetch(request) {
          fetchedRequest = request;
          return expected;
        }
      }
    },
    {}
  );

  assert.equal(fetchedRequest.url, "https://example.test/tableau-de-bord.html");
  assert.equal(response, expected);
});

test("Worker login route uses the dedicated handler and accepts legacy SHA-256 hashes", async () => {
  const password = "test-password-only";
  const hash = createHash("sha256").update(password).digest("hex");
  const statements = [];
  const user = {
    id: "test-user",
    email: "admin@example.test",
    profil: "admin",
    hash,
    actif: 1,
    etat: "actif",
    echecs: 0,
    verrou_jusqua: 0,
    totp_on: 0
  };
  const DB = {
    prepare(sql) {
      return {
        bind(...values) {
          return {
            async first() {
              return sql.includes("FROM users WHERE lower(email) = lower(?)") ? user : null;
            },
            async all() {
              return { results: [] };
            },
            async run() {
              statements.push({ sql, values });
              return { success: true };
            }
          };
        }
      };
    }
  };

  const response = await worker.fetch(
    new Request("https://example.test/api/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ identifiant: user.email, password })
    }),
    { DB },
    {}
  );

  assert.equal(response.status, 200);
  assert.equal((await response.json()).redirect, "/tableau-de-bord");
  assert.match(response.headers.get("Set-Cookie"), /^ief_session=/);
  assert.ok(statements.some(({ sql }) => sql.startsWith("INSERT INTO sessions")));
});
