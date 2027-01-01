import test from "node:test";
import assert from "node:assert/strict";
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
