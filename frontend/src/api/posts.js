export async function postRequest(path, options = {}) {
    const response = await fetch("/api/posts" + path, options);
    if (response.status === 204) return;
    const data = await response.json().catch(() => null);
    if (!response.ok || !data) throw new Error(data?.error || "Posts unavailable. Please try again.");
    return data;
}

export function getFeed(cursor, signal) {
    const params = new URLSearchParams({ limit: "10" });
    if (cursor) params.set("cursor", cursor);
    return postRequest("?" + params, { signal });
}
