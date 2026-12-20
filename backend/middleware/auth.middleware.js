const jwt = require("jsonwebtoken");
const User = require("../models/user.model");

async function protect(req, res, next) {
    const token = req.cookies.session;
    if (!token) return res.status(401).json({ error: "Please log in." });

    let payload;
    try {
        payload = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ["HS256"] });
    } catch {
        return res.status(401).json({ error: "Invalid or expired session." });
    }

    if (typeof payload.sub !== "string" || !/^[a-f0-9]{24}$/i.test(payload.sub)) {
        return res.status(401).json({ error: "Invalid session." });
    }
    const user = await User.findById(payload.sub);
    if (!user) return res.status(401).json({ error: "Account no longer exists." });

    req.user = user;
    next();
}

// A missing or expired cookie should never block the public feed.
protect.optional = async function optionalUser(req, res, next) {
    const token = req.cookies.session;
    if (!token) return next();
    let payload;
    try {
        payload = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ["HS256"] });
    } catch {
        return next();
    }
    if (/^[a-f0-9]{24}$/i.test(payload.sub)) {
        req.user = await User.findById(payload.sub).select("_id");
    }
    next();
};

module.exports = protect;
