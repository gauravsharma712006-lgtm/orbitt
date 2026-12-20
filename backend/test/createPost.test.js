const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const jwt = require("jsonwebtoken");
process.env.JWT_SECRET = require("node:crypto").randomBytes(32).toString("hex");
process.env.AWS_REGION = "us-east-1";
process.env.AWS_S3_BUCKET = "test-only";

const app = require("../app");
const User = require("../models/user.model");
const Post = require("../models/post.model");
const s3 = require("../config/s3");
const user = new User({ username: "sam" });
const cookie = "session=" + jwt.sign({ sub: user.id }, process.env.JWT_SECRET);
let server, url;

before(async () => {
    server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    url = "http://127.0.0.1:" + server.address().port + "/api/posts";
});
after(() => server.close());

function setup(t) {
    t.mock.method(User, "findById", async id => id === user.id ? user : null);
    const insert = t.mock.method(Post.collection, "insertOne", async doc => ({ insertedId: doc._id }));
    const send = t.mock.method(s3, "send", async () => ({ ETag: "test" }));
    return { insert, send };
}

function submit(data, session = cookie) {
    const headers = { cookie: session, "X-Orbitt-Request": "1" };
    let body = data;
    if (!(data instanceof FormData)) {
        headers["Content-Type"] = "application/json";
        body = JSON.stringify(data);
    }
    return fetch(url, { method: "POST", headers, body });
}

function photo(content) {
    const form = new FormData();
    if (content) form.append("content", content);
    const bytes = Buffer.from("89504e470d0a1a0a0000000d49484452", "hex");
    form.append("image", new Blob([bytes], { type: "image/png" }), "sample.png");
    return form;
}

test("authentication runs before upload", async t => {
    const { send, insert } = setup(t);
    assert.equal((await submit(photo(), "")).status, 401);
    assert.equal(send.mock.callCount(), 0);
    assert.equal(insert.mock.callCount(), 0);
});

test("text uses session identity and ignores client-supplied image keys", async t => {
    const { send } = setup(t);
    const response = await submit({ content: " Hello ", author: "fake", image: "fake" });
    assert.equal(response.status, 201);
    const { post } = await response.json();
    assert.equal(post.author, user.id);
    assert.equal(post.content, "Hello");
    assert.equal(post.image, "");
    assert.equal(send.mock.callCount(), 0);
});

test("image alone and image with caption use the uploaded key", async t => {
    const { send } = setup(t);
    for (const caption of ["", "Hello"]) {
        const response = await submit(photo(caption));
        assert.equal(response.status, 201);
        const { post } = await response.json();
        assert.equal(post.content, caption);
        assert.equal(post.image, send.mock.calls.at(-1).arguments[0].input.Key);
    }
});

test("invalid posts never reach MongoDB", async t => {
    const { insert } = setup(t);
    for (const content of ["  ", {}, "x".repeat(2001)]) {
        assert.equal((await submit({ content })).status, 400);
    }
    assert.equal(insert.mock.callCount(), 0);
});

test("failed validation and failed insert trigger S3 cleanup", async t => {
    const { send, insert } = setup(t);
    insert.mock.mockImplementation(async () => { throw new Error("Insert failed"); });
    assert.equal((await submit(photo("a".repeat(2001)))).status, 400);
    assert.equal((await submit(photo("hello"))).status, 500);
    assert.equal(send.mock.callCount(), 4);
    for (const index of [1, 3]) {
        const deletion = send.mock.calls[index].arguments[0];
        assert.equal(deletion.constructor.name, "DeleteObjectCommand");
        assert.equal(deletion.input.Key, send.mock.calls[index - 1].arguments[0].input.Key);
    }
});
