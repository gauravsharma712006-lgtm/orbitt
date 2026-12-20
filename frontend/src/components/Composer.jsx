import { useEffect, useRef, useState } from "react";
import { ImagePlus, Send, X, CircleCheck } from "lucide-react";

export default function Composer({ username, onPublish }) {
    const [text, setText] = useState("");
    const [photo, setPhoto] = useState(null);
    const [error, setError] = useState("");
    const [status, setStatus] = useState("");
    const fileInput = useRef(null);
    const busy = status === "checking" || status === "posting";

    // Release the old browser preview after replacement, removal or unmount.
    useEffect(() => {
        if (photo) return () => URL.revokeObjectURL(photo.url);
    }, [photo]);

    async function chooseImage(event) {
        const file = event.target.files[0];
        event.target.value = "";
        if (!file) return;
        setStatus("");
        if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) ||
            !file.size || file.size > 5 * 1024 * 1024) {
            setError("Choose a non-empty JPEG, PNG or WebP up to 5 MiB.");
            return;
        }
        setStatus("checking");
        setError("");
        const url = URL.createObjectURL(file);
        try {
            const preview = new Image();
            preview.src = url;
            await preview.decode();
            setPhoto({ file, url });
        } catch {
            URL.revokeObjectURL(url);
            setError("This image could not be opened. Try another file.");
        } finally {
            setStatus("");
        }
    }

    async function submit(event) {
        event.preventDefault();
        if (busy || (!text.trim() && !photo)) return;
        setStatus("posting");
        setError("");
        try {
            await onPublish(text.trim(), photo?.file);
            setText("");
            setPhoto(null);
            setStatus("published");
        } catch (err) {
            setStatus("");
            setError(err instanceof TypeError ? "Connection lost. Check the feed before retrying." : err.message);
        }
    }

    function removePhoto() {
        setPhoto(null);
        setError("");
    }

    return (
        <form className="panel composer" onSubmit={submit}>
            <div className="row">
                <span className="avatar">{username[0].toUpperCase()}</span>
                <textarea disabled={busy} id="draft" aria-label="Post text" placeholder="What’s on your mind?"
                    maxLength={2000} value={text} onChange={event => {
                        setText(event.target.value);
                        setStatus("");
                        setError("");
                    }} />
            </div>
            {photo && <div className="preview">
                <img src={photo.url} alt="Selected image" />
                <button disabled={busy} type="button" aria-label="Remove image" onClick={removePhoto}><X /></button>
            </div>}
            {error && <p role="alert">{error}</p>}
            <div className="row actions">
                <input hidden ref={fileInput} type="file" accept="image/png,image/jpeg,image/webp" onChange={chooseImage} />
                <button disabled={busy} type="button" onClick={() => fileInput.current.click()}>
                    <ImagePlus />{photo ? "Replace" : "Photo"}
                </button>
                <small>{text.length}/2000</small>
                <button className="primary" disabled={busy || (!text.trim() && !photo)}>
                    <Send />{status === "posting" ? "Posting…" : "Post"}
                </button>
            </div>
            <div role="status" className="publish-status">
                {status === "checking" && "Checking image…"}
                {status === "posting" && (photo ? "Uploading and publishing…" : "Publishing…")}
                {status === "published" && <><CircleCheck />Post published.</>}
            </div>
        </form>
    );
}
