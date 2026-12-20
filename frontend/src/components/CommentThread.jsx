import { useEffect, useState } from "react";
import { Send, Trash2 } from "lucide-react";
import { postRequest } from "../api/posts.js";
import "../styles/comments.css";

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

export default function CommentThread({ postId, user, busy, setBusy, onChange }) {
    const [comments, setComments] = useState(null);
    const [draft, setDraft] = useState("");
    const [error, setError] = useState("");
    const [attempt, setAttempt] = useState(0);
    const [confirmId, setConfirmId] = useState(null);
    const path = "/" + postId + "/comments";

    useEffect(() => {
        const controller = new AbortController();
        async function load() {
            setError("");
            try {
                const data = await postRequest(path, { signal: controller.signal });
                if (controller.signal.aborted) return;
                setComments(data.comments);
                onChange(postId, { commentsCount: data.commentsCount });
            } catch {
                if (!controller.signal.aborted) setError("Could not load comments.");
            }
        }
        load();
        return () => controller.abort();
    }, [path, postId, attempt, onChange]);

    function display(next) {
        setComments(next);
        onChange(postId, { commentsCount: next.length });
    }

    async function submit(event) {
        event.preventDefault();
        const text = draft.trim();
        if (!text || busy) return;
        setConfirmId(null);
        setError("");
        setBusy(true);
        // Keep the previous array untouched so a failed request can restore it.
        display([...comments, { _id: "pending", username: user.username, text, pending: true }]);
        setDraft("");
        try {
            const { comment } = await postRequest(path, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ text }),
                signal: AbortSignal.timeout(15000)
            });
            display([...comments, comment]);
        } catch (err) {
            display(comments);
            setDraft(draft);
            setError(err.name === "Error" ? err.message : "Could not confirm delivery. Reopen the thread before retrying.");
        } finally {
            setBusy(false);
        }
    }

    async function remove(id) {
        if (busy) return;
        setBusy(true);
        setError("");
        try {
            await postRequest(path + "/" + id, { method: "DELETE", signal: AbortSignal.timeout(15000) });
            display(comments.filter(comment => comment._id !== id));
            setConfirmId(null);
        } catch (err) {
            setError(err.name === "Error" ? err.message : "Could not confirm deletion. Reopen the thread to check.");
        } finally {
            setBusy(false);
        }
    }

    if (!comments) return error
        ? <div role="alert">{error} <button onClick={() => setAttempt(attempt + 1)}>Retry</button></div>
        : <small role="status">Loading comments…</small>;

    return (
        <section className="thread" aria-label="Comments">
            {!comments.length && <small>Be the first to comment.</small>}
            <ul>
                {comments.map(comment => (
                    <li key={comment._id}>
                        <span className="avatar" aria-hidden="true">{comment.username[0].toUpperCase()}</span>
                        <div className="bubble">
                            <div className="comment-meta">
                                <strong>@{comment.username}</strong>
                                {comment.pending ? <small role="status">Sending…</small> :
                                    <time dateTime={comment.createdAt}>{dateFormat.format(new Date(comment.createdAt))}</time>}
                                {user && user.id === comment.user && !comment.pending &&
                                    <button disabled={busy} aria-label="Delete comment" onClick={() => setConfirmId(comment._id)}><Trash2 /></button>}
                            </div>
                            <p>{comment.text}</p>
                            {confirmId === comment._id && <div className="row confirm">
                                Delete this comment?
                                <button disabled={busy} onClick={() => setConfirmId(null)}>Cancel</button>
                                <button disabled={busy} onClick={() => remove(comment._id)}>Delete</button>
                            </div>}
                        </div>
                    </li>
                ))}
            </ul>
            {error && <div role="alert">{error}</div>}
            {user ? <form className="row" onSubmit={submit}>
                <input name="comment" aria-label="Comment" placeholder="Write a comment…" maxLength={500}
                    readOnly={busy} value={draft} onChange={event => setDraft(event.target.value)} />
                {draft.length >= 450 && <small>{draft.length}/500</small>}
                <button className="primary" aria-label="Send comment" disabled={busy || !draft.trim()}><Send /></button>
            </form> : <a href="#login">Log in to comment</a>}
        </section>
    );
}
