"use client";

import { useEffect, useRef, useState } from "react";
import { Led } from "./Led";
import type { CarouselSlide } from "@/lib/db/stats";

/** Auto-advancing stats carousel for the top of the leaderboard. Slides sit in a
 *  horizontal track that scrolls between them; you can drag/swipe to move. Pauses on
 *  hover/focus, honours prefers-reduced-motion, supports keyboard. Renders null with
 *  no slides; drops controls with only one. Auto-advance ping-pongs (forward to the
 *  end, then back) so every transition is a single smooth adjacent scroll. */
export function StatsCarousel({
  slides,
  intervalMs = 6000,
}: {
  slides: CarouselSlide[];
  intervalMs?: number;
}) {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [reduced, setReduced] = useState(false);
  const [drag, setDrag] = useState(0); // live px offset while dragging
  const [dragging, setDragging] = useState(false); // drives the transition on/off

  const start = useRef<{ x: number; y: number } | null>(null); // synchronous drag guard
  const axis = useRef<null | "h" | "v">(null);
  const dir = useRef(1); // auto-advance direction for the ping-pong
  const viewport = useRef<HTMLDivElement>(null);

  const n = slides.length;
  const multi = n > 1;

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    if (!multi || paused || reduced) return;
    const id = setInterval(() => {
      setIndex((i) => {
        let next = i + dir.current;
        if (next >= n) {
          dir.current = -1;
          next = i - 1;
        } else if (next < 0) {
          dir.current = 1;
          next = i + 1;
        }
        return next;
      });
    }, intervalMs);
    return () => clearInterval(id);
  }, [multi, paused, reduced, n, intervalMs, index]);

  if (n === 0) return null;

  const go = (i: number) => setIndex(Math.max(0, Math.min(n - 1, i)));

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!multi) return;
    const keys: Record<string, () => void> = {
      ArrowLeft: () => go(index - 1),
      ArrowRight: () => go(index + 1),
      Home: () => setIndex(0),
      End: () => setIndex(n - 1),
    };
    const handler = keys[e.key];
    if (handler) {
      e.preventDefault();
      handler();
    }
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (!multi || (e.pointerType === "mouse" && e.button !== 0)) return;
    start.current = { x: e.clientX, y: e.clientY };
    axis.current = null;
    setDragging(true);
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (!start.current) return;
    const dx = e.clientX - start.current.x;
    const dy = e.clientY - start.current.y;
    if (axis.current == null && Math.abs(dx) + Math.abs(dy) > 8) {
      axis.current = Math.abs(dx) > Math.abs(dy) ? "h" : "v";
    }
    if (axis.current === "h") {
      // Rubber-band at the ends so a swipe past the edge resists rather than tears.
      const atEdge = (dx > 0 && index === 0) || (dx < 0 && index === n - 1);
      setDrag(atEdge ? dx * 0.35 : dx);
    }
  };
  const endDrag = () => {
    if (!start.current) return;
    setDragging(false);
    const w = viewport.current?.offsetWidth ?? 1;
    const threshold = Math.min(64, w * 0.18);
    if (axis.current === "h" && Math.abs(drag) > threshold) go(index + (drag < 0 ? 1 : -1));
    setDrag(0);
    axis.current = null;
    start.current = null;
  };

  const trackStyle: React.CSSProperties = {
    transform: `translate3d(calc(${-index * 100}% + ${drag}px), 0, 0)`,
    transition: dragging || reduced ? "none" : "transform 380ms cubic-bezier(0.22, 0.61, 0.36, 1)",
  };
  const active = slides[index];

  return (
    <section
      className={`stat-carousel board${multi ? " is-multi" : ""}`}
      role="region"
      aria-roledescription="carousel"
      aria-label="League stats"
      tabIndex={0}
      onKeyDown={onKeyDown}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <span className="sc-hairline" aria-hidden />
      <div
        className="sc-viewport"
        ref={viewport}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
      >
        <div className="sc-track" style={trackStyle}>
          {slides.map((s, i) => (
            <article key={s.id} className="sc-slide" aria-hidden={i !== index}>
              <div className="sc-meta">
                <span className="sc-kicker">{s.kicker}</span>
                <span className="sc-title">{s.title}</span>
                {s.sub && <span className="sc-sub">{s.sub}</span>}
              </div>
              <div className="sc-value">
                {s.tone === "gold" ? (
                  <span className="led led-gold">{s.value}</span>
                ) : (
                  <Led tone={s.tone}>{s.value}</Led>
                )}
                {s.unit && <span className="sc-unit">{s.unit}</span>}
              </div>
            </article>
          ))}
        </div>
      </div>

      {multi && (
        <>
          <button
            type="button"
            className="sc-arrow sc-prev"
            aria-label="Previous stat"
            onClick={() => go(index - 1)}
          >
            ◀
          </button>
          <button
            type="button"
            className="sc-arrow sc-next"
            aria-label="Next stat"
            onClick={() => go(index + 1)}
          >
            ▶
          </button>
          <div className="sc-dots">
            {slides.map((s, i) => (
              <button
                key={s.id}
                type="button"
                className={`sc-dot${i === index ? " is-active" : ""}`}
                aria-label={`Show ${s.kicker}`}
                aria-current={i === index}
                onClick={() => go(i)}
              />
            ))}
          </div>
        </>
      )}

      <span className="sr-only" aria-live="polite">
        {active.kicker}: {active.title}, {active.value} {active.unit ?? ""}
      </span>
    </section>
  );
}
