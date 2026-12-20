import { useState } from "react";
import { Eye, EyeOff, ArrowRight } from "lucide-react";
import { loginUser, registerUser } from "../api/auth.js";
import "../styles/auth.css";

export default function AuthPage({ signup, onLogin, onSignup, registeredEmail }) {
    const [error, setError] = useState("");
    const [pending, setPending] = useState(false);
    const [showPassword, setShowPassword] = useState(false);

    async function handleSubmit(event) {
        event.preventDefault();
        if (pending) return;
        const form = new FormData(event.currentTarget);
        const email = form.get("email").trim();
        const password = form.get("password");
        setError("");
        setPending(true);
        try {
            if (signup) {
                await registerUser({ username: form.get("username").trim(), email, password });
                onSignup(email);
            } else {
                onLogin(await loginUser({ email, password }));
            }
        } catch (err) {
            setError(err instanceof TypeError ? "Unable to reach the server. Try again." : err.message);
        } finally {
            setPending(false);
        }
    }

    return (
        <main id="main-content" tabIndex={-1} className="auth">
            <form className="panel" onSubmit={handleSubmit}>
                <img className="auth-art" src="/dusk.svg" alt="" />
                <h1>{signup ? "Create your account" : "Welcome back"}</h1>
                {!signup && registeredEmail
                    ? <p role="status">Account created. Log in to continue.</p>
                    : <p>{signup ? "Choose a username for your posts and comments." : "Log in to share a post or join a conversation."}</p>}
                {signup && <label>Username
                    <input name="username" maxLength={32} autoComplete="username" placeholder="Your public username" required />
                </label>}
                <label>Email
                    <input name="email" maxLength={254} type="email" autoComplete="email" defaultValue={signup ? "" : registeredEmail} placeholder="you@example.com" required />
                </label>
                <label htmlFor="password">Password</label>
                <div className="password">
                    <input id="password" name="password" type={showPassword ? "text" : "password"}
                        autoComplete={signup ? "new-password" : "current-password"} required
                        minLength={signup ? 8 : undefined} placeholder={signup ? "At least 8 characters" : "Your password"} />
                    <button type="button" aria-label={showPassword ? "Hide password" : "Show password"}
                        onClick={() => setShowPassword(!showPassword)}>{showPassword ? <EyeOff /> : <Eye />}</button>
                </div>
                {error && <p role="alert">{error}</p>}
                <button className="primary" disabled={pending}>
                    {pending ? "Please wait…" : signup ? "Create account" : "Log in"} <ArrowRight />
                </button>
                <div className="switch">{signup ? "Already a member?" : "New to Orbitt?"}{" "}
                    <a href={signup ? "#login" : "#signup"}>{signup ? "Log in" : "Sign up"}</a>
                </div>
            </form>
            <a href="#feed">Browse the public feed</a>
        </main>
    );
}
