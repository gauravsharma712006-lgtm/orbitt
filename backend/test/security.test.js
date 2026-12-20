const { test, before, after } = require("node:test");
const { once } = require("node:events");
const assert = require("node:assert/strict");
const app = require("../app");

let server, api;
before(async () => {
    server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    api = "http://127.0.0.1:" + server.address().port + "/api";
});
after(() => server.close());

test("API responses disable caching and MIME sniffing", async () => {
    const { headers } = await fetch(api + "/health");
    assert.equal(headers.get("x-powered-by"), null);
    assert.equal(headers.get("x-content-type-options"), "nosniff");
    assert.equal(headers.get("cache-control"), "no-store");
});

test("multipart publishing requires the frontend request header", async () => {
    const body = new FormData();
    body.append("content", "Example");
    const response = await fetch(api + "/posts", { method: "POST", body });
    assert.equal(response.status, 403);
});

test("large JSON requests return a generic 413", async () => {
    const response = await fetch(api + "/auth/login", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: "a".repeat(33000) })
    });
    assert.equal(response.status, 413);
    assert.deepEqual(await response.json(), { error: "Could not process request." });
});
