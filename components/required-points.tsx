import { ROLE, resultColor } from "@/lib/type-roles";
import { GLOSSARY } from "@/src/core";

/** The required points as a checklist (concept cards v2): hit or missed, the point, the grader's note. */
export function RequiredPoints({ points }: { points: { point: string; hit: boolean; note: string }[] }) {
	return (
		<div className="flex flex-col gap-1.5">
			<div className={ROLE.label}>{GLOSSARY.requiredPoints}</div>
			<ul data-testid="reveal-points" className="flex flex-col gap-1.5">
				{points.map((p) => (
					<li key={p.point} data-testid="reveal-point" data-hit={p.hit} className={`max-w-[70ch] ${ROLE.reading}`}>
						<span className="mr-2 font-ui text-sm" style={{ color: resultColor(p.hit ? "good" : "miss") }}>
							{p.hit ? "✓ hit" : "✗ missed"}
						</span>
						{p.point}
						{p.note && <span className="text-foreground/80"> · {p.note}</span>}
					</li>
				))}
			</ul>
		</div>
	);
}
