import { useEffect, useState } from "react";
import { Sun, Moon } from "lucide-react";
import AuthPage from "./pages/AuthPage.jsx";
import Feed from "./Feed.jsx";
import { restoreSession, logoutUser } from "./api/auth.js";

export default function App() {
    const [user, setUser] = useState(null);
    const [checking, setChecking] = useState(true);
    const [page, setPage] = useState(window.location.hash);
    const [registeredEmail, setRegisteredEmail] = useState("");
    const [error, setError] = useState("");
    const [light, setLight] = useState(() => localStorage.getItem("theme") === "light");

    useEffect(() => {
        function navigate() {
            setPage(window.location.hash);
            if (window.location.hash !== "#login") setRegisteredEmail("");
            window.scrollTo(0, 0);
        }
        window.addEventListener("hashchange", navigate);
        return () => window.removeEventListener("hashchange", navigate);
    }, []);

    useEffect(() => {
        let active = true;
        async function checkSession() {
            try {
                const account = await restoreSession();
                if (active) setUser(account);
            } catch {
                if (active) setError("Could not check your session. Refresh to try again.");
            } finally {
                if (active) setChecking(false);
            }
        }
        checkSession();
        return () => { active = false; };
    }, []);

    function handleSignup(email) {
        setRegisteredEmail(email);
        window.location.hash = "login";
    }

    function handleLogin(account) {
        setUser(account);
        setError("");
        setRegisteredEmail("");
        window.location.hash = "feed";
    }

    async function handleLogout() {
        try {
            await logoutUser();
            setUser(null);
            setError("");
            window.location.hash = "feed";
        } catch {
            setError("Logout failed. Please try again.");
        }
    }

    function toggleTheme() {
        localStorage.setItem("theme", light ? "dark" : "light");
        setLight(!light);
    }

    const themeButton = (
        <button className="theme" aria-label="Toggle light and dark mode" onClick={toggleTheme}>
            {light ? <Moon /> : <Sun />}
        </button>
    );
    const controls = <>
        {user ? <button className="account" onClick={handleLogout}>Log out</button>
            : <a className="account" href="#login">Log in</a>}
        {themeButton}
    </>;
    const showAuth = !user && (page === "#signup" || page === "#login");

    return (
        <div className="app" data-theme={light ? "light" : "dark"}>
            <a className="skip" href="#main-content" onClick={event => {
                event.preventDefault();
                document.querySelector("main")?.focus();
            }}>Skip to content</a>
            {error && <div role="alert" className="wrap notice">{error}</div>}
            {checking ? <main className="auth" role="status">Checking session…</main> :
                showAuth ? <>
                    <header><div className="wrap bar auth-bar">
                        <button className="brand" onClick={() => window.location.hash = "feed"}>
                            <img src="/orbit.svg" alt="" />Orbitt
                        </button>
                        {themeButton}
                    </div></header>
                    <AuthPage key={page} signup={page === "#signup"} onSignup={handleSignup}
                        onLogin={handleLogin} registeredEmail={registeredEmail} />
                </> : <Feed key={user?.id || "guest"} user={user} accountControls={controls} />}
        </div>
    );
}
