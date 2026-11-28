import { resultColor, type ResultTone } from "@/lib/type-roles";

/** The coloured verdict word; colour never stands alone (spec 2026-11-28 coherent UX §4.4). */
export function ResultChip({ tone, word }: { tone: ResultTone; word: string }) {
	const c = resultColor(tone);
	return (
		<span data-testid="result-chip" data-tone={tone} className="rounded px-1.5 py-0.5 font-ui text-sm font-medium normal-case tracking-normal" style={{ color: c, background: `color-mix(in oklch, ${c} 15%, transparent)` }}>
			{word}
		</span>
	);
}
