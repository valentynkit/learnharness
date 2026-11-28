import { ReviewNote } from "@/components/review-note";
import { ratingMeta, reviewEndLines, type ConceptResultDetails, type FlashResultDetails, type ReviewSummary } from "@/src/core";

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
		<div>
			<div data-testid="flash-card-line" className="flex items-baseline gap-2 font-ui text-xs text-muted-foreground">
				<span style={{ color: `var(--rate-${ratingMeta(d.answer.rating).tone === "none" ? (d.answer.correct ? "good" : "again") : ratingMeta(d.answer.rating).tone})` }}>{d.answer.correct ? "✓" : "✗"}</span>
				<span className="min-w-0 truncate">{cut(d.item.gist)}</span>
				<span className="shrink-0 text-foreground">{d.answer.title}</span>
			</div>
			{d.answer.correct && <div className="pl-4"><ReviewNote note={d.note} /></div>}
		</div>
	);
}

/** The centered line that closes a flash run; a Review closes with its day's numbers. */
export function FlashEndLine({ data }: { data: { items: number; minutes: number; review?: ReviewSummary; notice?: string } }) {
	if (data.review) {
		const [first, ...rest] = reviewEndLines(data.review);
		return (
			<div data-testid="flash-end-line" className="my-4 text-center font-ui text-xs text-muted-foreground">
				{data.notice && <div>{data.notice}</div>}
				<div>{first}</div>
				{rest.map((l) => (
					<div key={l}>{l}</div>
				))}
			</div>
		);
	}
	return (
		<div data-testid="flash-end-line" className="my-4 text-center font-ui text-xs text-muted-foreground">
			{data.notice && <div>{data.notice}</div>}
			<div>{data.items} {data.items === 1 ? "item" : "items"}, {data.minutes} min</div>
			
		</div>
	);
}

/** A concept card's transcript line: the rating, and the miss when graded; `ungraded` when the grader was out. */
export function ConceptCardLine({ output }: { output: unknown }) {
	const d = output as ConceptResultDetails | undefined;
	if (!d || d.ended) return null;
	const g = d.graded;
	const good = g && (g.outcome === "solved" || g.outcome === "solved_with_hints");
	return (
		<div>
			<div data-testid="concept-card-line" className="flex items-baseline gap-2 font-ui text-xs text-muted-foreground">
				<span style={g ? { color: `var(--rate-${ratingMeta(g.rating).tone === "none" ? (good ? "good" : "again") : ratingMeta(g.rating).tone})` } : undefined}>{good ? "✓" : g ? "✗" : "…"}</span>
				<span className="min-w-0 truncate">{cut(d.pose.probe)}</span>
				<span className="shrink-0 text-foreground">{g ? g.title : "ungraded"}</span>
			</div>
			{good && <div className="pl-4"><ReviewNote note={d.note} /></div>}
		</div>
	);
}

/** A deck pose message holds only its card; it needs no assistant shell. */
export function isFlashOnly(parts: readonly { type: string }[]): boolean {
	return parts.length > 0 && parts.every((p) => p.type === "tool-flash" || p.type === "tool-concept");
}

/** The transcript face of a deck pose: the answered card line, nothing while pending. */
export function FlashPoseRow({ parts }: { parts: readonly { type: string; state?: string; output?: unknown }[] }) {
	return (
		<>
			{parts.map((p, i) =>
				p.state !== "output-available" ? null : p.type === "tool-concept" ? <ConceptCardLine key={i} output={p.output} /> : <FlashCardLine key={i} output={p.output} />,
			)}
		</>
	);
}
