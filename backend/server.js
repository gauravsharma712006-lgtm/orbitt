const app = require("./app");
const connectDB = require("./config/db");
const User = require("./models/user.model");
const Post = require("./models/post.model");
const mongoose = require("mongoose");

async function startServer() {
    const port = process.env.PORT || 5000;
    const required = ["MONGODB_URI"];
    if (process.env.RENDER === "true" && process.env.NODE_ENV !== "production") {
        throw new Error("Set NODE_ENV=production on Render for secure cookies.");
    }
    if (process.env.NODE_ENV === "production") required.push("AWS_REGION", "AWS_S3_BUCKET");
    const missing = required.filter(key => !process.env[key]?.trim());
    if (missing.length) throw new Error("Set backend environment variables: " + missing.join(", "));
    if (!process.env.JWT_SECRET || process.env.JWT_SECRET.trim().length < 32) {
        throw new Error("Set JWT_SECRET to a random secret of at least 32 characters.");
    }
    await connectDB();
    // Wait for unique indexes before accepting signups.
    await Promise.all([User.init(), Post.init()]);
    console.log("MongoDB connected");

    app.listen(port, () => {
        console.log("API listening on port", port);
    });
}

startServer().catch((error) => {
    // Avoid printing connection strings from driver errors.
    console.error(error.message.startsWith("Set ") ? error.message :
        "Startup failed. Check MongoDB configuration and network access. " + error.name);
    mongoose.disconnect();
    process.exitCode = 1;
});
