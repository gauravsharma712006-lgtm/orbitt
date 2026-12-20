import { useEffect, useRef, useState } from "react";
import { Ellipsis, Trash2 } from "lucide-react";
import { postRequest } from "../api/posts.js";
import "../styles/postMenu.css";

export default function PostMenu({ post, onDeleted }) {
    const [open, setOpen] = useState(false);
    const [pending, setPending] = useState(false);
    const [error, setError] = useState("");
    const menu = useRef(null);
    const trigger = useRef(null);
    const dialog = useRef(null);

    useEffect(() => {
        if (!open) return;
        function outside(event) {
            if (!menu.current?.contains(event.target)) setOpen(false);
        }
        document.addEventListener("pointerdown", outside);
        return () => document.removeEventListener("pointerdown", outside);
    }, [open]);

    function confirmDelete() {
        setOpen(false);
        setError("");
        dialog.current.showModal();
    }

    async function deletePost() {
        if (pending) return;
        setPending(true);
        setError("");
        try {
            await postRequest("/" + post._id, { method: "DELETE", signal: AbortSignal.timeout(20000) });
            onDeleted(post._id);
        } catch (err) {
            setError(err.name === "Error" ? err.message : "Could not confirm deletion. Refresh the feed to check.");
            setPending(false);
        }
    }

    return (
        <div className="post-menu" ref={menu} onKeyDown={event => {
            if (open && event.key === "Escape") {
                setOpen(false);
                trigger.current.focus();
            }
        }}>
            <button ref={trigger} aria-label="Post options" aria-expanded={open} onClick={() => setOpen(!open)}>
                <Ellipsis />
            </button>
            {open && <button className="delete-option" onClick={confirmDelete}>
                <Trash2 />Delete post
            </button>}
            <dialog className="delete-dialog" ref={dialog} aria-labelledby={"delete-" + post._id}
                onCancel={event => { if (pending) event.preventDefault(); }}
                onClose={() => trigger.current?.focus()}>
                <h2 id={"delete-" + post._id}>Delete this post?</h2>
                <p>This permanently removes the post{post.image ? ", its image," : ""} and all its likes and comments.</p>
                {error && <p role="alert">{error}</p>}
                <div className="row">
                    <button disabled={pending} onClick={() => dialog.current.close()}>Cancel</button>
                    <button disabled={pending} className="primary" onClick={deletePost}>
                        {pending ? "Deleting…" : "Delete post"}
                    </button>
                </div>
            </dialog>
        </div>
    );
}
