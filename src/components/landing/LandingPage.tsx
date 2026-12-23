"use client";

import { Link, useNative } from "@nextshell/web";
import Image from "next/image";
import { useSearchParams } from "next/navigation";
import { FileText, NotebookPen, Sparkles } from "lucide-react";
import logo from "@/assets/icons/crab-logo/logo.svg";
import { Brand } from "@/components/layout/Brand";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/hooks/useAuth";
import { publicResetError, RESET_REQUESTED } from "@/lib/passwords";
import { useRef, useState } from "react";

const FEATURES = [
  {
    icon: FileText,
    title: "Live transcription",
    body: "Every word of the lecture, captured in real time.",
  },
  {
    icon: NotebookPen,
    title: "Organized notes",
    body: "Recordings sorted into folders, ready to review.",
  },
  {
    icon: Sparkles,
    title: "AI study assistant",
    body: "Ask questions about any session and get answers instantly.",
  },
];

/** Fixed heights so the server and client render the same waveform. */
const WAVE_BARS = [35, 60, 85, 50, 95, 70, 40, 80, 55, 90, 45, 75, 30, 65, 50, 85, 40, 70, 55, 35];

const SUBMIT_LABELS = { signIn: "Sign in", signUp: "Create account", reset: "Send reset link" };

/** What the form says at the top on a phone. */
const PHONE_INTRO = {
  signIn: { title: "Welcome to Crab.ai", body: "Sign in to pick up where you left off." },
  signUp: { title: "Create your account", body: "Record a lecture, then ask it anything." },
  reset: { title: "Reset your password", body: "We'll email you a link to set a new one." },
} satisfies Record<keyof typeof SUBMIT_LABELS, { title: string; body: string }>;

const BUSY_LABELS = { signIn: "Signing in…", signUp: "Creating account…", reset: "Sending…" } satisfies Record<keyof typeof SUBMIT_LABELS, string>;

/** The landing page. On a phone it is only the sign-in form, filling one screen. The iOS app shows no Google sign-in. */
export function LandingPage() {
  const native = useNative();
  const { loading, signInWithGoogle, signInWithEmail, signUpWithEmail, requestPasswordReset } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [mode, setMode] = useState<keyof typeof SUBMIT_LABELS>("signIn");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // /auth/confirm leads here with ?confirmed.
  const confirmed = useSearchParams().has("confirmed");
  const [message, setMessage] = useState<string | null>(confirmed ? "Email confirmed. Sign in to continue." : null);
  const emailRef = useRef<HTMLInputElement>(null);

  /** Moves to or from asking for a reset link. The button pressed goes away, so the focus moves to the form. */
  const switchTo = (next: typeof mode) => {
    setMode(next);
    setError(null);
    setMessage(null);
    emailRef.current?.focus();
  };

  const sendResetLink = async () => {
    try {
      await requestPasswordReset(email);
    } catch (err) {
      const shown = publicResetError(err);
      if (shown !== null) throw new Error(shown);
    }
    setMessage(RESET_REQUESTED);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setMessage(null);

    try {
      if (mode === "reset") {
        await sendResetLink();
      } else if (mode === "signUp") {
        await signUpWithEmail(email, password);
        // Supabase sends a registered address nothing, and this message mustn't say which case it was.
        setMessage("If that email is new, check your inbox to confirm it. Otherwise, sign in.");
      } else {
        await signInWithEmail(email, password);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="relative flex min-h-screen flex-col dotted-background overflow-hidden max-md:min-h-dvh max-md:bg-none">
      {/* Soft glow behind the hero */}
      <div
        aria-hidden
        className="pointer-events-none absolute -top-40 -left-40 h-[36rem] w-[36rem] rounded-full bg-primary/10 blur-3xl max-md:hidden"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute -bottom-48 right-0 h-[30rem] w-[30rem] rounded-full bg-primary/5 blur-3xl max-md:hidden"
      />

      <div className="relative mx-auto grid flex-1 w-full max-w-7xl grid-cols-1 lg:grid-cols-2 max-md:flex max-md:max-w-md max-md:flex-col">
        {/* Left: brand + product story */}
        <section className="flex flex-col px-6 pt-10 pb-8 sm:px-10 lg:px-14 lg:py-12 max-md:hidden native:hidden">
          <Brand size="hero" />

          <div className="py-12 lg:my-auto lg:py-0">
            

            <h1 className="mt-6 text-4xl sm:text-5xl font-bold tracking-tight text-foreground leading-[1.1]">
              One AI workflow for{" "}
              <span className="text-primary">every lecture.</span>
            </h1>
            <p className="mt-5 max-w-lg text-lg text-muted-foreground leading-relaxed">
              Transcription, note-taking, and study sessions in a single place, so you can
              stop scribbling and start listening.
            </p>

            <ul className="mt-10 space-y-5">
              {FEATURES.map(({ icon: Icon, title, body }) => (
                <li key={title} className="flex items-start gap-4">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-border bg-card shadow-sm">
                    <Icon className="h-5 w-5 text-primary" />
                  </div>
                  <div>
                    <p className="font-semibold text-foreground">{title}</p>
                    <p className="text-sm text-muted-foreground">{body}</p>
                  </div>
                </li>
              ))}
            </ul>

            {/* Live session preview */}
            <div className="mt-10 max-w-lg rounded-2xl border border-border bg-card/80 p-5 shadow-xl backdrop-blur">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-sm font-medium text-foreground">
                  <span className="h-2 w-2 rounded-full bg-recording-red animate-pulse-recording" />
                  Recording
                </div>
                <span className="font-mono text-xs text-muted-foreground">12:48</span>
              </div>
              <div className="mt-4 flex h-10 items-center gap-1">
                {WAVE_BARS.map((h, i) => (
                  <div
                    key={i}
                    className="w-1 flex-1 rounded-full bg-primary/70 animate-waveform"
                    style={{
                      height: `${h}%`,
                      animationDelay: `${i * 0.05}s`,
                      animationDuration: `${0.4 + (i % 4) * 0.1}s`,
                    }}
                  />
                ))}
              </div>
              <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
                &ldquo;&hellip;so the derivative tells us the instantaneous rate of change, which
                is exactly what we need for{" "}
                <span className="text-foreground">optimization problems</span>
                <span className="ml-0.5 inline-block h-4 w-0.5 translate-y-0.5 bg-primary animate-pulse-recording" />
              </p>
            </div>
          </div>

        </section>

        {/* Right: auth */}
        <section className="flex flex-col items-center justify-center px-6 pb-12 sm:px-10 lg:py-12 max-md:flex-1 max-md:px-6 max-md:pt-12 max-md:pb-4">
            <Card className="w-full max-w-md shadow-xl border-border/50 max-md:flex max-md:flex-1 max-md:flex-col max-md:border-0 max-md:bg-transparent max-md:shadow-none">
              <CardContent className="p-8 space-y-6 max-md:flex max-md:flex-1 max-md:flex-col max-md:p-0">
                <div className="md:hidden">
                  <Image src={logo} alt="" priority className="size-16" />
                  <h1 className="mt-5 text-3xl font-bold tracking-tight text-foreground">{PHONE_INTRO[mode].title}</h1>
                  <p className="mt-2 text-base text-muted-foreground">{PHONE_INTRO[mode].body}</p>
                </div>

                {/* First in browsers, so it takes no space-y margin from the phone's hidden heading above. */}
                <h2 className="!mt-0 text-2xl font-bold text-center text-foreground mb-2 max-md:hidden">
                  Welcome to Crab.ai
                </h2>
                <p className="text-center text-muted-foreground mb-8 max-md:hidden">
                  {mode === "reset"
                    ? "Enter your email and we'll send you a link to set a new password."
                    : "Your personal AI assistant for live translation and transcription. Sign in to start your session."}
                </p>

                <form onSubmit={handleSubmit} className="space-y-3">
                  <Input
                    ref={emailRef}
                    type="email"
                    aria-label="Email"
                    // The name iOS looks for to offer a saved password.
                    autoComplete={native && mode !== "reset" ? "username" : "email"}
                    className="max-md:h-[3.25rem] max-md:rounded-xl max-md:bg-card max-md:px-4"
                    placeholder="Email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                  />
                  {mode !== "reset" && (
                    <Input
                      type="password"
                      aria-label="Password"
                      autoComplete={mode === "signUp" ? "new-password" : "current-password"}
                      className="max-md:h-[3.25rem] max-md:rounded-xl max-md:bg-card max-md:px-4"
                      placeholder="Password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      required
                    />
                  )}
                  {mode === "signIn" && (
                    <div className="flex justify-end">
                      <button
                        type="button"
                        className="text-xs text-muted-foreground hover:text-foreground max-md:min-h-11 max-md:text-sm"
                        onClick={() => switchTo("reset")}
                      >
                        Forgot password?
                      </button>
                    </div>
                  )}
                  {/* Both stay in the page, or screen readers can miss what appears in them. */}
                  <p role="alert" className={error ? "text-xs text-destructive max-md:text-sm" : "sr-only"}>{error}</p>
                  <p role="status" className={message ? "text-xs text-success max-md:text-sm" : "sr-only"}>{message}</p>
                  <Button type="submit" className="w-full h-10 text-sm font-medium max-md:h-[3.25rem] max-md:rounded-xl max-md:text-base max-md:font-semibold max-md:shadow-none" busy={submitting || loading} busyLabel={BUSY_LABELS[mode]}>
                    {SUBMIT_LABELS[mode]}
                  </Button>
                </form>

                {mode === "reset" ? (
                  <button
                    type="button"
                    className="w-full text-xs text-muted-foreground hover:text-foreground max-md:min-h-11 max-md:text-sm"
                    onClick={() => switchTo("signIn")}
                  >
                    Back to sign in
                  </button>
                ) : (
                  <>
                    {/* Google signs in through the system browser, and the iOS app can't get that session back. */}
                    <div className="flex items-center gap-2 text-xs text-muted-foreground native:hidden">
                      <span className="flex-1 h-px bg-border" />
                      <span>or</span>
                      <span className="flex-1 h-px bg-border" />
                    </div>

                    <Button
                      variant="outline"
                      className="w-full h-12 text-base font-medium max-md:h-[3.25rem] max-md:rounded-xl max-md:bg-card native:hidden"
                      onClick={signInWithGoogle}
                    >
                      <svg className="w-5 h-5 mr-3" viewBox="0 0 24 24">
                        <path
                          fill="#4285F4"
                          d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                        />
                        <path
                          fill="#34A853"
                          d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                        />
                        <path
                          fill="#FBBC05"
                          d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                        />
                        <path
                          fill="#EA4335"
                          d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                        />
                      </svg>
                      Continue with Google
                    </Button>

                    <button
                      type="button"
                      className="w-full text-xs text-muted-foreground hover:text-foreground mt-2 max-md:min-h-11 max-md:text-sm"
                      onClick={() => setMode(mode === "signUp" ? "signIn" : "signUp")}
                    >
                      {mode === "signUp" ? "Already have an account? Sign in" : "New here? Create an account"}
                    </button>
                  </>
                )}

                <p className="text-xs text-center text-muted-foreground mt-4 max-md:!mt-auto max-md:pt-6">
                  By clicking continue, you agree to our{" "}
                  <Link href="/terms" className="text-primary hover:underline">Terms of Service</Link> and{" "}
                  <Link href="/privacy" className="text-primary hover:underline">Privacy Policy</Link>.
                </p>
              </CardContent>
            </Card>
        </section>
      </div>

      <footer className="relative py-2 text-center text-sm text-muted-foreground max-md:hidden native:hidden">
        © 2026 Crab.ai.
      </footer>
    </div>
  );
}
