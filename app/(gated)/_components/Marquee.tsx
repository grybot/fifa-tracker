"use client";

/**
 * The scrolling LED ticker. The blurbs are duplicated so the -50% keyframe loop
 * is seamless. `dangerouslySetInnerHTML` is intentional: blurbs are built on the
 * server from our own data (never user input) and may contain a leading <b> tag
 * for the WC26 LIVE flash.
 */
export function Marquee({ blurbs }: { blurbs: string[] }) {
  const line = blurbs.join("  •  ");
  const html = `<b>WC26 LIVE</b> &nbsp; ${line}  •  <b>WC26 LIVE</b> &nbsp; ${line}  •  `;
  return (
    <div className="scoreboard-top">
      <div className="bulbs" aria-hidden="true" />
      <div className="marquee-mask">
        <div className="marquee" aria-hidden="true" dangerouslySetInnerHTML={{ __html: html }} />
      </div>
    </div>
  );
}
