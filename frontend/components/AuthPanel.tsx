"use client";

import React, { useRef, useState } from "react";
import { AlertCircle, Eye, EyeOff, Loader2 } from "lucide-react";
import { ApiError, PreferredLanguage, ResearchRole, UserResponse, signIn, signUp } from "@/lib/api";

export type AuthMode = "signin" | "signup";

export interface AuthPanelProps {
  onSuccess: (user: UserResponse) => void;
  initialMode?: AuthMode;
}

export function AuthPanel({ onSuccess, initialMode = "signin" }: AuthPanelProps) {
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [role, setRole] = useState<ResearchRole | "">("");
  const [institution, setInstitution] = useState("");
  const [interests, setInterests] = useState("");
  const [preferredLanguage, setPreferredLanguage] = useState<PreferredLanguage | "">("");
  const [signupStep, setSignupStep] = useState<1 | 2>(1);
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  const errorRef = useRef<HTMLDivElement | null>(null);
  const emailInputRef = useRef<HTMLInputElement | null>(null);
  const passwordInputRef = useRef<HTMLInputElement | null>(null);
  const confirmPasswordInputRef = useRef<HTMLInputElement | null>(null);

  const tabSignInRef = useRef<HTMLButtonElement | null>(null);
  const tabSignUpRef = useRef<HTMLButtonElement | null>(null);

  const switchMode = (newMode: AuthMode) => {
    setMode(newMode);
    setError(null);
    setPassword("");
    setConfirmPassword("");
    setSignupStep(1);
  };

  const handleTabKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      e.preventDefault();
      const targetMode: AuthMode = mode === "signin" ? "signup" : "signin";
      switchMode(targetMode);
      if (targetMode === "signin") {
        tabSignInRef.current?.focus();
      } else {
        tabSignUpRef.current?.focus();
      }
    }
  };

  const setAndFocusError = (errorMessage: string) => {
    setError(errorMessage);
    // Request animation frame ensures DOM update has rendered before focusing
    requestAnimationFrame(() => {
      errorRef.current?.focus();
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    // Client-side validations
    if (mode === "signup") {
      if (password !== confirmPassword) {
        setAndFocusError("Passwords do not match.");
        return;
      }
      if (password.length < 8) {
        setAndFocusError("Password must be at least 8 characters.");
        return;
      }
      if (!displayName.trim()) {
        setAndFocusError("Display name is required.");
        return;
      }
      if (signupStep === 1) {
        setSignupStep(2);
        return;
      }
      const researchInterests = interests.split(",").map((item) => item.trim()).filter(Boolean);
      if (researchInterests.length > 5 || researchInterests.some((item) => item.length > 40)) {
        setAndFocusError("Add up to five research interests, each 40 characters or fewer.");
        return;
      }
    }

    setIsLoading(true);

    try {
      if (mode === "signin") {
        const user = await signIn(email, password);
        onSuccess(user);
      } else {
        const user = await signUp(email, password, {
          display_name: displayName.trim(),
          role: role || null,
          institution: institution.trim() || null,
          research_interests: interests.split(",").map((item) => item.trim()).filter(Boolean),
          preferred_language: preferredLanguage || null,
        });
        onSuccess(user);
      }
    } catch (err) {
      let message = "An unexpected error occurred.";
      if (err instanceof ApiError) {
        if (err.status === 401) {
          message = "Email or password is incorrect.";
        } else if (err.status === 409) {
          message = "An account with this email already exists.";
        } else if (err.status === 422) {
          message = "Password must be at least 8 characters.";
        } else if (err.status === 429) {
          message = "Too many attempts. Try again in a few minutes.";
        } else {
          message = err.detail || message;
        }
      } else if (err instanceof Error) {
        message = err.message;
      }
      setAndFocusError(message);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div
      data-testid="auth-page"
      className="min-h-full w-full flex flex-col items-center justify-center p-4 sm:p-6 bg-bg-base text-text-primary transition-colors"
    >
      {/* Brand logo header above card */}
      <div className="flex items-center justify-center gap-2 mb-6 select-none">
        <span className="text-2xl sm:text-3xl font-bold tracking-tight text-blue-600 dark:text-accent-blue">
          Research
        </span>
        <span className="text-2xl sm:text-3xl font-medium text-slate-700 dark:text-text-primary">
          Assistant
        </span>
      </div>

      {/* Centred Card container */}
      <div
        data-testid="auth-card"
        className="w-full max-w-md rounded-2xl bg-surface-panel border border-border-subtle shadow-xl p-6 sm:p-8 transition-colors"
      >
        {/* ARIA TabList */}
        <div
          role="tablist"
          aria-label="Authentication tabs"
          className="flex border-b border-border-subtle mb-6 gap-2"
        >
          <button
            ref={tabSignInRef}
            role="tab"
            id="tab-signin"
            data-testid="tab-signin"
            aria-selected={mode === "signin"}
            aria-controls="panel-auth"
            tabIndex={mode === "signin" ? 0 : -1}
            onClick={() => switchMode("signin")}
            onKeyDown={handleTabKeyDown}
            className={`flex-1 pb-3 text-sm font-semibold border-b-2 transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded-t ${
              mode === "signin"
                ? "border-blue-600 dark:border-accent-blue text-blue-600 dark:text-accent-blue"
                : "border-transparent text-text-muted hover:text-text-primary"
            }`}
          >
            Sign in
          </button>
          <button
            ref={tabSignUpRef}
            role="tab"
            id="tab-signup"
            data-testid="tab-signup"
            aria-selected={mode === "signup"}
            aria-controls="panel-auth"
            tabIndex={mode === "signup" ? 0 : -1}
            onClick={() => switchMode("signup")}
            onKeyDown={handleTabKeyDown}
            className={`flex-1 pb-3 text-sm font-semibold border-b-2 transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded-t ${
              mode === "signup"
                ? "border-blue-600 dark:border-accent-blue text-blue-600 dark:text-accent-blue"
                : "border-transparent text-text-muted hover:text-text-primary"
            }`}
          >
            Sign up
          </button>
        </div>

        {/* Tab Panel Form */}
        <form
          id="panel-auth"
          role="tabpanel"
          aria-labelledby={mode === "signin" ? "tab-signin" : "tab-signup"}
          onSubmit={handleSubmit}
          noValidate
          className="flex flex-col gap-4"
        >
          {mode === "signup" && (
            <div className={signupStep === 2 ? "hidden" : "flex flex-col gap-1.5"}>
              <label htmlFor="auth-display-name" className="text-xs sm:text-sm font-medium text-text-primary">Display name</label>
              <input id="auth-display-name" value={displayName} onChange={(e) => setDisplayName(e.target.value)} required maxLength={60} autoComplete="name" placeholder="Ada Lovelace" className="w-full px-3.5 py-2.5 rounded-xl border border-border-subtle bg-bg-base text-text-primary focus:outline-none focus:ring-2 focus:ring-blue-500 text-sm" />
            </div>
          )}

          {mode === "signup" && signupStep === 2 && (
            <fieldset className="flex flex-col gap-4">
              <legend className="mb-1 text-sm font-semibold">Research profile <span className="font-normal text-text-muted">(optional)</span></legend>
              <div className="flex flex-col gap-1.5"><label htmlFor="auth-role" className="text-xs sm:text-sm font-medium">Role</label><select id="auth-role" value={role} onChange={(e) => setRole(e.target.value as ResearchRole | "")} className="rounded-xl border border-border-subtle bg-bg-base px-3.5 py-2.5 text-sm"><option value="">Prefer not to say</option><option value="student">Student</option><option value="researcher">Researcher</option><option value="lecturer">Lecturer</option><option value="professor">Professor</option><option value="industry">Industry professional</option><option value="other">Other</option></select></div>
              <div className="flex flex-col gap-1.5"><label htmlFor="auth-institution" className="text-xs sm:text-sm font-medium">Institution or organization</label><input id="auth-institution" value={institution} onChange={(e) => setInstitution(e.target.value)} maxLength={120} autoComplete="organization" className="rounded-xl border border-border-subtle bg-bg-base px-3.5 py-2.5 text-sm" /></div>
              <div className="flex flex-col gap-1.5"><label htmlFor="auth-interests" className="text-xs sm:text-sm font-medium">Research interests</label><input id="auth-interests" value={interests} onChange={(e) => setInterests(e.target.value)} placeholder="Machine learning, education" aria-describedby="auth-interests-help" className="rounded-xl border border-border-subtle bg-bg-base px-3.5 py-2.5 text-sm" /><p id="auth-interests-help" className="text-xs text-text-muted">Up to five topics, separated by commas.</p></div>
              <div className="flex flex-col gap-1.5"><label htmlFor="auth-language" className="text-xs sm:text-sm font-medium">Preferred response language</label><select id="auth-language" value={preferredLanguage} onChange={(e) => setPreferredLanguage(e.target.value as PreferredLanguage | "")} className="rounded-xl border border-border-subtle bg-bg-base px-3.5 py-2.5 text-sm"><option value="">Automatic</option><option value="en">English</option><option value="si">සිංහල</option><option value="ta">தமிழ்</option></select></div>
            </fieldset>
          )}
          {/* Email field */}
          <div className={mode === "signup" && signupStep === 2 ? "hidden" : "flex flex-col gap-1.5"}>
            <label
              htmlFor="auth-email"
              className="text-xs sm:text-sm font-medium text-text-primary"
            >
              Email
            </label>
            <input
              ref={emailInputRef}
              id="auth-email"
              data-testid="auth-email-input"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              aria-describedby={error ? "auth-error" : undefined}
              placeholder="name@example.com"
              className="w-full px-3.5 py-2.5 rounded-xl border border-border-subtle bg-bg-base text-text-primary placeholder:text-text-muted focus:outline-none focus:ring-2 focus:ring-blue-500 text-sm transition-colors"
            />
          </div>

          {/* Password field */}
          <div className={mode === "signup" && signupStep === 2 ? "hidden" : "flex flex-col gap-1.5"}>
            <label
              htmlFor="auth-password"
              className="text-xs sm:text-sm font-medium text-text-primary"
            >
              Password
            </label>
            <div className="relative"><input
                ref={passwordInputRef}
                id="auth-password"
                data-testid="auth-password-input"
                type={showPassword ? "text" : "password"}
                autoComplete={mode === "signin" ? "current-password" : "new-password"}
                required value={password} onChange={(e) => setPassword(e.target.value)}
                aria-describedby={error ? "auth-error" : undefined} placeholder="••••••••"
                className="w-full px-3.5 py-2.5 pr-11 rounded-xl border border-border-subtle bg-bg-base text-text-primary placeholder:text-text-muted focus:outline-none focus:ring-2 focus:ring-blue-500 text-sm transition-colors"
              /><button type="button" onClick={() => setShowPassword((value) => !value)} aria-label={showPassword ? "Hide password" : "Show password"} className="absolute inset-y-0 right-0 px-3 text-text-muted">{showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}</button></div>
          </div>

          {/* Confirm password field (Sign up only) */}
          {mode === "signup" && (
            <div className={signupStep === 2 ? "hidden" : "flex flex-col gap-1.5"}>
              <label
                htmlFor="auth-confirm-password"
                className="text-xs sm:text-sm font-medium text-text-primary"
              >
                Confirm password
              </label>
              <input
                ref={confirmPasswordInputRef}
                id="auth-confirm-password"
                data-testid="auth-confirm-password-input"
                type="password"
                autoComplete="new-password"
                required
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                aria-describedby={error ? "auth-error" : undefined}
                placeholder="••••••••"
                className="w-full px-3.5 py-2.5 rounded-xl border border-border-subtle bg-bg-base text-text-primary placeholder:text-text-muted focus:outline-none focus:ring-2 focus:ring-blue-500 text-sm transition-colors"
              />
            </div>
          )}

          {/* Inline Error (above button with icon and text, colour not only signal) */}
          {error && (
            <div
              id="auth-error"
              ref={errorRef}
              tabIndex={-1}
              role="alert"
              data-testid="auth-error"
              className="flex items-start gap-2 text-xs sm:text-sm text-red-600 dark:text-red-400 bg-red-500/10 border border-red-500/20 px-3.5 py-2.5 rounded-xl outline-none focus:ring-2 focus:ring-red-500 transition-colors"
            >
              <AlertCircle className="w-4 h-4 mt-0.5 flex-shrink-0" />
              <span className="flex-1">{error}</span>
            </div>
          )}

          {/* Primary Submit Button */}
          <button
            type="submit"
            data-testid="auth-submit-btn"
            disabled={isLoading}
            className="w-full mt-2 py-2.5 px-4 rounded-xl font-medium text-sm text-white bg-blue-600 hover:bg-blue-700 dark:bg-accent-blue dark:text-gray-900 dark:hover:bg-blue-400 disabled:opacity-50 disabled:cursor-not-allowed transition-all flex items-center justify-center gap-2 shadow-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
          >
            {isLoading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>{mode === "signin" ? "Signing in..." : "Creating account..."}</span>
              </>
            ) : (
              <span>{mode === "signin" ? "Sign in" : signupStep === 1 ? "Continue" : "Create account"}</span>
            )}
          </button>
          {mode === "signup" && signupStep === 2 && <div className="flex justify-between text-xs"><button type="button" onClick={() => setSignupStep(1)} className="font-medium text-blue-600 hover:underline">Back</button><button type="button" onClick={() => { setRole(""); setInstitution(""); setInterests(""); setPreferredLanguage(""); }} className="text-text-muted hover:underline">Clear optional fields</button></div>}
        </form>
      </div>

      {/* Link below card switching between tabs */}
      <div className="mt-5 text-center text-xs sm:text-sm text-text-secondary">
        {mode === "signin" ? (
          <span>
            Don&apos;t have an account?{" "}
            <button
              type="button"
              data-testid="switch-to-signup-btn"
              onClick={() => switchMode("signup")}
              className="font-semibold text-blue-600 dark:text-accent-blue hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded px-1"
            >
              Sign up
            </button>
          </span>
        ) : (
          <span>
            Already have an account?{" "}
            <button
              type="button"
              data-testid="switch-to-signin-btn"
              onClick={() => switchMode("signin")}
              className="font-semibold text-blue-600 dark:text-accent-blue hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded px-1"
            >
              Sign in
            </button>
          </span>
        )}
      </div>
    </div>
  );
}
