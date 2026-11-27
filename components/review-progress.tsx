"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { handoffOf, type DeckBlock, type TodayBlock } from "@/src/core";

/** Concepts runs in Claude Code (/warmup) until the owner rules on the grader test; flipping this one constant ships the deck in the app. */
export const CONCEPTS_ENABLED = false;

const COMPACT_BELOW = 560;
const MAX_CELLS = 24;
const WARMUP = "Concepts · /warmup in Claude Code";

type DeckName = "problems" | "concepts";

function Bar({ deck }: { deck: DeckBlock }) {
	const cells = Math.max(1, Math.min(deck.plan, MAX_CELLS));
	const filled = deck.plan > MAX_CELLS ? Math.round((Math.min(deck.done, deck.plan) / deck.plan) * cells) : Math.min(deck.done, cells);
	return (
		<span className="inline-flex items-center gap-px" aria-hidden="true">
			{Array.from({ length: cells }, (_, i) => (
				<span
					key={i}
					data-testid="review-cell"
					data-filled={i < filled}
					className={cn("h-2 w-1.5 rounded-[1px]", i < filled ? "bg-foreground" : "bg-muted-foreground/25")}
				/>
			))}
		</span>
	);
}

const NAME: Record<DeckName, string> = { problems: "Problems", concepts: "Concepts" };

/** The quiet line while reviewing (design §6.2): no colours, no percentages. */
export function ReviewProgress({
	today,
	error,
	deck = "problems",
	chatDate,
	compact,
	conceptsEnabled = CONCEPTS_ENABLED,
}: {
	today: TodayBlock | null;
	error?: string;
	deck?: DeckName;
	/** The chat's local date; a different `today.date` means midnight passed. */
	chatDate?: string;
	/** Forces the layout; absent, the line measures its own width. */
	compact?: boolean;
	conceptsEnabled?: boolean;
}) {
	const ref = useRef<HTMLDivElement>(null);
	const [narrow, setNarrow] = useState(false);
	useEffect(() => {
		const el = ref.current;
		if (!el || typeof ResizeObserver === "undefined") return;
		const ro = new ResizeObserver(() => setNarrow(el.clientWidth < COMPACT_BELOW));
		ro.observe(el);
		return () => ro.disconnect();
	}, []);
	const line = "font-ui text-xs text-muted-foreground";
	if (!today) {
		return error ? (
			<div data-testid="review-progress" className={cn(line, "px-4 pt-3")}>
				Review unavailable: {error}
			</div>
		) : null;
	}
	if (chatDate && today.date !== chatDate) {
		return (
			<div data-testid="review-progress" className={cn(line, "px-4 pt-3")}>
				new day · Start review for today
			</div>
		);
	}
	const cur = today[deck];
	const other: DeckName = deck === "problems" ? "concepts" : "problems";
	const otherOff = other === "concepts" && !conceptsEnabled;
	const isCompact = compact ?? narrow;
	if (cur.state === "empty") {
		return (
			<div data-testid="review-progress" className={cn(line, "px-4 pt-3")}>
				Nothing due today
			</div>
		);
	}
	const title = `${cur.recalled} recalled · ${cur.helped} helped · ${cur.missed} missed`;
	const tail = cur.state === "plan_done" ? "plan done · k for more" : `~${cur.minutes_left} min left`;
	if (isCompact) {
		const initial = (d: DeckName) => (d === "problems" ? "P" : "C");
		const o = today[other];
		const mid = otherOff ? "/warmup" : `${initial(other)} ${o.done}/${o.plan}`;
		const first = `${initial(deck)} ${cur.done}/${cur.plan}`;
		return (
			<div ref={ref} data-testid="review-progress" title={title} className={cn(line, "px-4 pt-3")}>
				{deck === "problems" ? `${first} · ${mid}` : `${mid} · ${first}`} · {cur.state === "plan_done" ? "plan done" : `~${cur.minutes_left} min`}
			</div>
		);
	}
	return (
		<div ref={ref} data-testid="review-progress" className={cn(line, "flex items-center justify-between gap-3 px-4 pt-3")}>
			<span className="flex min-w-0 items-center gap-2" title={title}>
				<span className="text-foreground">{NAME[deck]}</span>{" "}
				<Bar deck={cur} />{" "}
				<span className="tabular-nums">
					{cur.done} / {cur.plan}
				</span>{" "}
				<span>· {tail}</span>{" "}
			</span>
			<span className="shrink-0 opacity-60">
				{otherOff ? WARMUP : `${NAME[other]} ${today[other].done} / ${today[other].plan}`}
			</span>
		</div>
	);
}

/** The hand-off at the card that took Problems out of its plan (design §6.3): keys only. */
export function ReviewHandoff({ today, conceptsEnabled = CONCEPTS_ENABLED }: { today: TodayBlock; conceptsEnabled?: boolean }) {
	const h = handoffOf(today, conceptsEnabled);
	if (!h) return null;
	const enter = h.concepts ? "Enter start" : "Enter finish";
	return (
		<div data-testid="review-handoff" className="flex flex-col gap-0.5 font-ui text-xs text-muted-foreground">
			<div>
				<span className="text-foreground">Problems</span> {h.done} done in {h.minutes} min ·{" "}
				<span className="text-emerald-500">{h.recalled} recalled</span> · <span className="text-amber-500">{h.helped} helped</span> ·{" "}
				<span className="text-destructive">{h.missed} missed</span>
			</div>
			<div className="flex flex-wrap items-baseline justify-between gap-x-4">
				<span>
					{h.concepts ? (
						<>
							<span className="text-foreground">Concepts</span> {h.concepts.cards} cards · ~{h.concepts.minutes} min
						</>
					) : (
						WARMUP
					)}
				</span>
				<span>
					{enter}
					{h.moreProblems ? " · k more problems" : ""} · q stop
				</span>
			</div>
		</div>
	);
}
