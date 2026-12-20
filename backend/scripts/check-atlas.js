const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { once } = require("node:events");
const mongoose = require("mongoose");
const { DeleteObjectCommand } = require("@aws-sdk/client-s3");
const s3 = require("../config/s3");
const app = require("../app");
const User = require("../models/user.model");
const Post = require("../models/post.model");
const connectDB = require("../config/db");

const dbName = "check_" + randomUUID().replaceAll("-", "");
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=", "base64");
const images = new Set();
let base, server, stage = "connect";
function check(name) {
    stage = name;
    console.log("Checking", name);
}

async function request(method, path, expected, cookie = "", data) {
    const headers = { cookie, "X-Orbitt-Request": "1" };
    if (data && !(data instanceof FormData)) {
        headers["Content-Type"] = "application/json";
        data = JSON.stringify(data);
    }
    const response = await fetch(base + path, { method, headers, body: data, signal: AbortSignal.timeout(30000) });
    if (response.status !== expected) {
        console.error(method, path.split("?")[0], "expected", expected, "got", response.status);
        throw new Error("Unexpected status");
    }
    const result = expected === 204 ? {} : await response.json();
    result.cookie = response.headers.get("set-cookie")?.split(";")[0];
    return result;
}

async function account(username) {
    const data = { username, email: username + "@example.org", password: randomUUID() };
    const signup = await request("POST", "/auth/signup", 201, "", data);
    const saved = await User.findById(signup.user.id).select("+password");
    assert.match(saved.password, /^\$2/);
    await request("POST", "/auth/signup", 409, "", data);
    await request("POST", "/auth/login", 401, "", { ...data, password: "wrong" });
    const { cookie } = await request("POST", "/auth/login", 200, "", data);
    assert.equal((await request("GET", "/auth/me", 200, cookie)).user.id, signup.user.id);
    return cookie;
}

async function run() {
    if (!process.env.JWT_SECRET || !process.env.MONGODB_URI) throw new Error("Missing configuration");
    const uri = new URL(process.env.MONGODB_URI);
    uri.pathname = "/" + dbName;
    process.env.MONGODB_URI = uri.href;
    console.log("Temporary database:", dbName);
    await connectDB();
    assert.equal(mongoose.connection.name, dbName);
    await Promise.all([User.init(), Post.init()]);
    const db = mongoose.connection.db;
    const names = async () => (await db.listCollections().toArray()).map(c => c.name).sort();
    assert.deepEqual(await names(), ["posts", "users"]);
    server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    base = "http://127.0.0.1:" + server.address().port + "/api";
    await request("GET", "/health", 200);
    check("accounts, password hashes, duplicate rejection and sessions");
    const a = await account("sam");
    const b = await account("lee");
    check("text, image, combined posts and validation");
    await request("POST", "/posts", 401, "", { content: "guest" });
    await request("POST", "/posts", 400, a, { content: " " });
    const text = (await request("POST", "/posts", 201, a, { content: "hello" })).post;
    for (const caption of ["", "caption"]) {
        const form = new FormData();
        if (caption) form.append("content", caption);
        form.append("image", new Blob([png], { type: "image/png" }), "check.png");
        const { post } = await request("POST", "/posts", 201, b, form);
        images.add(post.image);
        assert.equal(post.content, caption);
    }
    check("public pagination and signed image downloads");
    const page = await request("GET", "/posts?limit=2", 200);
    assert.equal(page.posts.length, 2);
    assert.ok(page.nextCursor);
    const last = await request("GET", "/posts?limit=2&cursor=" + page.nextCursor, 200);
    assert.equal(last.posts[0]._id, text._id);
    assert.equal(last.hasMore, false);
    for (const post of page.posts) {
        const response = await fetch(post.image, { signal: AbortSignal.timeout(15000) });
        assert.ok(response.ok && png.equals(Buffer.from(await response.arrayBuffer())));
    }
    check("concurrent likes, public usernames, comments and permissions");
    const path = "/posts/" + text._id;
    await Promise.all([1, 2, 3].map(() => request("PUT", path + "/like", 200, b)));
    assert.deepEqual((await request("GET", path + "/likes", 200)).usernames, ["lee"]);
    const { comment } = await request("POST", path + "/comments", 201, b, { text: "Hi" });
    assert.equal((await request("GET", path + "/comments", 200)).comments[0].username, "lee");
    const item = (await request("GET", "/posts", 200, b)).posts.find(p => p._id === text._id);
    assert.ok(item.isLiked && item.likesCount === 1 && item.commentsCount === 1);
    await request("DELETE", path + "/comments/" + comment._id, 403, a);
    await request("DELETE", path + "/comments/" + comment._id, 204, b);
    assert.equal((await request("DELETE", path + "/like", 200, b)).likesCount, 0);
    check("post ownership, S3 cleanup and logout");
    await request("DELETE", path, 403, b);
    await request("DELETE", path, 204, a);
    for (const post of page.posts) {
        const key = (await Post.findById(post._id)).image;
        await request("DELETE", "/posts/" + post._id, 204, b);
        const retry = await fetch(post.image, { signal: AbortSignal.timeout(15000) });
        await retry.body?.cancel();
        assert.ok([403, 404].includes(retry.status));
        images.delete(key);
    }
    assert.equal(await Post.countDocuments(), 0);
    assert.equal((await request("POST", "/auth/logout", 204, a, {})).cookie, "session=");
    await request("GET", "/auth/me", 401);
    assert.deepEqual(await names(), ["posts", "users"]);
}

async function cleanup() {
    server?.close();
    for (const Key of images) {
        try { await s3.send(new DeleteObjectCommand({ Bucket: process.env.AWS_S3_BUCKET, Key })); }
        catch { console.error("Cleanup failed for", Key); process.exitCode = 1; }
    }
    const db = mongoose.connection.db;
    if (db && db.databaseName === dbName) {
        await db.dropDatabase();
        assert.equal((await db.listCollections().toArray()).length, 0);
        console.log("Temporary database cleanup verified");
    }
}

run().catch(error => {
    console.error("Failed at", stage, error.name, error.code);
    process.exitCode = 1;
}).finally(cleanup).catch(error => {
    console.error("Cleanup failed", error.name, error.code);
    process.exitCode = 1;
}).finally(() => mongoose.disconnect());
