"use client";

import { useMemo, useState } from "react";
import { useMeSlug } from "./useMeSlug";

export type CompanyOption = { value: string; label: string };

/**
 * Name + company filter and a "jump to me" affordance. Controlled inputs lift
 * their state to the parent table island via callbacks; "me" comes from the
 * useMeSlug store (set whenever a player card is opened) and is scrolled into view.
 */
export function SearchJumpToMe({
  companies,
  matchCount,
  total,
  onQueryChange,
  onCompanyChange,
}: {
  companies: CompanyOption[];
  matchCount: number;
  total: number;
  onQueryChange: (q: string) => void;
  onCompanyChange: (c: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [company, setCompany] = useState("");
  const meSlug = useMeSlug();

  const filtering = query.trim().length > 0 || company.length > 0;
  const countLabel = useMemo(
    () => (filtering ? `${matchCount} / ${total} shown` : `${total} entrants`),
    [filtering, matchCount, total],
  );

  function jumpToMe() {
    if (!meSlug) return;
    const el = document.querySelector(`tr[data-slug="${CSS.escape(meSlug)}"]`);
    el?.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  return (
    <div className="searchbar">
      <input
        type="search"
        value={query}
        placeholder="Search punters…"
        aria-label="Search punters by name"
        onChange={(e) => {
          setQuery(e.target.value);
          onQueryChange(e.target.value);
        }}
      />
      <label className="sr-only" htmlFor="company-filter" style={{ position: "absolute", left: "-9999px" }}>
        Filter by company
      </label>
      <select
        id="company-filter"
        value={company}
        aria-label="Filter by company"
        onChange={(e) => {
          setCompany(e.target.value);
          onCompanyChange(e.target.value);
        }}
      >
        <option value="">All companies</option>
        {companies.map((c) => (
          <option key={c.value} value={c.value}>
            {c.label}
          </option>
        ))}
      </select>
      {meSlug && (
        <button type="button" className="jump" onClick={jumpToMe}>
          ◎ Jump to me
        </button>
      )}
      <span className="count" aria-live="polite">
        {countLabel}
      </span>
    </div>
  );
}
