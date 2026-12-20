const { Types, isObjectIdOrHexString } = require("mongoose");
const Post = require("../models/post.model");

async function likePost(req, res) {
    if (!isObjectIdOrHexString(req.params.id)) {
        return res.status(400).json({ error: "Invalid post ID." });
    }
    const { _id, username } = req.user;
    // The condition and insertion must be part of the same write.
    await Post.updateOne(
        { _id: req.params.id, "likes.user": { $ne: _id } },
        { $push: { likes: { user: _id, username } } },
        { runValidators: true }
    );
    return sendLikeState(req, res);
}

async function unlikePost(req, res) {
    if (!isObjectIdOrHexString(req.params.id)) {
        return res.status(400).json({ error: "Invalid post ID." });
    }
    const user = req.user._id;
    await Post.updateOne(
        { _id: req.params.id, "likes.user": user },
        { $pull: { likes: { user } } }
    );
    return sendLikeState(req, res);
}

// A skipped update can mean either a retry or a missing post.
async function sendLikeState(req, res) {
    const [state] = await Post.aggregate([
        { $match: { _id: new Types.ObjectId(req.params.id) } },
        { $project: {
            _id: 0,
            likesCount: { $size: "$likes" },
            isLiked: { $in: [req.user._id, "$likes.user"] }
        } }
    ]);
    if (!state) return res.status(404).json({ error: "Post not found." });
    res.json(state);
}

async function getLikes(req, res) {
    const { id } = req.params;
    if (!isObjectIdOrHexString(id)) return res.status(400).json({ error: "Invalid post ID." });

    const post = await Post.findById(id).select("likes.username -_id").lean();
    if (!post) return res.status(404).json({ error: "Post not found." });

    const usernames = post.likes.map(like => like.username);
    res.json({ usernames, likesCount: usernames.length });
}

module.exports = { likePost, unlikePost, getLikes };
