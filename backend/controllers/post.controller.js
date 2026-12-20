const { DeleteObjectCommand } = require("@aws-sdk/client-s3");
const s3 = require("../config/s3");
const Post = require("../models/post.model");
const { isObjectIdOrHexString } = require("mongoose");

async function removeUpload(file) {
    try {
        await s3.send(new DeleteObjectCommand({ Bucket: file.bucket, Key: file.key }));
    } catch {
        console.error("Could not clean up post image:", file.key);
    }
}

async function createPost(req, res) {
    const { content = "" } = req.body || {};
    const image = req.file?.key || "";
    let post;

    try {
        if (typeof content !== "string") {
            if (req.file) await removeUpload(req.file);
            return res.status(400).json({ error: "Post content must be text." });
        }
        post = new Post({ author: req.user._id, content, image });
        await post.save();
    } catch (error) {
        // Multer has already finished uploading by the time validation runs.
        if (req.file) await removeUpload(req.file);
        if (error.name === "ValidationError") {
            return res.status(400).json({ error: "Add text or an image. Text can be up to 2,000 characters." });
        }
        throw error;
    }

    res.status(201).json({ post });
}

async function deletePost(req, res) {
    const { id } = req.params;
    if (!isObjectIdOrHexString(id)) return res.status(400).json({ error: "Invalid post ID." });

    const post = await Post.findById(id).select("author image").lean();
    if (!post) return res.status(404).json({ error: "Post not found." });
    if (!post.author.equals(req.user._id)) {
        return res.status(403).json({ error: "You can delete only your own posts." });
    }

    // Keep the stored key available for retry if S3 fails.
    if (post.image) {
        try {
            await s3.send(new DeleteObjectCommand({
                Bucket: process.env.AWS_S3_BUCKET,
                Key: post.image
            }));
        } catch {
            return res.status(502).json({ error: "Image cleanup failed. Please retry deletion." });
        }
    }

    const result = await Post.deleteOne({ _id: id, author: req.user._id });
    if (!result.deletedCount) return res.status(404).json({ error: "Post not found." });
    res.sendStatus(204);
}

module.exports = { createPost, deletePost };
