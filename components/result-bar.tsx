import { cn } from "@/lib/utils";
import type { DayDeck } from "@/src/core";

/** How a card or problem ended: colour carries it everywhere in the review UI. */
export type Outcome = "good" | "help" | "miss" | "todo";

export const OUTCOME_BG: Record<Outcome, string> = {
	good: "bg-[var(--result-good)]",
	help: "bg-[var(--result-help)]",
	miss: "bg-[var(--result-miss)]",
	todo: "bg-muted-foreground/25",
};

/** A deck's cards in result order: from memory, with help, missed. Buckets stay recalled/helped/missed in the JSON. */
export function outcomes(d: Pick<DayDeck, "recalled" | "helped" | "missed">): Outcome[] {
	return [...Array<Outcome>(d.recalled).fill("good"), ...Array<Outcome>(d.helped).fill("help"), ...Array<Outcome>(d.missed).fill("miss")];
}

/** One cell per card; `extra` cells (past today's set) follow after a thin divider. */
export function ResultBar({ set, extra = [], className }: { set: Outcome[]; extra?: Outcome[]; className?: string }) {
	const cell = (o: Outcome, i: number) => <span key={i} className={cn("h-3 w-2.5 shrink-0 rounded-[2px]", OUTCOME_BG[o])} />;
	return (
		<span className={cn("inline-flex flex-wrap items-center gap-0.5", className)} aria-hidden="true">
			{set.map(cell)}
			{extra.length > 0 && <span className="mx-1 h-4 w-px bg-border" />}
			{extra.map(cell)}
		</span>
	);
}

const sw = (o: Outcome, round?: boolean) => <span className={cn("inline-block size-2.5 shrink-0", round ? "rounded-full" : "rounded-[2px]", OUTCOME_BG[o])} />;

/** The line under any coloured bar. */
export function ResultLegend({ todo = false, className }: { todo?: boolean; className?: string }) {
	return (
		<span data-testid="result-legend" className={cn("flex flex-wrap items-center gap-x-3 gap-y-0.5", className)}>
			<span className="inline-flex items-center gap-1.5">{sw("good")}from memory</span>
			<span className="inline-flex items-center gap-1.5">{sw("help")}with help</span>
			<span className="inline-flex items-center gap-1.5">{sw("miss")}missed</span>
			{todo && <span className="inline-flex items-center gap-1.5">{sw("todo")}to do</span>}
		</span>
	);
}

/** Most problems a day shows as one dot each; past that, a dot and a number per outcome, so a tile never grows. */
export const MAX_DOTS = 5;

/** LeetCode outcomes: coloured alone / with hints / gave up. */
export function PracticeDots({ solved, helped, gave_up, className }: { solved: number; helped: number; gave_up: number; className?: string }) {
	const counts: [Outcome, number][] = [["good", solved], ["help", helped], ["miss", gave_up]];
	if (solved + helped + gave_up > MAX_DOTS) {
		return (
			<span data-testid="practice-counts" className={cn("inline-flex flex-wrap items-center gap-x-1.5 tabular-nums", className)}>
				{counts.map(([o, n]) => n > 0 && <span key={o} className="inline-flex items-center gap-0.5">{sw(o, true)}{n}</span>)}
			</span>
		);
	}
	const dots = counts.flatMap(([o, n]) => Array<Outcome>(n).fill(o));
	return (
		<span className={cn("inline-flex flex-wrap items-center gap-0.5", className)} aria-hidden="true">
			{dots.map((o, i) => (
				<span key={i}>{sw(o, true)}</span>
			))}
		</span>
	);
}

export function PracticeLegend({ className }: { className?: string }) {
	return (
		<span className={cn("flex flex-wrap items-center gap-x-3 gap-y-0.5", className)}>
			<span className="text-muted-foreground">LeetCode:</span>
			<span className="inline-flex items-center gap-1.5">{sw("good", true)}alone</span>
			<span className="inline-flex items-center gap-1.5">{sw("help", true)}with hints</span>
			<span className="inline-flex items-center gap-1.5">{sw("miss", true)}gave up</span>
		</span>
	);
}

/** "3 logged: 1 solved alone · 1 with hints · 1 gave up", zero parts left out. */
export function practiceSentence(p: { logged: number; solved: number; helped: number; gave_up: number }): string {
	const parts = [p.solved && `${p.solved} solved alone`, p.helped && `${p.helped} with hints`, p.gave_up && `${p.gave_up} gave up`].filter(Boolean);
	return `${p.logged} logged${parts.length ? `: ${parts.join(" · ")}` : ""}`;
}
