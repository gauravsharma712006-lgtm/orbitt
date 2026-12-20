const express = require("express");
const { rateLimit } = require("express-rate-limit");
const protect = require("../middleware/auth.middleware");
const uploadPostImage = require("../config/multerConfig");
const { createPost, deletePost } = require("../controllers/post.controller");
const getFeed = require("../controllers/feed.controller");
const { likePost, unlikePost, getLikes } = require("../controllers/like.controller");
const { addComment, getComments, deleteComment } = require("../controllers/comment.controller");

const router = express.Router();

function checkPostRequest(req, res, next) {
    if (!req.is("application/json", "multipart/form-data")) {
        return res.status(415).json({ error: "Send JSON or multipart form data." });
    }
    next();
}

router.get("/", protect.optional, getFeed);
const publishingLimit = rateLimit({
    windowMs: 10 * 60 * 1000,
    limit: 20,
    keyGenerator: req => req.user._id.toString(),
    message: { error: "Posting limit reached. Try again in a few minutes." }
});
router.post("/", protect, publishingLimit, checkPostRequest, uploadPostImage, createPost);
router.delete("/:id", protect, deletePost);
router.put("/:id/like", protect, likePost);
router.delete("/:id/like", protect, unlikePost);
router.get("/:id/likes", getLikes);
router.get("/:id/comments", getComments);
router.post("/:id/comments", protect, checkPostRequest, addComment);
router.delete("/:id/comments/:commentId", protect, deleteComment);

module.exports = router;
