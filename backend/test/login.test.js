const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");
process.env.JWT_SECRET = require("node:crypto").randomBytes(32).toString("hex");
process.env.NODE_ENV = "production";
const app = require("../app");
const User = require("../models/user.model");

let server, url, user;
const credentials = { email: " SAM@example.com ", password: " test password " };

before(async () => {
    user = new User({ username: "sam", email: credentials.email,
        password: await bcrypt.hash(credentials.password, 4) });
    server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    url = "http://127.0.0.1:" + server.address().port + "/api/auth";
});
after(() => server.close());

function post(path, data, cookie = "") {
    return fetch(url + path, {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie },
        body: JSON.stringify(data)
    });
}

function mockLogin(t) {
    t.mock.method(User, "findOne", ({ email }) => ({
        select(fields) {
            assert.equal(fields, "+password");
            return email === user.email ? user : null;
        }
    }));
}

test("login issues a signed cookie, me restores the user and logout expires the cookie", async t => {
    mockLogin(t);
    t.mock.method(User, "findById", async id => id === user.id ? user : null);
    const login = await post("/login", credentials);
    assert.equal(login.status, 200);
    const expected = { user: { id: user.id, username: "sam", profilePic: "" } };
    assert.deepEqual(await login.json(), expected);
    const header = login.headers.get("set-cookie");
    for (const flag of ["HttpOnly", "Secure", "SameSite=Lax", "Path=/api", "Max-Age=3600"]) {
        assert.ok(header.includes(flag));
    }
    const cookie = header.split(";")[0];
    const claims = jwt.verify(cookie.split("=")[1], process.env.JWT_SECRET);
    assert.equal(claims.exp - claims.iat, 3600);
    assert.equal(claims.sub, user.id);
    const me = await fetch(url + "/me", { headers: { cookie } });
    assert.deepEqual(await me.json(), expected);
    const logout = await post("/logout", {}, cookie);
    assert.equal(logout.status, 204);
    assert.match(logout.headers.get("set-cookie"), /session=; Path=\/api; Expires=.*1970/);
});

test("unknown account and wrong password give identical errors", async t => {
    mockLogin(t);
    for (const fields of [{ email: "unknown@example.com" }, { password: "wrong" }]) {
        const response = await post("/login", { ...credentials, ...fields });
        assert.equal(response.status, 401);
        assert.equal(response.headers.get("set-cookie"), null);
        assert.deepEqual(await response.json(), { error: "Incorrect email or password." });
    }
});

test("missing, altered, expired and deleted-account sessions fail", async t => {
    const lookup = t.mock.method(User, "findById", async () => null);
    const sign = expiresIn => jwt.sign({ sub: user.id }, process.env.JWT_SECRET, { expiresIn });
    for (const token of ["", sign(60) + "x", sign(-1), sign(60)]) {
        const response = await fetch(url + "/me", { headers: { cookie: "session=" + token } });
        assert.equal(response.status, 401);
    }
    assert.equal(lookup.mock.callCount(), 1);
});
