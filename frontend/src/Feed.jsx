import { useState } from "react";
import { House, Heart, UserRound, Search, Plus, RefreshCw } from "lucide-react";
import Composer from "./components/Composer.jsx";
import PostCard from "./components/PostCard.jsx";
import useFeed from "./hooks/useFeed.js";
import { postRequest } from "./api/posts.js";
const views = [["Feed", House], ["Liked", Heart], ["My posts", UserRound]];

export default function Feed({ user, accountControls }) {
    const { posts, updatePost, removePost, refresh, loadMore, sentinel, loading, error, hasMore } = useFeed();
    const [view, setView] = useState("Feed");
    const [sort, setSort] = useState("Latest");
    const [search, setSearch] = useState("");
    function changeView(next) {
        if (!user && next !== "Feed") return window.location.hash = "login";
        setSearch("");
        setView(next);
        window.scrollTo(0, 0);
    }

    async function publish(text, file) {
        const body = new FormData();
        if (text) body.append("content", text);
        if (file) body.append("image", file);
        await postRequest("", { method: "POST", body, headers: { "X-Orbitt-Request": "1" } });
        setSort("Latest");
        changeView("Feed");
        refresh();
    }

    const visible = posts.filter(post => {
        if (view === "Liked" && !post.isLiked) return false;
        if (view === "My posts" && post.author?._id !== user?.id) return false;
        return ((post.author?.username || "") + " " + post.content).toLowerCase().includes(search.trim().toLowerCase());
    });
    if (sort === "Most liked") visible.sort((a, b) => b.likesCount - a.likesCount);
    if (sort === "Most commented") visible.sort((a, b) => b.commentsCount - a.commentsCount);

    return (
        <>
            <header><div className="wrap bar">
                <button className="brand" onClick={() => changeView("Feed")}><img src="/orbit.svg" alt="" />Orbitt</button>
                <label className="search"><Search /><input type="search" placeholder="Search loaded posts" aria-label="Search loaded posts by text or username" value={search} onChange={e => setSearch(e.target.value)} /></label>
                {accountControls}
            </div></header>
            <div className="wrap layout">
                <aside>
                    {user && <div className="identity"><span className="avatar">{user.username[0].toUpperCase()}</span><div><strong>{user.username}</strong><small>Signed in</small></div></div>}
                    <nav aria-label="Feed views">{views.map(([label, Icon]) =>
                        <button key={label} aria-pressed={view === label} onClick={() => changeView(label)}><Icon />{label}</button>
                    )}
                    <button className="primary" onClick={() => { if (!user) { window.location.hash = "login"; return; } window.scrollTo(0, 0); document.getElementById("draft").focus(); }}><Plus />New post</button>
                    </nav>
                </aside>
                <main id="main-content" tabIndex={-1}>
                    <div className="row title"><h1>{view === "Feed" ? "Social" : view}</h1><button disabled={loading} onClick={refresh}><RefreshCw />Refresh</button></div>
                    {user ? <Composer username={user.username} onPublish={publish} /> : posts.length > 0 &&
                        <div className="panel login-prompt">Join the conversation <a href="#signup">Create account</a></div>}
                    {posts.length > 0 && <div className="filters">{["Latest", "Most liked", "Most commented"].map(label =>
                        <button key={label} aria-pressed={sort === label} onClick={() => setSort(label)}>{label}</button>
                    )}</div>}
                    {loading && !posts.length && <div className="panel skeleton" aria-hidden="true"><div /><div /><div /></div>}
                    {visible.map(post => <PostCard key={post._id} post={post} user={user} onChange={updatePost} onDeleted={removePost} />)}
                    {!visible.length && !loading && !error && <div className="panel empty">
                        {search.trim() ? <>
                            <h2>No matching posts</h2>
                            <button onClick={() => setSearch("")}>Clear search</button>
                        </> : view !== "Feed" ? <>
                            <h2>{view === "Liked" ? "No liked posts here yet" : "No posts of yours here yet"}</h2>
                            <button onClick={() => changeView("Feed")}>Back to feed</button>
                        </> : <>
                            <img src="/dusk.svg" alt="" />
                            <h2>Start the conversation</h2>
                            <p>Share a photo or write the first post.</p>
                            {user ? <button className="primary" onClick={() => document.getElementById("draft").focus()}>Write a post</button>
                                : <a href="#signup" className="primary">Create account</a>}
                        </>}
                    </div>}
                    <div className="feed-end" ref={sentinel}>
                        {loading ? <span role="status">Loading posts…</span> :
                            error ? <div role="alert">{error} <button onClick={loadMore}>Retry</button></div> :
                            hasMore ? <button onClick={loadMore}>Load more</button> :
                            visible.length > 0 && <span>You’re all caught up.</span>}
                    </div>
                </main>
            </div>
        </>
    );
}
