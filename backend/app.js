const express = require("express");
const cookieParser = require("cookie-parser");
const helmet = require("helmet");
const { rateLimit } = require("express-rate-limit");
const authRoutes = require("./routes/auth.routes");
const postRoutes = require("./routes/post.routes");

const app = express();
// Render terminates HTTPS at its reverse proxy. Local requests need no proxy trust.
if (process.env.RENDER === "true") app.set("trust proxy", 1);
app.use(helmet());
app.use("/api", (req, res, next) => {
    res.set("Cache-Control", "no-store");
    if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();
    const site = req.get("Sec-Fetch-Site");
    if (site && site !== "same-origin" && site !== "none") {
        return res.status(403).json({ error: "Submit changes from the app." });
    }
    // A browser form can submit multipart data across origins without a preflight.
    if (req.is("multipart/form-data") && req.get("X-Orbitt-Request") !== "1") {
        return res.status(403).json({ error: "Use the app to upload files." });
    }
    next();
});
app.use(["/api/auth/login", "/api/auth/signup"], rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 20,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: { error: "Too many account requests. Please try again later." }
}));
app.use(express.json({ limit: "32kb" }));
app.use(cookieParser());
app.use("/api/auth", (req, res, next) => {
    if (req.method === "POST" && !req.is("application/json")) {
        return res.status(415).json({ error: "Send a JSON request body." });
    }
    next();
});
app.use("/api/auth", authRoutes);
app.use("/api/posts", postRoutes);

app.get("/api/health", (req, res) => {
    res.json({ status: "ok" });
});

app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    if (error.type === "entity.parse.failed") {
        return res.status(400).json({ error: "Invalid JSON." });
    }
    const status = Number.isInteger(error.status) && error.status >= 400 && error.status <= 599
        ? error.status : 500;
    res.status(status).json({ error: "Could not process request." });
});



module.exports = app;
