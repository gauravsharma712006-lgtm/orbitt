const mongoose = require("mongoose");

const userSchema = new mongoose.Schema({
    username: {
        type: String,
        required: true,
        unique: true,
        trim: true,
        lowercase: true,
        immutable: true,
        maxlength: 32
    },
    email: {
        type: String,
        required: true,
        unique: true,
        trim: true,
        lowercase: true,
        maxlength: 254,
        match: /^[^\s@]+@[^\s@]+\.[^\s@]+$/
    },
    // The signup handler must hash the password before saving.
    password: { type: String, required: true, select: false },
    profilePic: { type: String, default: "" }
}, { timestamps: true });

module.exports = mongoose.model("User", userSchema);
