const test = require("node:test");
const assert = require("node:assert/strict");
const User = require("../models/user.model");
const Post = require("../models/post.model");

const author = new User()._id;

test("normalize usernames and email addresses", async () => {
    const user = new User({
        username: " Sam ", email: " SAM@example.com ", password: "test-hash"
    });
    await user.validate();
    assert.equal(user.username, "sam");
    assert.equal(user.email, "sam@example.com");
});

test("reject invalid email addresses", async () => {
    const user = new User({ username: "sam", email: "bad", password: "test-hash" });
    await assert.rejects(user.validate(), /email/);
});

test("allow text, an image, or both", async () => {
    const content = "Hello";
    const image = "posts/photo.jpg";
    for (const fields of [{ content }, { image }, { content, image }]) {
        await new Post({ author, ...fields }).validate();
    }
});

test("reject empty and oversized posts", async () => {
    await assert.rejects(new Post({ author, content: "  ", image: " " }).validate(), /Add text/);
    await assert.rejects(new Post({ author, content: "x".repeat(2001) }).validate(), /content/);
});

test("embed likes and give each comment its own ID", async () => {
    const like = { user: author, username: "sam" };
    const post = new Post({
        author, content: "Hello", likes: [like], comments: [{ ...like, text: "Hi" }]
    });
    await post.validate();
    assert.equal(post.likes[0]._id, undefined);
    assert.ok(post.comments[0]._id);
    post.comments[0].text = "  ";
    await assert.rejects(post.validate(), /comments\.0\.text/);
});
