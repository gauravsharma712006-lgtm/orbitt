const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const { MongoMemoryServer } = require("mongodb-memory-server-core");
const mongoose = require("mongoose");
const jwt = require("jsonwebtoken");
Object.assign(process.env, {
    JWT_SECRET: "temporary-test-only-signing-secret",
    AWS_REGION: "us-east-1", AWS_S3_BUCKET: "feed-test-only",
    AWS_ACCESS_KEY_ID: "test", AWS_SECRET_ACCESS_KEY: "test", AWS_SESSION_TOKEN: ""
});
const app = require("../app");
const Post = require("../models/post.model");
const User = require("../models/user.model");
let db, server, url, viewer, author;

before(async () => {
    db = await MongoMemoryServer.create();
    await mongoose.connect(db.getUri());
    [viewer, author] = await User.create(["sam", "lee"].map(username => ({
        username, email: username + "@example.org", password: "test-hash"
    })));
    server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    url = "http://127.0.0.1:" + server.address().port + "/api/posts";
});

after(async () => {
    server?.close();
    await mongoose.disconnect();
    await db?.stop();
});

async function feed(query = "", token = "") {
    const response = await fetch(url + query, { headers: { cookie: "session=" + token } });
    assert.equal(response.status, 200);
    return response.json();
}

test("empty feed and invalid page inputs", async () => {
    assert.deepEqual(await feed(), { posts: [], nextCursor: null, hasMore: false });
    for (const query of ["?cursor=bad", "?limit=0", "?limit=31", "?limit=2.5"]) {
        assert.equal((await fetch(url + query)).status, 400);
    }
});

test("tied timestamps and a new insert between pages preserve order", async () => {
    const time = new Date("2026-01-01");
    for (const content of ["old", "first", "second", "third"]) {
        await Post.create({ content, author: author._id,
            createdAt: content === "old" ? new Date("2025-01-01") : time });
    }
    const page = await feed("?limit=2");
    assert.deepEqual(page.posts.map(p => p.content), ["third", "second"]);
    assert.equal(page.hasMore, true);
    await Post.create({ content: "new", author: viewer._id, createdAt: new Date("2027-01-01") });
    const next = await feed("?limit=2&cursor=" + page.nextCursor);
    assert.deepEqual(next.posts.map(p => p.content), ["first", "old"]);
    assert.equal(next.nextCursor, null);
    assert.equal(next.hasMore, false);
});

test("only public author fields, counts, signed images and viewer-specific likes", async () => {
    const like = { user: viewer._id, username: viewer.username };
    await Post.create({ author: author._id, createdAt: new Date("2028-01-01"), image: "posts/photo.png",
        likes: [like], comments: [{ ...like, text: "private to comment list" }] });
    const token = jwt.sign({ sub: viewer.id }, process.env.JWT_SECRET);
    const [post] = (await feed("", token)).posts;
    assert.deepEqual(post.author, { _id: author.id, username: "lee", profilePic: null });
    assert.equal(post.likesCount, 1);
    assert.equal(post.commentsCount, 1);
    assert.equal(post.isLiked, true);
    assert.ok(!("likes" in post || "comments" in post));
    assert.equal(new URL(post.image).searchParams.get("X-Amz-Expires"), "900");
    for (const session of ["", "invalid", jwt.sign({ sub: author.id }, process.env.JWT_SECRET)]) {
        assert.equal((await feed("", session)).posts[0].isLiked, false);
    }
});

function changeLike(id, method, account) {
    const token = account ? jwt.sign({ sub: account.id }, process.env.JWT_SECRET) : "";
    return fetch(url + "/" + id + "/like", { method, headers: { cookie: "session=" + token } });
}

test("like routes require login and distinguish invalid and missing IDs", async () => {
    const id = new mongoose.Types.ObjectId();
    for (const method of ["PUT", "DELETE"]) {
        assert.equal((await changeLike(id, method)).status, 401);
        assert.equal((await changeLike("bad", method, viewer)).status, 400);
        assert.equal((await changeLike(id, method, viewer)).status, 404);
    }
});

test("simultaneous likes count once and repeated unlikes preserve another user's like", async () => {
    const post = await Post.create({ author: author._id, content: "Concurrent likes", createdAt: new Date("2029-01-01") });
    const requests = Array.from({ length: 10 }, () => changeLike(post.id, "PUT", viewer));
    for (const response of await Promise.all(requests)) {
        assert.equal(response.status, 200);
        assert.deepEqual(await response.json(), { isLiked: true, likesCount: 1 });
    }
    const saved = await Post.findById(post.id);
    assert.equal(saved.likes.length, 1);
    assert.equal(saved.likes[0].username, viewer.username);
    assert.equal(saved.likes[0].user.toString(), viewer.id);
    assert.deepEqual(await (await changeLike(post.id, "PUT", author)).json(), { isLiked: true, likesCount: 2 });
    for (let attempt = 0; attempt < 2; attempt++) {
        const response = await changeLike(post.id, "DELETE", viewer);
        assert.deepEqual(await response.json(), { isLiked: false, likesCount: 1 });
    }
    const token = jwt.sign({ sub: author.id }, process.env.JWT_SECRET);
    const [latest] = (await feed("?limit=1", token)).posts;
    assert.equal(latest._id, post.id);
    assert.equal(latest.isLiked, true);
    assert.equal(latest.likesCount, 1);
});

test("public likes list exposes only usernames and count and reflects unlikes", async () => {
    const post = await Post.create({ author: author._id, content: "Likes list" });
    const list = async () => {
        const response = await fetch(url + "/" + post.id + "/likes");
        assert.equal(response.status, 200);
        return response.json();
    };
    assert.deepEqual(await list(), { usernames: [], likesCount: 0 });
    await changeLike(post.id, "PUT", viewer);
    await changeLike(post.id, "PUT", viewer);
    await changeLike(post.id, "PUT", author);
    assert.deepEqual(await list(), { usernames: [viewer.username, author.username], likesCount: 2 });
    await changeLike(post.id, "DELETE", viewer);
    assert.deepEqual(await list(), { usernames: [author.username], likesCount: 1 });
});

test("likes list distinguishes invalid IDs from missing posts", async () => {
    assert.equal((await fetch(url + "/bad/likes")).status, 400);
    assert.equal((await fetch(url + "/" + new mongoose.Types.ObjectId() + "/likes")).status, 404);
});

function comments(id, account, body, commentId) {
    const headers = { "Content-Type": "application/json" };
    if (account) headers.cookie = "session=" + jwt.sign({ sub: account.id }, process.env.JWT_SECRET);
    return fetch(url + "/" + id + "/comments" + (commentId ? "/" + commentId : ""), {
        method: commentId ? "DELETE" : body ? "POST" : "GET",
        headers, body: JSON.stringify(body)
    });
}

test("public thread, trusted identity, owner-only deletion and feed counts", async () => {
    const post = await Post.create({ author: author._id, content: "Discuss", createdAt: new Date("2030-01-01") });
    const id = post.id;
    assert.deepEqual(await (await comments(id)).json(), { comments: [], commentsCount: 0 });
    const response = await comments(id, viewer, { text: "  Hello  ", user: author.id, username: "fake" });
    assert.equal(response.status, 201);
    const { comment } = await response.json();
    assert.equal(comment.user, viewer.id);
    assert.equal(comment.username, viewer.username);
    assert.equal(comment.text, "Hello");
    assert.ok(comment.createdAt && comment._id);
    const reply = await comments(id, author, { text: "Welcome" });
    assert.equal(reply.status, 201);
    assert.equal((await comments(id, author, undefined, comment._id)).status, 403);
    const thread = await (await comments(id)).json();
    assert.deepEqual(thread.comments.map(c => c.text), ["Hello", "Welcome"]);
    assert.equal(thread.commentsCount, 2);
    assert.equal((await comments(id, viewer, undefined, comment._id)).status, 204);
    assert.equal((await comments(id, viewer, undefined, comment._id)).status, 404);
    const remaining = await (await comments(id)).json();
    assert.deepEqual(remaining.comments.map(c => c.text), ["Welcome"]);
    const [latest] = (await feed("?limit=1")).posts;
    assert.equal(latest._id, id);
    assert.equal(latest.commentsCount, 1);
});

test("comments reject guests writing, invalid input and missing posts", async () => {
    const id = new mongoose.Types.ObjectId();
    assert.equal((await comments(id, null, { text: "a" })).status, 401);
    assert.equal((await comments(id, null, undefined, id)).status, 401);
    for (const text of [" ", {}, "x".repeat(501)]) {
        assert.equal((await comments(id, viewer, { text })).status, 400);
    }
    assert.equal((await comments("bad")).status, 400);
    assert.equal((await comments(id, viewer, undefined, "bad")).status, 400);
    assert.equal((await comments(id)).status, 404);
    assert.equal((await comments(id, viewer, { text: "hello" })).status, 404);
});

function removePost(id, account) {
    const token = account ? jwt.sign({ sub: account.id }, process.env.JWT_SECRET) : "";
    return fetch(url + "/" + id, { method: "DELETE", headers: { cookie: "session=" + token } });
}

test("post deletion requires its author and uses only the stored image key", async t => {
    const s3 = require("../config/s3");
    const send = t.mock.method(s3, "send", async () => ({}));
    const post = await Post.create({ author: author._id, image: "posts/test.png",
        comments: [{ user: viewer._id, username: viewer.username, text: "Hello" }],
        likes: [{ user: viewer._id, username: viewer.username }] });
    assert.equal((await removePost(post.id)).status, 401);
    assert.equal((await removePost("bad", author)).status, 400);
    assert.equal((await removePost(post.id, viewer)).status, 403);
    assert.equal(send.mock.callCount(), 0);
    assert.equal((await removePost(post.id, author)).status, 204);
    const command = send.mock.calls[0].arguments[0];
    assert.equal(command.constructor.name, "DeleteObjectCommand");
    assert.deepEqual(command.input, { Bucket: "feed-test-only", Key: post.image });
    assert.equal(await Post.findById(post.id), null);
    assert.equal((await removePost(post.id, author)).status, 404);
    assert.equal(send.mock.callCount(), 1);
});

test("text deletion skips S3 and an S3 failure leaves image posts retryable", async t => {
    const s3 = require("../config/s3");
    const send = t.mock.method(s3, "send", async () => { throw new Error("offline"); });
    const text = await Post.create({ author: author._id, content: "Text" });
    assert.equal((await removePost(text.id, author)).status, 204);
    assert.equal(send.mock.callCount(), 0);
    const photo = await Post.create({ author: author._id, image: "posts/retry.png" });
    assert.equal((await removePost(photo.id, author)).status, 502);
    assert.equal((await Post.findById(photo.id)).image, photo.image);
    send.mock.mockImplementation(async () => ({}));
    assert.equal((await removePost(photo.id, author)).status, 204);
});
