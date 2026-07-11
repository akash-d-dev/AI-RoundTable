import { useEffect, useMemo, useState } from "react";
import { AUTH_RETURN_TO_KEY, clearAccessToken, setAccessToken } from "../../lib/auth-token.js";

function safeReturnTo(storage) {
  try {
    const target = storage ?? globalThis.sessionStorage;
    const path = target?.getItem(AUTH_RETURN_TO_KEY) ?? "/regular";
    target?.removeItem(AUTH_RETURN_TO_KEY);
    return path.startsWith("/") && !path.startsWith("//") ? path : "/regular";
  } catch {
    return "/regular";
  }
}

export function AuthCallbackPage() {
  const params = useMemo(() => new URLSearchParams(window.location.hash.slice(1)), []);
  const [error, setError] = useState("");

  useEffect(() => {
    const accessToken = params.get("access_token");
    const callbackError = params.get("error");
    const returnTo = safeReturnTo();
    window.history.replaceState(null, "", "/auth/callback");

    if (accessToken) {
      try {
        setAccessToken(accessToken);
        window.location.replace(returnTo);
      } catch {
        clearAccessToken();
        setError("Your browser could not save the sign-in token.");
      }
      return;
    }

    clearAccessToken();
    setError(callbackError || "Google sign-in did not return an access token.");
  }, [params]);

  if (!error) {
    return <main className="min-h-screen bg-slate-950 text-slate-100 grid place-items-center">Completing sign in...</main>;
  }

  return (
    <main className="min-h-screen bg-slate-950 text-slate-100 grid place-items-center px-6">
      <section className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900 p-6 text-center shadow-xl">
        <h1 className="text-xl font-semibold">Sign in failed</h1>
        <p className="mt-3 text-sm text-slate-300">{error}</p>
        <a className="mt-6 inline-flex rounded-lg bg-white px-4 py-2 text-sm font-medium text-slate-950" href="/regular">
          Return to AI RoundTable
        </a>
      </section>
    </main>
  );
}
