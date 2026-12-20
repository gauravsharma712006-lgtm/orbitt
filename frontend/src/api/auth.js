async function request(path, body) {
    const response = await fetch("/api/auth/" + path, {
        method: body ? "POST" : "GET",
        headers: body ? { "Content-Type": "application/json" } : {},
        body: JSON.stringify(body),
        credentials: "same-origin"
    });
    if (path === "me" && response.status === 401) return null;
    if (response.status === 204) return;
    const data = await response.json().catch(() => null);
    if (!response.ok || !data) throw new Error(data?.error || "Account service unavailable. Try again.");
    return data;
}

export function registerUser(details) {
    return request("signup", details);
}

export async function loginUser(credentials) {
    const data = await request("login", credentials);
    return data.user;
}

export async function restoreSession() {
    const data = await request("me");
    return data?.user ?? null;
}

export function logoutUser() {
    return request("logout", {});
}
