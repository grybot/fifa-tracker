import { prisma } from "@/lib/prisma";
import { splitOverrides } from "@/lib/sync/overrides";
import { setOverride, clearOverride, publishBroadcast, retractBroadcast } from "./actions";
import { TIERS } from "@/lib/seed/schema";

export const dynamic = "force-dynamic";
export const metadata = { title: "Admin · Overrides", robots: { index: false, follow: false } };

const BONUS_KEYS = ["TOP_SCORER", "BEST_THIRD", "HIGHEST_SCORING", "WORST"] as const;
const BONUS_LABEL: Record<string, string> = {
  TOP_SCORER: "Top Scorer", BEST_THIRD: "Best 3rd Place", HIGHEST_SCORING: "Highest-Scoring Team", WORST: "Worst Team",
};

export default async function AdminPage() {
  const [overrides, teams, broadcast] = await Promise.all([
    prisma.manualOverride.findMany({ orderBy: { id: "asc" } }),
    prisma.team.findMany({ select: { name: true }, orderBy: { name: "asc" } }),
    prisma.broadcastMessage.findFirst({ orderBy: { id: "desc" } }),
  ]);
  const { bonus, qualifiers } = splitOverrides(overrides.map((o) => ({ kind: o.kind, key: o.key, value: o.value })));
  const teamNames = teams.map((t) => t.name);

  return (
    <main className="wrap" style={{ maxWidth: 760, margin: "0 auto", padding: 24 }}>
      <h1>Admin · Manual Overrides</h1>
      <p className="cmp-note">Overrides are re-applied on every sync and recompute immediately on save.</p>

      <h2>Bonuses</h2>
      {BONUS_KEYS.map((k) => (
        <div key={k} style={{ margin: "10px 0" }}>
          <strong>{BONUS_LABEL[k]}</strong> — override: <code>{bonus[k] ?? "— (auto)"}</code>
          <form
            action={async (fd: FormData) => {
              "use server";
              await setOverride("BONUS", k, String(fd.get("value") ?? ""));
            }}
            style={{ display: "inline-flex", gap: 6, marginLeft: 8 }}
          >
            {k === "TOP_SCORER" ? (
              <input name="value" placeholder="Player name" required className="admin-field" />
            ) : (
              <select name="value" required defaultValue="" className="admin-field">
                <option value="" disabled>Pick team…</option>
                {teamNames.map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            )}
            <button type="submit" className="admin-btn">Set</button>
          </form>
          {bonus[k] != null && (
            <form
              action={async (_fd: FormData) => {
                "use server";
                await clearOverride("BONUS", k, bonus[k]!);
              }}
              style={{ display: "inline" }}
            >
              <button type="submit" className="admin-btn ghost">Revert to auto</button>
            </form>
          )}
        </div>
      ))}

      <h2>Knockout qualifiers (manual additions)</h2>
      {TIERS.map((tier) => (
        <div key={tier} style={{ margin: "10px 0" }}>
          <strong>{tier}</strong> — manual:{" "}
          {(qualifiers[tier] ?? []).length === 0 ? (
            <em>none</em>
          ) : (
            (qualifiers[tier] ?? []).map((t) => (
              <span key={t} style={{ marginRight: 6 }}>
                {t}
                <form
                  action={async (_fd: FormData) => {
                    "use server";
                    await clearOverride("QUALIFIER", tier, t);
                  }}
                  style={{ display: "inline" }}
                >
                  <button type="submit" className="admin-x" aria-label={`remove ${t}`}>✕</button>
                </form>
              </span>
            ))
          )}
          <form
            action={async (fd: FormData) => {
              "use server";
              await setOverride("QUALIFIER", tier, String(fd.get("value") ?? ""));
            }}
            style={{ display: "inline-flex", gap: 6, marginLeft: 8 }}
          >
            <select name="value" required defaultValue="" className="admin-field">
              <option value="" disabled>Add team…</option>
              {teamNames.map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
            <button type="submit" className="admin-btn">Add</button>
          </form>
        </div>
      ))}

      <h2>Broadcast</h2>
      <p className="cmp-note">
        Shown to every visitor once per device, in a modal headed “From Our Lord and Savior”.
        Publishing again re-shows it to everyone; Retract removes it everywhere.
      </p>
      <div style={{ margin: "10px 0" }}>
        Current: <code>{broadcast ? broadcast.body : "— none —"}</code>
        {broadcast && (
          <form
            action={async (_fd: FormData) => {
              "use server";
              await retractBroadcast();
            }}
            style={{ display: "inline", marginLeft: 8 }}
          >
            <button type="submit" className="admin-btn ghost">Retract</button>
          </form>
        )}
        <form
          action={async (fd: FormData) => {
            "use server";
            await publishBroadcast(String(fd.get("body") ?? ""));
          }}
          style={{ display: "flex", gap: 6, marginTop: 8, alignItems: "flex-start" }}
        >
          <textarea
            name="body"
            required
            rows={3}
            maxLength={2000}
            placeholder="Words for the flock…"
            className="admin-field"
            style={{ flex: 1, resize: "vertical" }}
          />
          <button type="submit" className="admin-btn">Publish</button>
        </form>
      </div>
    </main>
  );
}
