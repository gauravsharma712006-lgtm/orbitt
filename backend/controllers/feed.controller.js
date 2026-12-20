const { Types } = require("mongoose");
const { GetObjectCommand } = require("@aws-sdk/client-s3");
const { getSignedUrl } = require("@aws-sdk/s3-request-presigner");
const s3 = require("../config/s3");
const Post = require("../models/post.model");

function olderThan(cursor) {
    if (cursor === undefined) return {};
    if (typeof cursor !== "string" || !/^\d{1,15}\.[a-f0-9]{24}$/i.test(cursor)) return null;

    // Aggregation needs native BSON types, not the strings from the URL.
    const [timestamp, id] = cursor.split(".");
    const createdAt = new Date(Number(timestamp));
    return {
        $or: [
            { createdAt: { $lt: createdAt } },
            { createdAt, _id: { $lt: new Types.ObjectId(id) } }
        ]
    };
}

async function imageUrl(key) {
    if (!key) return null;
    const command = new GetObjectCommand({ Bucket: process.env.AWS_S3_BUCKET, Key: key });
    return getSignedUrl(s3, command, { expiresIn: 900 });
}

async function getFeed(req, res) {
    res.set("Cache-Control", "private, no-store");
    const { cursor, limit = "10" } = req.query;
    const filter = olderThan(cursor);
    if (!filter || typeof limit !== "string" || !/^[1-9]\d?$/.test(limit) || Number(limit) > 30) {
        return res.status(400).json({ error: "Use a valid cursor and a limit from 1 to 30." });
    }
    const size = Number(limit);
    const posts = await Post.aggregate([
        { $match: filter },
        { $sort: { createdAt: -1, _id: -1 } },
        { $limit: size + 1 },
        { $project: {
            author: 1, content: 1, image: 1, createdAt: 1,
            likesCount: { $size: "$likes" },
            commentsCount: { $size: "$comments" },
            isLiked: req.user ? { $in: [req.user._id, "$likes.user"] } : { $literal: false }
        } },
        { $lookup: {
            from: "users",
            localField: "author",
            foreignField: "_id",
            pipeline: [{ $project: { username: 1, profilePic: 1 } }],
            as: "author"
        } },
        { $unwind: { path: "$author", preserveNullAndEmptyArrays: true } }
    ]);

    // The extra row tells us whether another page exists.
    const hasMore = posts.length > size;
    if (hasMore) posts.pop();
    const last = posts.at(-1);
    const nextCursor = hasMore ? `${last.createdAt.getTime()}.${last._id}` : null;

    const results = await Promise.all(posts.map(async post => ({
        ...post,
        image: await imageUrl(post.image),
        author: post.author ? {
            ...post.author,
            profilePic: await imageUrl(post.author.profilePic)
        } : null
    })));
    res.json({ posts: results, nextCursor, hasMore });
}

module.exports = getFeed;
