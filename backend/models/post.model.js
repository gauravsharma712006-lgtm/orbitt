const mongoose = require("mongoose");
const { Schema } = mongoose;

const likeSchema = new Schema({
    user: { type: Schema.Types.ObjectId, ref: "User", required: true },
    username: { type: String, required: true }
}, { _id: false });

const commentSchema = new Schema({
    user: { type: Schema.Types.ObjectId, ref: "User", required: true },
    username: { type: String, required: true },
    text: { type: String, required: true, trim: true, maxlength: 500 }
}, { timestamps: true });

const postSchema = new Schema({
    author: { type: Schema.Types.ObjectId, ref: "User", required: true },
    content: { type: String, trim: true, maxlength: 2000, default: "" },
    image: { type: String, trim: true, default: "" },
    likes: [likeSchema],
    comments: [commentSchema]
}, { timestamps: true });

postSchema.pre("validate", function () {
    if (!this.content && !this.image) {
        this.invalidate("content", "Add text or an image before posting.");
    }
});

// Break timestamp ties when loading the next page of posts.
postSchema.index({ createdAt: -1, _id: -1 });

module.exports = mongoose.model("Post", postSchema);
