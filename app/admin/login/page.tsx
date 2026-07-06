import type { Metadata } from "next";

export const metadata: Metadata = { title: "Admin · WC26 Big Board", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function AdminLogin({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const hasError = (await searchParams).error === "1";
  return (
    <main className="gate-wrap">
      <div className="gate-card">
        <h1>Admin</h1>
        <div className="gate-sub">WC26 Big Board &middot; Organizer Only</div>
        <form className="gate-form" method="post" action="/admin/login/submit">
          <label htmlFor="password" className="sr-only">Admin password</label>
          <input id="password" name="password" type="password" autoComplete="current-password" autoFocus required placeholder="••••••••••" aria-invalid={hasError} />
          {hasError && <p className="gate-err" role="alert">✕ Wrong password — try again</p>}
          <button type="submit">Unlock Admin</button>
        </form>
      </div>
    </main>
  );
}
