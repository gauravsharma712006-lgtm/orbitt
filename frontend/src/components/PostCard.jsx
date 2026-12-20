import { useState } from "react";
import LikesDialog from "./LikesDialog.jsx";
import CommentThread from "./CommentThread.jsx";
import PostMenu from "./PostMenu.jsx";
import { Heart, MessageCircle } from "lucide-react";
import { postRequest } from "../api/posts.js";

export default function PostCard({ post, onChange, user, onDeleted }) {
    const [open, setOpen] = useState(false);
    const [failedImage, setFailedImage] = useState(null);
    const [busy, setBusy] = useState(false);
    const [optimistic, setOptimistic] = useState(null);
    const [animation, setAnimation] = useState(0);
    const [showLikes, setShowLikes] = useState(false);
    const [likeError, setLikeError] = useState("");
    const { isLiked, likesCount } = optimistic ?? post;
    const name = post.author?.username || "Deleted account";
    const path = "/" + post._id;

    async function like() {
        if (optimistic) return;
        if (!user) {
            window.location.hash = "login";
            return;
        }
        // Keep the confirmed post intact until the server accepts the change.
        setLikeError("");
        setAnimation(count => count + 1);
        setOptimistic({
            isLiked: !post.isLiked,
            likesCount: post.likesCount + (post.isLiked ? -1 : 1)
        });
        try {
            const method = post.isLiked ? "DELETE" : "PUT";
            const state = await postRequest(path + "/like", { method, signal: AbortSignal.timeout(15000) });
            onChange(post._id, state);
        } catch (err) {
            setLikeError(err.name === "Error" ? err.message : "Could not confirm the change. Refresh to check.");
        } finally {
            setOptimistic(null);
        }
    }

    return (
        <article className="panel">
            <div className="row">
                {post.author?.profilePic ? <img className="avatar" alt="" src={post.author.profilePic} /> :
                    <span className="avatar">{name[0].toUpperCase()}</span>}
                <div><strong>{name}</strong><small><time dateTime={post.createdAt}>{new Date(post.createdAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}</time></small></div>
                {user && user.id === post.author?._id &&
                    <PostMenu post={post} onDeleted={onDeleted} />}
            </div>
            {post.content && <p>{post.content}</p>}
            {post.image && (failedImage === post.image
                ? <p role="status">Image unavailable. Refresh the feed to try again.</p>
                : <img className="media" loading="lazy" src={post.image} alt={"Post by " + name} onError={() => setFailedImage(post.image)} />)}
            <div className="row reactions">
                <div className="like-controls">
                    <button className="heart" disabled={!!optimistic} aria-label={isLiked ? "Unlike" : "Like"} aria-pressed={isLiked} onClick={like}>
                        <Heart key={animation} className={animation ? "pulse" : ""} fill={isLiked ? "currentColor" : "none"} />
                    </button>
                    <button disabled={!!optimistic} aria-haspopup="dialog" onClick={() => setShowLikes(true)}>
                        {likesCount} {likesCount === 1 ? "like" : "likes"}
                    </button>
                </div>
                <button disabled={busy} aria-expanded={open} onClick={() => setOpen(!open)}><MessageCircle />{post.commentsCount} {post.commentsCount === 1 ? "comment" : "comments"}</button>
            </div>
            {likeError && <p role="alert">{likeError}</p>}
            {showLikes && <LikesDialog path={path} onClose={() => setShowLikes(false)} />}
            {open && <CommentThread postId={post._id} user={user} busy={busy}
                setBusy={setBusy} onChange={onChange} />}
        </article>
    );
}
