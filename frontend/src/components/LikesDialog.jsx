import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { postRequest } from "../api/posts.js";

export default function LikesDialog({ path, onClose }) {
    const dialog = useRef(null);
    const [names, setNames] = useState(null);
    const [error, setError] = useState("");
    const [attempt, setAttempt] = useState(0);

    useEffect(() => {
        dialog.current.showModal();
    }, []);

    useEffect(() => {
        const controller = new AbortController();
        async function loadLikes() {
            setError("");
            try {
                const data = await postRequest(path + "/likes", { signal: controller.signal });
                setNames(data.usernames);
            } catch {
                if (!controller.signal.aborted) setError("Could not load likes.");
            }
        }
        loadLikes();
        return () => controller.abort();
    }, [path, attempt]);

    return (
        <dialog className="likes-dialog" aria-label="Likes" ref={dialog} onClose={onClose}>
            <div className="row title">
                <h2>Likes{names && " · " + names.length}</h2>
                <button aria-label="Close likes" onClick={() => dialog.current.close()}><X /></button>
            </div>
            {error ? <div role="alert">{error} <button onClick={() => setAttempt(attempt + 1)}>Retry</button></div>
                : !names ? <p role="status">Loading likes…</p>
                : !names.length ? <p>No likes yet.</p>
                : <ul>{names.map(name => <li className="row" key={name}>
                    <span className="avatar" aria-hidden="true">{name[0].toUpperCase()}</span>
                    <strong>@{name}</strong>
                </li>)}</ul>}
        </dialog>
    );
}
