const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");
const User = require("../models/user.model");

async function signup(req, res) {
    const { username, email, password } = req.body || {};

    if (![username, email, password].every(value => typeof value === "string" && value.trim())) {
        return res.status(400).json({ error: "Username, email and password are required." });
    }

    // Preserve spaces in the password. bcrypt limits input by bytes.
    if (Array.from(password).length < 8 || Buffer.byteLength(password) > 72) {
        return res.status(400).json({ error: "Use at least 8 characters and at most 72 UTF-8 bytes." });
    }

    try {
        const user = new User({ username, email, password });
        await user.validate();
        user.password = await bcrypt.hash(password, 12);
        await user.save();

        return res.status(201).json({
            message: "Account created. Please log in.",
            user: { id: user.id, username: user.username }
        });
    } catch (error) {
        if (error.name === "ValidationError") {
            return res.status(400).json({ error: "Check your username and email address." });
        }
        if (error.code === 11000) {
            return res.status(409).json({ error: "Username or email already in use." });
        }
        throw error;
    }
}

const sessionSeconds = 60 * 60;
const cookieOptions = {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/api"
};

function publicUser(user) {
    return { id: user.id, username: user.username, profilePic: user.profilePic };
}

async function login(req, res) {
    const { email, password } = req.body || {};
    if (typeof email !== "string" || !email.trim() ||
        typeof password !== "string" || !password || Buffer.byteLength(password) > 72) {
        return res.status(400).json({ error: "Enter a valid email and password." });
    }

    const user = await User.findOne({ email: email.trim().toLowerCase() }).select("+password");
    if (!user || !(await bcrypt.compare(password, user.password))) {
        return res.status(401).json({ error: "Incorrect email or password." });
    }

    const token = jwt.sign({ sub: user.id }, process.env.JWT_SECRET, {
        algorithm: "HS256",
        expiresIn: sessionSeconds
    });
    // JWT expiry uses seconds. Express cookie maxAge uses milliseconds.
    res.cookie("session", token, { ...cookieOptions, maxAge: sessionSeconds * 1000 });
    res.json({ user: publicUser(user) });
}

function me(req, res) {
    res.json({ user: publicUser(req.user) });
}

function logout(req, res) {
    res.clearCookie("session", cookieOptions);
    res.sendStatus(204);
}

module.exports = { signup, login, logout, me };
