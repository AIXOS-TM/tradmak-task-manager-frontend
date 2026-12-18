import { useState, type FormEvent } from "react";
import { Navigate } from "react-router-dom";
import Icon from "../components/Icon";
import { FullPageLoader } from "../components/States";
import { api, errorMessage } from "../lib/api";
import { useAuth } from "../store/useApp";
import "../styles/login.css";

const YEAR = new Date().getFullYear();

export default function Login() {
  const { status, session, notice, clearNotice, signIn, signUp } = useAuth();
  const [mode, setMode] = useState<"login" | "signup" | "forgot">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [name, setName] = useState("");
  const [jobTitle, setJobTitle] = useState("");
  const [phone, setPhone] = useState("");
  const [message, setMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const isSignup = mode === "signup";
  const isForgot = mode === "forgot";

  // Already signed in: go straight to the app.
  // (needs_access: an account from another project; the app shows "Request access".)
  if (status === "ready" || status === "needs_access") return <Navigate to="/dashboard" replace />;
  if (session && status === "loading")
    return <FullPageLoader label="Signing you in…" />;

  const switchMode = (next: "login" | "signup" | "forgot") => {
    setMode(next);
    setError(null);
    setInfo(null);
  };

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setInfo(null);
    clearNotice();
    if (isForgot) {
      try {
        await api.sendPasswordReset(email);
        setInfo(
          "If an account uses that email, a reset link is on its way. Check your inbox.",
        );
      } catch (err) {
        setError(errorMessage(err));
      }
    } else if (isSignup) {
      if (password !== confirm) {
        setError("The passwords don't match.");
        setSubmitting(false);
        return;
      }
      const result = await signUp(name, email, password, { jobTitle, phone, message });
      if (result.error) setError(result.error);
      else if (result.needsConfirmation) {
        setInfo(
          "Request sent. Confirm your email from the link we sent you; the admin will then review your request.",
        );
        setMode("login");
      }
      // With a session, AuthProvider loads the profile and the app shows "Waiting for approval".
    } else {
      const message = await signIn(email, password);
      if (message)
        setError(
          message === "Invalid login credentials"
            ? "Wrong email or password."
            : message,
        );
    }
    setSubmitting(false);
  };

  return (
    <div className="login-page">
      <section className="login-hero">
        <div className="login-brand">
          <span className="brand-mark">
            <Icon name="check" size={18} strokeWidth={3} />
          </span>
          WorkCUE
        </div>
        <div className="login-hero-body">
          <h1>Turn meetings into work that gets done</h1>
          <p>Plan projects, track every task and let AI pull the action items out of your meetings.</p>
          <div className="login-preview" aria-hidden="true">
            <div className="lp-meeting">
              <span className="lp-meta">Weekly sync · 00:12:48</span>
              <p className="lp-quote">“Main Friday tak pricing sheet update kar dunga.”</p>
              <span className="lp-who">David Kim</span>
            </div>
            <div className="lp-arrow">
              <Icon name="arrowRight" size={14} />
              <span>became a task</span>
            </div>
            <div className="lp-task">
              <span className="lp-check" />
              <span className="lp-title">Update the pricing sheet</span>
              <span className="lp-tag">High</span>
              <span className="lp-due">Fri, Dec 4</span>
              <span className="lp-avatar">DK</span>
            </div>
          </div>
          <ul className="login-features">
            <li>
              <Icon name="sparkles" size={16} /> AI finds the action items in your meetings
            </li>
            <li>
              <Icon name="board" size={16} /> List, board and timeline views for every project
            </li>
            <li>
              <Icon name="users" size={16} /> See who owns what across the team
            </li>
          </ul>
        </div>
        <div className="login-hero-foot">© {YEAR} WorkCUE</div>
      </section>

      <section className="login-form-wrap">
        <form className="login-card" onSubmit={onSubmit}>
          <div className="login-mobile-brand">
            <span className="brand-mark">
              <Icon name="check" size={16} strokeWidth={3} />
            </span>
            WorkCUE
          </div>
          <h2>
            {isForgot
              ? "Reset your password"
              : isSignup
                ? "Request access"
                : "Log in"}
          </h2>
          <p className="muted">
            {isForgot
              ? "Enter your email and we'll send you a link to choose a new password."
              : isSignup
                ? "The admin reviews every request. You can log in once it's approved."
                : "Log in to see your tasks"}
          </p>

          {!isForgot && (
            <div className="segmented login-toggle" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={!isSignup}
                className={!isSignup ? "active" : ""}
                onClick={() => switchMode("login")}
              >
                Log in
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={isSignup}
                className={isSignup ? "active" : ""}
                onClick={() => switchMode("signup")}
              >
                Request access
              </button>
            </div>
          )}

          {(error || notice) && (
            <p className="form-error" role="alert">
              {error ?? notice}
            </p>
          )}
          {info && (
            <p className="form-info" role="status">
              {info}
            </p>
          )}

          {isSignup && (
            <label className="field">
              <span>Full name</span>
              <div className="input-icon">
                <Icon name="user" size={16} />
                <input
                  className="input"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Jane Doe"
                  autoComplete="name"
                  required
                />
              </div>
            </label>
          )}

          <label className="field">
            <span>Email</span>
            <div className="input-icon">
              <Icon name="mail" size={16} />
              <input
                className="input"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@company.com"
                autoComplete="email"
                required
              />
            </div>
          </label>

          {isSignup && (
            <>
              <div className="login-two">
                <label className="field">
                  <span>Job title</span>
                  <input
                    className="input"
                    value={jobTitle}
                    onChange={(e) => setJobTitle(e.target.value)}
                    placeholder="e.g. Designer"
                    autoComplete="organization-title"
                    maxLength={120}
                    required
                  />
                </label>
                <label className="field">
                  <span>Phone (optional)</span>
                  <input
                    className="input"
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+92 300 1234567"
                    autoComplete="tel"
                    maxLength={40}
                  />
                </label>
              </div>
              <label className="field">
                <span>Message for the admin (optional)</span>
                <textarea
                  className="input textarea"
                  rows={2}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="Which team you're joining, who asked you to sign up"
                  maxLength={1000}
                />
              </label>
            </>
          )}

          {!isForgot && (
            <label className="field">
              <span className="field-label-row">
                Password
                {!isSignup && (
                  <button
                    type="button"
                    className="link-btn small"
                    onClick={() => switchMode("forgot")}
                  >
                    Forgot password?
                  </button>
                )}
              </span>
              <div className="input-icon has-toggle">
                <Icon name="lock" size={16} />
                <input
                  className="input"
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={isSignup ? "At least 6 characters" : "••••••••"}
                  minLength={isSignup ? 6 : undefined}
                  autoComplete={isSignup ? "new-password" : "current-password"}
                  required
                />
                <button
                  type="button"
                  className="password-toggle"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  title={showPassword ? "Hide password" : "Show password"}
                >
                  <Icon name={showPassword ? "eyeOff" : "eye"} size={16} />
                </button>
              </div>
            </label>
          )}

          {isSignup && (
            <label className="field">
              Confirm password
              <div className="input-icon has-toggle">
                <Icon name="lock" size={16} />
                <input
                  className="input"
                  type={showPassword ? "text" : "password"}
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                  placeholder="Type the password again"
                  minLength={6}
                  autoComplete="new-password"
                  aria-invalid={confirm.length > 0 && confirm !== password}
                  required
                />
              </div>
              {confirm.length > 0 && confirm !== password && (
                <span className="field-error">The passwords don't match</span>
              )}
            </label>
          )}

          <button
            type="submit"
            className="btn btn-primary btn-lg btn-block"
            disabled={submitting || status === "loading"}
          >
            {submitting
              ? isForgot
                ? "Sending…"
                : isSignup
                  ? "Sending request…"
                  : "Logging in…"
              : isForgot
                ? "Send reset link"
                : isSignup
                  ? "Send request"
                  : "Log in"}
            {!submitting && <Icon name="arrowRight" size={16} />}
          </button>

          {isForgot ? (
            <p className="login-switch muted">
              Remembered it?{" "}
              <button
                type="button"
                className="link-btn"
                onClick={() => switchMode("login")}
              >
                Back to login
              </button>
            </p>
          ) : (
            <p className="login-switch muted">
              {isSignup ? "Already approved?" : "New here?"}{" "}
              <button
                type="button"
                className="link-btn"
                onClick={() => switchMode(isSignup ? "login" : "signup")}
              >
                {isSignup ? "Log in" : "Request access"}
              </button>
            </p>
          )}
        </form>
      </section>
    </div>
  );
}
