import Link from "next/link";

export default function NotFound() {
  return (
    <>
      <div className="plate">
        <span className="plate-num">??</span>
        <h2>No Such Punter</h2>
        <span className="rule" />
      </div>
      <div className="ko-tier">
        <p className="ko-locked">
          That entry isn&rsquo;t on the board.{" "}
          <Link href="/" className="backlink" style={{ margin: 0 }}>
            ◀ Back to the standings
          </Link>
        </p>
      </div>
    </>
  );
}
