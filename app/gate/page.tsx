import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Enter the Tote · WC26 Office Tote",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

/** Sanitise the post-login redirect target: must be a same-site absolute path,
 *  never an open redirect. */
function safeNext(raw: string | undefined): string {
  if (!raw) return "/";
  if (raw.startsWith("/") && !raw.startsWith("//")) return raw;
  return "/";
}

export default async function GatePage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; error?: string }>;
}) {
  const sp = await searchParams;
  const next = safeNext(sp.next);
  const hasError = sp.error === "1";

  return (
    <main className="gate-wrap">
      <div className="scoreboard-top" aria-hidden="true" style={{ position: "fixed", top: 0, left: 0, right: 0 }}>
        <div className="bulbs" />
      </div>
      <div className="gate-card">
        <h1>Enter the Tote</h1>
        <div className="gate-sub">WC26 Office Tote &middot; Members Only</div>
        <form className="gate-form" method="post" action="/gate/submit" aria-describedby={hasError ? "gate-error" : undefined}>
          <input type="hidden" name="next" value={next} />
          <label htmlFor="passphrase" className="sr-only" style={{ position: "absolute", left: "-9999px" }}>
            Shared passphrase
          </label>
          <input
            id="passphrase"
            name="passphrase"
            type="password"
            autoComplete="current-password"
            autoFocus
            required
            placeholder="••••••••••"
            aria-label="Shared passphrase"
            aria-invalid={hasError}
          />
          {hasError && (
            <p id="gate-error" className="gate-err" role="alert">
              ✕ Wrong passphrase — try again
            </p>
          )}
          <button type="submit">Unlock Board</button>
        </form>
      </div>
    </main>
  );
}
