const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const bcrypt = require("bcrypt");
const app = require("../app");
const User = require("../models/user.model");

let server;
before(async () => {
    server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
});
after(() => server.close());

const account = { username: " Sam ", email: " SAM@example.com ", password: " test password " };

async function signup(body) {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/auth/signup`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body)
    });
    return { status: response.status, data: await response.json() };
}

test("signup saves a salted hash and returns only public account fields", async t => {
    const save = t.mock.method(User.prototype, "save", async function () {});
    const { status, data } = await signup(account);
    assert.equal(status, 201);
    const user = save.mock.calls[0].this;
    assert.equal(user.email, "sam@example.com");
    assert.equal(await bcrypt.compare(account.password, user.password), true);
    assert.equal(await bcrypt.compare(account.password.trim(), user.password), false);
    assert.deepEqual(data.user, { id: user.id, username: "sam" });
    assert.ok(!JSON.stringify(data).includes(user.password));
});

test("invalid requests never reach save", async t => {
    const save = t.mock.method(User.prototype, "save", async () => {});
    for (const fields of [{ username: " " }, { email: "bad" }, { email: {} },
        { password: undefined }, { password: "short" }, { password: "é".repeat(37) }]) {
        assert.equal((await signup({ ...account, ...fields })).status, 400);
    }
    assert.equal(save.mock.callCount(), 0);
});

test("duplicate key returns a conflict", async t => {
    t.mock.method(User.prototype, "save", async () => {
        throw Object.assign(new Error("Duplicate key"), { code: 11000 });
    });
    assert.equal((await signup(account)).status, 409);
});
