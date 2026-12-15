"use client";

import { useActionState, useCallback, useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  Fingerprint,
  Loader2,
  Lock,
  Mail,
  Smartphone,
  User,
} from "lucide-react";
import {
  requestPasswordResetAction,
  signInAction,
  signUpAction,
  type AuthActionState,
} from "@/app/(auth)/actions";
import {
  detectPasskeyCapabilities,
  parseRequestOptions,
  serializeCredentialToJSON,
  signalUnknownPasskey,
} from "@/lib/webauthn/client";

interface AuthFormProps {
  mode: "login" | "signup";
  nextPath?: string;
  urlError?: string;
  supabaseConfigured: boolean;
}

const initialState: AuthActionState = {};

export function AuthForm({
  mode,
  nextPath,
  urlError,
  supabaseConfigured,
}: AuthFormProps) {
  const router = useRouter();
  const isSignUp = mode === "signup";
  const [state, formAction, isPending] = useActionState(
    isSignUp ? signUpAction : signInAction,
    initialState
  );
  const [emailValue, setEmailValue] = useState("");
  const [rememberMe, setRememberMe] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [resetNotice, setResetNotice] = useState<{
    error?: string;
    message?: string;
  } | null>(null);
  const [passkeySupported, setPasskeySupported] = useState(false);
  const [passkeyLoading, setPasskeyLoading] = useState(false);
  const [passkeyError, setPasskeyError] = useState<string | null>(null);
  const [isResetPending, startResetTransition] = useTransition();
  const conditionalAbortRef = useRef<AbortController | null>(null);

  const verifyPasskeyAssertion = useCallback(
    async (
      credential: Credential,
      serverRpId: string | undefined
    ): Promise<void> => {
      const encoded = serializeCredentialToJSON(credential);
      try {
        const res = await fetch("/api/auth/passkeys/login/verify", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ response: encoded, next: nextPath }),
        });
        const json = (await res.json()) as {
          verified?: boolean;
          redirectTo?: string;
          error?: string;
        };

        if (!res.ok) {
          if (res.status === 404) {
            // Unauthenticated HTTP 404 -> signal unknown credential to password manager
            await signalUnknownPasskey(serverRpId, encoded.id);
          }
          setPasskeyError(json.error || "Passkey sign-in failed.");
          return;
        }

        router.push(json.redirectTo || "/dashboard");
        router.refresh();
      } catch {
        setPasskeyError("Network error while verifying your passkey. Please try again.");
      }
    },
    [nextPath, router]
  );

  const armConditionalAutofill = useCallback(async () => {
    if (isSignUp || !supabaseConfigured) return;

    const caps = await detectPasskeyCapabilities();
    setPasskeySupported(caps.supported);
    if (!caps.conditionalGet) return;

    conditionalAbortRef.current?.abort();
    const controller = new AbortController();
    conditionalAbortRef.current = controller;

    try {
      const optRes = await fetch("/api/auth/passkeys/login/options", {
        method: "POST",
      });
      if (!optRes.ok) return;
      const { options } = (await optRes.json()) as {
        options?: Record<string, unknown>;
      };
      if (!options || controller.signal.aborted) return;

      const publicKey = parseRequestOptions(options);
      const credential = await navigator.credentials.get({
        publicKey,
        signal: controller.signal,
        mediation: "conditional",
      });

      if (credential) {
        setPasskeyLoading(true);
        setPasskeyError(null);
        await verifyPasskeyAssertion(credential, publicKey.rpId);
        setPasskeyLoading(false);
      }
    } catch (err) {
      if (
        err instanceof DOMException &&
        (err.name === "AbortError" || err.name === "NotAllowedError")
      ) {
        return;
      }
    }
  }, [isSignUp, supabaseConfigured, verifyPasskeyAssertion]);

  useEffect(() => {
    if (isSignUp || !supabaseConfigured) return;
    void armConditionalAutofill();
    return () => {
      conditionalAbortRef.current?.abort();
    };
  }, [isSignUp, supabaseConfigured, armConditionalAutofill]);

  const handlePasskeySignIn = async () => {
    setPasskeyError(null);
    setResetNotice(null);

    // Abort any pending Conditional UI request before starting explicit prompt
    conditionalAbortRef.current?.abort();
    const controller = new AbortController();
    conditionalAbortRef.current = controller;

    setPasskeyLoading(true);
    try {
      const optRes = await fetch("/api/auth/passkeys/login/options", {
        method: "POST",
      });
      const optJson = (await optRes.json()) as {
        options?: Record<string, unknown>;
        error?: string;
      };
      if (!optRes.ok || !optJson.options) {
        setPasskeyError(
          optJson.error || "Could not start passkey sign-in."
        );
        return;
      }

      const publicKey = parseRequestOptions(optJson.options);
      let credential: Credential | null = null;
      try {
        credential = await navigator.credentials.get({
          publicKey,
          signal: controller.signal,
        });
      } catch (err) {
        if (err instanceof DOMException) {
          if (err.name === "NotAllowedError" || err.name === "AbortError") {
            void armConditionalAutofill();
            return;
          }
          if (err.name === "SecurityError") {
            setPasskeyError(
              "Passkeys require HTTPS or http://localhost to verify your identity."
            );
            return;
          }
        }
        setPasskeyError("Passkey prompt failed. Please try again.");
        return;
      }

      if (!credential) return;
      await verifyPasskeyAssertion(credential, publicKey.rpId);
    } finally {
      setPasskeyLoading(false);
    }
  };

  const bannerError =
    passkeyError ||
    resetNotice?.error ||
    state.error ||
    (urlError === "auth_callback_failed"
      ? "Email confirmation link expired or was invalid. Please sign in or request a new link."
      : urlError === "supabase_not_configured"
        ? "Supabase environment variables are not configured yet."
        : undefined);

  const bannerMessage = resetNotice?.message || state.message;

  const handleForgotPassword = () => {
    setResetNotice(null);
    setPasskeyError(null);
    startResetTransition(async () => {
      const res = await requestPasswordResetAction(emailValue);
      setResetNotice(res);
    });
  };

  return (
    <div className="flex w-full max-w-[400px] flex-col items-center">
      <section className="auth-glass-card w-full px-6 py-8 sm:px-10 sm:py-11">
        <h1 id="auth-heading" className="sr-only">
          {isSignUp ? "Create your NotePulse account" : "Log in to NotePulse"}
        </h1>

        {/* Centered Circular User Silhouette Avatar */}
        <div className="mb-7 flex justify-center sm:mb-9">
          <div
            aria-hidden="true"
            className="auth-avatar-ring flex h-20 w-20 items-end justify-center overflow-hidden rounded-full sm:h-24 sm:w-24"
          >
            <svg
              viewBox="0 0 96 96"
              className="h-20 w-20 sm:h-24 sm:w-24"
              role="presentation"
              aria-hidden="true"
            >
              <path
                className="auth-avatar-fill"
                d="M48 16c-10.2 0-17.8 7.8-17.8 18.4 0 7.1 2.8 13.7 6.8 17.6 1.2 1.2 1.8 2.9 1.6 4.6l-.5 3.6c-.2 1.5-1.2 2.8-2.6 3.5-8.6 4.1-15.6 10.6-19.5 18.8C24.2 90.8 35.5 96 48 96s23.8-5.2 32-13.5c-3.9-8.2-10.9-14.7-19.5-18.8-1.4-.7-2.4-2-2.6-3.5l-.5-3.6c-.2-1.7.4-3.4 1.6-4.6 4-3.9 6.8-10.5 6.8-17.6C65.8 23.8 58.2 16 48 16z"
              />
            </svg>
          </div>
        </div>

        {!supabaseConfigured && (
          <div
            role="alert"
            className="mb-6 rounded-[12px] border border-[#1259cd]/45 bg-[#0a6de4]/15 p-3.5 text-xs leading-relaxed text-[#070141]"
          >
            <p className="font-semibold">Supabase setup required</p>
            <p className="mt-1">
              Copy <code className="rounded bg-[#0a6de4]/15 px-1">.env.example</code>{" "}
              to <code className="rounded bg-[#0a6de4]/15 px-1">.env.local</code>{" "}
              and run{" "}
              <code className="rounded bg-[#0a6de4]/15 px-1">
                supabase/migrations/0001_initial_schema.sql
              </code>
              .
            </p>
          </div>
        )}

        {bannerError && (
          <div
            role="alert"
            aria-live="assertive"
            className="mb-6 flex items-start gap-2.5 rounded-[12px] border border-red-200 bg-red-50 p-3 text-xs leading-relaxed text-red-800"
          >
            <AlertCircle
              className="mt-0.5 h-4 w-4 shrink-0"
              aria-hidden="true"
            />
            <span>{bannerError}</span>
          </div>
        )}

        {bannerMessage && (
          <div
            role="status"
            aria-live="polite"
            className="mb-6 flex items-start gap-2.5 rounded-[12px] border border-[#1259cd]/30 bg-[#0a6de4]/15 p-3 text-xs leading-relaxed text-[#070141]"
          >
            <CheckCircle2
              className="mt-0.5 h-4 w-4 shrink-0 text-[#1259cd]"
              aria-hidden="true"
            />
            <span>{bannerMessage}</span>
          </div>
        )}

        <form action={formAction} className="space-y-6">
          {!isSignUp && nextPath ? (
            <input type="hidden" name="next" value={nextPath} />
          ) : null}

          {isSignUp && (
            <div>
              <label htmlFor="full-name" className="sr-only">
                Full name
              </label>
              <div className="auth-field-row flex items-center gap-3.5 pb-2.5">
                <User
                  className="h-4.5 w-4.5 shrink-0 text-[#070141] opacity-80"
                  aria-hidden="true"
                />
                <input
                  id="full-name"
                  name="fullName"
                  type="text"
                  required
                  maxLength={80}
                  autoComplete="name"
                  enterKeyHint="next"
                  aria-invalid={state.fieldErrors?.fullName ? "true" : "false"}
                  aria-describedby={
                    state.fieldErrors?.fullName ? "full-name-error" : undefined
                  }
                  placeholder="Full Name"
                  className="auth-line-input w-full border-0 p-0 text-[15px] focus:outline-none"
                />
              </div>
              {state.fieldErrors?.fullName && (
                <p id="full-name-error" className="mt-1.5 text-xs text-red-700">
                  {state.fieldErrors.fullName}
                </p>
              )}
            </div>
          )}

          {/* Email ID Underline Input (annotated with username webauthn for Conditional UI) */}
          <div>
            <label htmlFor="email" className="sr-only">
              Email ID
            </label>
            <div className="auth-field-row flex items-center gap-3.5 pb-2.5">
              <Mail
                className="h-4.5 w-4.5 shrink-0 text-[#070141] opacity-80"
                aria-hidden="true"
              />
              <input
                id="email"
                name="email"
                type="email"
                required
                spellCheck={false}
                autoFocus={!isSignUp}
                autoComplete={isSignUp ? "email" : "username webauthn"}
                enterKeyHint="next"
                value={emailValue}
                onChange={(e) => {
                  setEmailValue(e.target.value);
                  if (resetNotice) setResetNotice(null);
                }}
                aria-invalid={state.fieldErrors?.email ? "true" : "false"}
                aria-describedby={
                  state.fieldErrors?.email
                    ? "auth-heading email-error"
                    : "auth-heading"
                }
                placeholder="Email ID"
                className="auth-line-input w-full border-0 p-0 text-[15px] focus:outline-none"
              />
            </div>
            {state.fieldErrors?.email && (
              <p id="email-error" className="mt-1.5 text-xs text-red-700">
                {state.fieldErrors.email}
              </p>
            )}
          </div>

          {/* Password Underline Input */}
          <div>
            <label htmlFor="password" className="sr-only">
              Password
            </label>
            <div className="auth-field-row flex items-center gap-3.5 pb-2.5">
              <Lock
                className="h-4.5 w-4.5 shrink-0 text-[#070141] opacity-80"
                aria-hidden="true"
              />
              <input
                id="password"
                name="password"
                type={showPassword ? "text" : "password"}
                required
                minLength={isSignUp ? 8 : 1}
                autoComplete={isSignUp ? "new-password" : "current-password"}
                enterKeyHint="done"
                aria-invalid={state.fieldErrors?.password ? "true" : "false"}
                aria-describedby={
                  state.fieldErrors?.password ? "password-error" : undefined
                }
                placeholder={isSignUp ? "Password (8+ chars)" : "Password"}
                className="auth-line-input w-full border-0 p-0 text-[15px] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? "Hide password" : "Show password"}
                aria-pressed={showPassword}
                className="shrink-0 rounded p-1 text-[#46507a] transition hover:text-[#070141] focus-visible:outline-2 focus-visible:outline-[#0a6de4]"
              >
                {showPassword ? (
                  <EyeOff className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Eye className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
            </div>
            {state.fieldErrors?.password && (
              <p id="password-error" className="mt-1.5 text-xs text-red-700">
                {state.fieldErrors.password}
              </p>
            )}
          </div>

          {isSignUp && (
            <div>
              <label htmlFor="confirmPassword" className="sr-only">
                Confirm password
              </label>
              <div className="auth-field-row flex items-center gap-3.5 pb-2.5">
                <Lock
                  className="h-4.5 w-4.5 shrink-0 text-[#070141] opacity-80"
                  aria-hidden="true"
                />
                <input
                  id="confirmPassword"
                  name="confirmPassword"
                  type={showPassword ? "text" : "password"}
                  required
                  minLength={8}
                  autoComplete="new-password"
                  enterKeyHint="done"
                  aria-invalid={
                    state.fieldErrors?.confirmPassword ? "true" : "false"
                  }
                  aria-describedby={
                    state.fieldErrors?.confirmPassword
                      ? "confirm-password-error"
                      : undefined
                  }
                  placeholder="Confirm password"
                  className="auth-line-input w-full border-0 p-0 text-[15px] focus:outline-none"
                />
              </div>
              {state.fieldErrors?.confirmPassword && (
                <p
                  id="confirm-password-error"
                  className="mt-1.5 text-xs text-red-700"
                >
                  {state.fieldErrors.confirmPassword}
                </p>
              )}
            </div>
          )}

          {/* Remember Me & Forgot Password? Row */}
          {!isSignUp && (
            <div className="flex items-center justify-between pt-1 text-[13px]">
              <label className="inline-flex cursor-pointer items-center gap-2 text-[#46507a] select-none">
                <span className="relative inline-flex h-4 w-4 items-center justify-center">
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(e) => setRememberMe(e.target.checked)}
                    className="peer sr-only"
                  />
                  <span className="flex h-4 w-4 items-center justify-center rounded-[4px] border border-[#070141]/40 bg-transparent transition peer-checked:border-[#0a6de4] peer-checked:bg-[#0a6de4] peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[#0a6de4]">
                    {rememberMe && (
                      <Check
                        className="h-3 w-3 text-white"
                        strokeWidth={3}
                        aria-hidden="true"
                      />
                    )}
                  </span>
                </span>
                <span>Remember me</span>
              </label>

              <button
                type="button"
                onClick={handleForgotPassword}
                disabled={isResetPending}
                className="cursor-pointer italic text-[#46507a] transition hover:text-[#070141] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0a6de4] disabled:opacity-50"
              >
                {isResetPending ? "Sending..." : "Forgot Password?"}
              </button>
            </div>
          )}

          {/* Wide Gradient LOGIN / SIGN UP Button */}
          <div className="pt-3">
            <button
              type="submit"
              disabled={isPending || passkeyLoading}
              className="auth-submit-btn w-full cursor-pointer"
            >
              {isPending && (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              )}
              {isSignUp
                ? isPending
                  ? "Creating..."
                  : "Sign Up"
                : isPending
                  ? "Logging in..."
                  : "Login"}
            </button>
          </div>
        </form>

        {/* Passkey & Biometrics (Face ID, Fingerprint, or Cross-Device QR) Sign-In */}
        {!isSignUp && passkeySupported && (
          <div className="mt-5 space-y-3">
            <div className="flex items-center gap-3 text-[11px] uppercase tracking-wider text-[#46507a]">
              <span className="h-px flex-1 bg-[#070141]/15" />
              <span>or sign in with</span>
              <span className="h-px flex-1 bg-[#070141]/15" />
            </div>

            <button
              type="button"
              onClick={() => void handlePasskeySignIn()}
              disabled={passkeyLoading || isPending}
              className="btn-secondary w-full cursor-pointer !h-12 !rounded-[12px] !text-[14px]"
            >
              {passkeyLoading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  Waiting for passkey...
                </>
              ) : (
                <>
                  <Fingerprint className="h-4.5 w-4.5 text-[#0a6de4]" aria-hidden="true" />
                  <span>Face ID, Fingerprint or Passkey</span>
                  <Smartphone className="h-4 w-4 opacity-70" aria-hidden="true" />
                </>
              )}
            </button>
          </div>
        )}
      </section>

      <p className="type-nav mt-6 text-center text-[#46507a]">
        {isSignUp ? (
          <>
            Already have an account?{" "}
            <Link
              href="/login"
              className="font-semibold text-[#1259cd] underline decoration-[#0a6de4] underline-offset-4 hover:text-[#070141]"
            >
              Log in
            </Link>
          </>
        ) : (
          <>
            New to NotePulse?{" "}
            <Link
              href="/signup"
              className="font-semibold text-[#1259cd] underline decoration-[#0a6de4] underline-offset-4 hover:text-[#070141]"
            >
              Create an account
            </Link>
          </>
        )}
      </p>
    </div>
  );
}
