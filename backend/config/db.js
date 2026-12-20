const mongoose = require("mongoose");

async function connectDB() {
    if (!process.env.MONGODB_URI) {
        throw new Error("Set MONGODB_URI in backend/.env or the server environment.");
    }

    await mongoose.connect(process.env.MONGODB_URI, {
        serverSelectionTimeoutMS: 10000
    });
}

module.exports = connectDB;
