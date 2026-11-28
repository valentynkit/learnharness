import { ROLE } from "@/lib/type-roles";

/** The centred close of a run, the same shape for Learn, Quiz and Review: "<Mode> done · ...". */
export function EndMarker({ mode, lines, next }: { mode: string; lines: string[]; next?: string }) {
	const [first, ...rest] = lines;
	return (
		<div data-testid="end-marker" className={`my-4 text-center ${ROLE.chrome}`}>
			<div>{first ? `${mode} done · ${first}` : `${mode} done`}</div>
			{rest.map((l) => (
				<div key={l}>{l}</div>
			))}
			{next && <div className="text-foreground/80">{next}</div>}
		</div>
	);
}
