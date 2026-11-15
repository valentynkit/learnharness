import type { FlashResultDetails } from "@/src/core";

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

/** The centered line that closes a flash run. */
export function FlashEndLine({ data }: { data: { items: number; minutes: number } }) {
	return (
		<div data-testid="flash-end-line" className="my-4 text-center font-ui text-xs text-muted-foreground">
			{data.items} items, {data.minutes} min · Warm-up next: /warmup in Claude Code
		</div>
	);
}
