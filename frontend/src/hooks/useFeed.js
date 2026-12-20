import { useCallback, useEffect, useRef, useState } from "react";
import { getFeed } from "../api/posts.js";

export default function useFeed() {
    const [posts, setPosts] = useState([]);
    const [request, setRequest] = useState({ cursor: null });
    const [nextCursor, setNextCursor] = useState(null);
    const [error, setError] = useState("");
    const sentinel = useRef(null);
    const removed = useRef(new Set());

    useEffect(() => {
        if (!request) return;
        const controller = new AbortController();

        async function loadPage() {
            try {
                const page = await getFeed(request.cursor, controller.signal);
                if (controller.signal.aborted) return;
                setPosts(current => {
                    // A refresh started before deletion may still include the old card.
                    const incoming = page.posts.filter(post => !removed.current.has(post._id));
                    if (!request.cursor) return incoming;
                    const seen = new Set(current.map(post => post._id));
                    return [...current, ...incoming.filter(post => !seen.has(post._id))];
                });
                setNextCursor(page.hasMore ? page.nextCursor : null);
                setError("");
            } catch (err) {
                if (!controller.signal.aborted) setError(err.message);
            } finally {
                if (!controller.signal.aborted) setRequest(null);
            }
        }

        loadPage();
        return () => controller.abort();
    }, [request]);

    useEffect(() => {
        if (request || error || !nextCursor || !sentinel.current || !window.IntersectionObserver) return;
        const observer = new IntersectionObserver(([entry]) => {
            if (entry.isIntersecting) {
                observer.disconnect();
                setRequest({ cursor: nextCursor });
            }
        }, { rootMargin: "0px 0px 300px" });
        observer.observe(sentinel.current);
        return () => observer.disconnect();
    }, [request, error, nextCursor]);

    function refresh() {
        setNextCursor(null);
        setError("");
        setRequest({ cursor: null });
    }

    function loadMore() {
        setError("");
        setRequest({ cursor: nextCursor });
    }

    const updatePost = useCallback((id, changes) => {
        setPosts(current => current.map(post => post._id === id ? { ...post, ...changes } : post));
    }, []);

    function removePost(id) {
        removed.current.add(id);
        setPosts(current => current.filter(post => post._id !== id));
    }

    return { posts, updatePost, removePost, refresh, loadMore, sentinel, loading: !!request, error, hasMore: !!nextCursor };
}
