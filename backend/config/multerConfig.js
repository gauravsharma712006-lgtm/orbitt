const { randomUUID } = require("node:crypto");
const multer = require("multer");
const multerS3 = require("multer-s3");
const s3 = require("./s3");

const extensions = new Map([
    ["image/jpeg", "jpg"],
    ["image/png", "png"],
    ["image/webp", "webp"]
]);

function invalidImage() {
    return Object.assign(new Error("Choose a JPEG, PNG or WebP image."), { status: 415 });
}

function matchesHeader(bytes, type) {
    if (type === "image/jpeg") return bytes.toString("hex", 0, 3) === "ffd8ff";
    if (type === "image/png") return bytes.toString("hex", 0, 8) === "89504e470d0a1a0a";
    return bytes.toString("latin1", 0, 4) === "RIFF" && bytes.toString("latin1", 8, 12) === "WEBP";
}

// Peek at the signature, then return the bytes so S3 receives the full image.
function checkImage(req, file, done) {
    const stream = file.stream;
    function empty() {
        stream.off("readable", inspect);
        done(invalidImage());
    }
    function inspect() {
        const header = stream.read(12);
        if (!header) return stream.once("readable", inspect);
        stream.off("end", empty);
        if (header.length < 12 || !matchesHeader(header, file.mimetype)) {
            stream.resume();
            return done(invalidImage());
        }
        stream.unshift(header);
        done(null, file.mimetype);
    }
    stream.once("end", empty);
    inspect();
}

const storage = multerS3({
    s3,
    bucket(req, file, done) {
        if (!process.env.AWS_S3_BUCKET || !process.env.AWS_REGION) {
            return done(Object.assign(new Error("Upload storage unavailable."), { status: 503 }));
        }
        done(null, process.env.AWS_S3_BUCKET);
    },
    // Omit multer-s3's default ACL for buckets with ACLs disabled.
    acl: (req, file, done) => done(null, undefined),
    contentType: checkImage,
    key(req, file, done) {
        done(null, `posts/${randomUUID()}.${extensions.get(file.mimetype)}`);
    }
});

const upload = multer({
    storage,
    limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 1, fieldSize: 8192 },
    fileFilter(req, file, done) {
        if (!extensions.has(file.mimetype)) return done(invalidImage());
        done(null, true);
    }
}).single("image");

function uploadPostImage(req, res, next) {
    upload(req, res, error => {
        if (error instanceof multer.MulterError) {
            const status = error.code === "LIMIT_FILE_SIZE" ? 413 : 400;
            return res.status(status).json({ error: error.message });
        }
        if (error?.status === 415) return res.status(415).json({ error: error.message });
        next(error);
    });
}

module.exports = uploadPostImage;
