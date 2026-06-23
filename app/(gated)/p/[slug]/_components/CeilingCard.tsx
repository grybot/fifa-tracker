import type { CeilingByStage } from "@/lib/db/ledger";

export function CeilingCard({ ceiling }: { ceiling: CeilingByStage }) {
  return (
    <div className="ceiling">
      <div className="ceiling-head">
        <span className="ceiling-lab">Still up for grabs</span>
        <span className="ceiling-total">
          ceiling <b>{ceiling.ceiling}</b> · <span className="ceiling-att">+{ceiling.attainable}</span> left
        </span>
      </div>
      <div className="ceiling-stages">
        <span className="ceiling-stage"><i>Group</i> +{ceiling.group}</span>
        <span className="ceiling-stage"><i>Bonus</i> +{ceiling.bonus}</span>
      </div>
      <div className="ceiling-ko">
        <span className="ceiling-ko-lab">Knockout <b>+{ceiling.knockout}</b></span>
        <div className="ceiling-ko-phases">
          {ceiling.knockoutByPhase.map((p) => (
            <span className="ceiling-phase" key={p.label}>
              <i>{p.label}</i> +{p.pts}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
