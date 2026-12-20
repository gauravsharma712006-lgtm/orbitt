const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const express = require("express");
process.env.AWS_REGION = "us-east-1";
process.env.AWS_S3_BUCKET = "test-only";
const s3 = require("../config/s3");
const upload = require("../config/multerConfig");

let server;
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=", "base64");
const requests = [];
before(async () => {
    s3.send = async (command, callback) => {
        requests.push(command.input);
        if (typeof callback === "function") return callback(null, {});
        return { ETag: "test" };
    };
    const app = express();
    app.post("/", upload, (req, res) => res.json({ key: req.file?.key, content: req.body.content }));
    server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
});
after(() => server.close());

function submit(bytes, type = "image/png") {
    const body = new FormData();
    body.append("content", "Hello");
    if (bytes) body.append("image", new Blob([bytes], { type }), "original.png");
    return fetch("http://127.0.0.1:" + server.address().port, { method: "POST", body, signal: AbortSignal.timeout(5000) });
}

test("text only skips storage", async () => {
    assert.deepEqual(await (await submit()).json(), { content: "Hello" });
    assert.equal(requests.length, 0);
});

test("unsupported and mislabeled files never reach S3", async () => {
    assert.equal((await submit(png, "text/plain")).status, 415);
    assert.equal((await submit(png, "image/jpeg")).status, 415);
    assert.equal((await submit(Buffer.alloc(0))).status, 415);
    assert.equal(requests.length, 0);
});

test("S3 receives the complete image with a generated key and no ACL", async () => {
    const response = await submit(png);
    assert.equal(response.status, 200);
    const { key } = await response.json();
    assert.match(key, /^posts\/[a-f0-9-]+\.png$/);
    const input = requests.at(-1);
    assert.equal(input.Key, key);
    assert.equal(input.ACL, undefined);
    assert.equal(input.ContentType, "image/png");
    assert.deepEqual(Buffer.from(input.Body), png);
});

test("oversized images return 413", async () => {
    const bytes = Buffer.concat([png, Buffer.alloc(5 * 1024 * 1024)]);
    assert.equal((await submit(bytes)).status, 413);
    assert.equal(requests.at(-1).Key, requests.at(-2).Key);
    assert.equal(requests.at(-1).Body, undefined);
});
