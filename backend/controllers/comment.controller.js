const { isObjectIdOrHexString } = require("mongoose");
const Post = require("../models/post.model");

async function addComment(req, res) {
    const { id } = req.params;
    if (!isObjectIdOrHexString(id)) return res.status(400).json({ error: "Invalid post ID." });
    if (!req.is("application/json")) return res.status(415).json({ error: "Send JSON." });

    const text = req.body?.text;
    if (typeof text !== "string" || !text.trim() || text.trim().length > 500) {
        return res.status(400).json({ error: "Enter a comment of 1 to 500 characters." });
    }

    const comment = { user: req.user._id, username: req.user.username, text: text.trim() };
    const post = await Post.findByIdAndUpdate(
        id,
        { $push: { comments: comment } },
        { returnDocument: "after", runValidators: true, projection: { comments: { $slice: -1 }, _id: 1 } }
    ).lean();
    if (!post) return res.status(404).json({ error: "Post not found." });
    res.status(201).json({ comment: post.comments[0] });
}

async function getComments(req, res) {
    const { id } = req.params;
    if (!isObjectIdOrHexString(id)) return res.status(400).json({ error: "Invalid post ID." });
    const post = await Post.findById(id).select("comments -_id").lean();
    if (!post) return res.status(404).json({ error: "Post not found." });
    res.json({ comments: post.comments, commentsCount: post.comments.length });
}

async function deleteComment(req, res) {
    const { id, commentId } = req.params;
    if (!isObjectIdOrHexString(id) || !isObjectIdOrHexString(commentId)) {
        return res.status(400).json({ error: "Invalid post or comment ID." });
    }

    // Both values must match the same comment, even if the caller wrote another one.
    const ownedComment = { _id: commentId, user: req.user._id };
    const result = await Post.updateOne(
        { _id: id, comments: { $elemMatch: ownedComment } },
        { $pull: { comments: ownedComment } }
    );
    if (result.modifiedCount) return res.sendStatus(204);

    const exists = await Post.exists({ _id: id, "comments._id": commentId });
    if (!exists) return res.status(404).json({ error: "Comment not found." });
    res.status(403).json({ error: "You can delete only your own comments." });
}

module.exports = { addComment, getComments, deleteComment };
