import { reviewEndLines, type FlashResultDetails, type ReviewSummary } from "@/src/core";

const GIST_CUT = 90;

const cut = (text: string) => {
	const one = text.split("\n")[0]!.trim();
	return one.length > GIST_CUT ? `${one.slice(0, GIST_CUT - 1)}…` : one;
};

/** One transcript line for an answered flash card. */
export function FlashCardLine({ output }: { output: unknown }) {
	const d = output as FlashResultDetails | undefined;
	if (!d?.answer) return null;
	return (
		<div data-testid="flash-card-line" className="flex items-baseline gap-2 font-ui text-xs text-muted-foreground">
			<span className={d.answer.correct ? "text-emerald-500" : "text-destructive"}>{d.answer.correct ? "✓" : "✗"}</span>
			<span className="min-w-0 truncate">{cut(d.item.gist)}</span>
			<span className="shrink-0 text-foreground">{d.answer.title}</span>
		</div>
	);
}

/** The centered line that closes a flash run; a Review closes with its day's numbers. */
export function FlashEndLine({ data }: { data: { items: number; minutes: number; review?: ReviewSummary } }) {
	if (data.review) {
		const [first, ...rest] = reviewEndLines(data.review);
		return (
			<div data-testid="flash-end-line" className="my-4 text-center font-ui text-xs text-muted-foreground">
				<div>{first}</div>
				{rest.map((l) => (
					<div key={l}>{l}</div>
				))}
			</div>
		);
	}
	return (
		<div data-testid="flash-end-line" className="my-4 text-center font-ui text-xs text-muted-foreground">
			<div>{data.items} {data.items === 1 ? "item" : "items"}, {data.minutes} min</div>
			<div>Warm-up next: /warmup in Claude Code</div>
		</div>
	);
}

/** A flash pose message holds only its card; it needs no assistant shell. */
export function isFlashOnly(parts: readonly { type: string }[]): boolean {
	return parts.length > 0 && parts.every((p) => p.type === "tool-flash");
}

/** The transcript face of a flash pose: the answered card line, nothing while pending. */
export function FlashPoseRow({ parts }: { parts: readonly { type: string; state?: string; output?: unknown }[] }) {
	return <>{parts.map((p, i) => (p.state === "output-available" ? <FlashCardLine key={i} output={p.output} /> : null))}</>;
}
