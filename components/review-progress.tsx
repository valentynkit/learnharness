"use client";

import { useEffect, useRef, useState } from "react";
import { Notice } from "@/components/kit";
import { cn } from "@/lib/utils";
import { MODE, fmtMinutes, handoffOf, REWRITE_LINE, switchOf, type DeckBlock, type TodayBlock } from "@/src/core";

/** The Concepts deck in the Review dock; false turns it off (the slot then reads "Concept cards · off"). */
export const CONCEPTS_ENABLED = true;

const COMPACT_BELOW = 560;
const MAX_CELLS = 24;
const CONCEPTS_OFF = `${MODE.conceptCards} · off`;

type DeckName = "problems" | "concepts";

/** In plan: "3 of 10 in today's set"; past it: "10 · set done" (never "10 of 8"). */
export function countText(d: DeckBlock): string {
	return d.state === "in_plan" ? `${d.done} of ${d.plan} in today's set` : `${d.done} · set done`;
}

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

const NAME: Record<DeckName, string> = { problems: MODE.problemCards, concepts: MODE.conceptCards };

/** The quiet line while reviewing (design §6.2): no colours, no percentages. */
export function ReviewProgress({
	today,
	error,
	deck = "problems",
	chatDate,
	onStartReview,
	compact,
	conceptsEnabled = CONCEPTS_ENABLED,
}: {
	today: TodayBlock | null;
	error?: string;
	deck?: DeckName;
	/** The chat's local date; a different `today.date` means midnight passed. */
	chatDate?: string;
	/** A stale Review chat's next action: open today's Review. One start at a time; a rejection shows. */
	onStartReview?: () => Promise<void>;
	/** Forces the layout; absent, the line measures its own width. */
	compact?: boolean;
	conceptsEnabled?: boolean;
}) {
	const ref = useRef<HTMLDivElement>(null);
	const [narrow, setNarrow] = useState(false);
	const starting = useRef(false);
	const [startFailed, setStartFailed] = useState(false);
	const startReview = () => {
		if (!onStartReview || starting.current) return;
		starting.current = true;
		setStartFailed(false);
		onStartReview()
			.catch(() => setStartFailed(true))
			.finally(() => {
				starting.current = false;
			});
	};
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
			<div data-testid="review-progress" className="px-4 pt-3">
				<Notice level="info" text="A new day." action={onStartReview ? { label: "Start review", onClick: startReview } : undefined} />
				{startFailed && <Notice level="error" text="Could not start the review. Try again, or start it from home." />}
				{!onStartReview && <span className={line}> Start review</span>}
			</div>
		);
	}
	const cur = today[deck];
	const other: DeckName = deck === "problems" ? "concepts" : "problems";
	const otherOff = other === "concepts" && !conceptsEnabled;
	const isCompact = compact ?? narrow;
	if (cur.state === "paused") {
		return (
			<div data-testid="review-progress" className={cn(line, "px-4 pt-3")}>
				{REWRITE_LINE}
			</div>
		);
	}
	if (cur.state === "empty") {
		return (
			<div data-testid="review-progress" className={cn(line, "px-4 pt-3")}>
				Nothing due today
			</div>
		);
	}
	const title = `${cur.recalled} from memory · ${cur.helped} with help · ${cur.missed} missed`;
	const sw = switchOf(today, deck, conceptsEnabled);
	const tail = cur.state === "plan_done" ? `Today's set done · k more${sw ? ` · d ${sw.name}` : ""}` : `${fmtMinutes(cur.minutes_left)} left`;
	if (isCompact) {
		const initial = (d: DeckName) => (d === "problems" ? "P" : "C");
		const o = today[other];
		const mid = otherOff ? "C off" : o.state === "paused" ? "C paused" : `${initial(other)} ${o.done}/${o.plan}`;
		const first = `${initial(deck)} ${cur.done}/${cur.plan}`;
		return (
			<div ref={ref} data-testid="review-progress" title={title} className={cn(line, "px-4 pt-3")}>
				{deck === "problems" ? `${first} · ${mid}` : `${mid} · ${first}`} · {cur.state === "plan_done" ? "set done" : fmtMinutes(cur.minutes_left)}
			</div>
		);
	}
	return (
		<div ref={ref} data-testid="review-progress" className={cn(line, "flex items-center justify-between gap-3 px-4 pt-3")}>
			<span className="flex min-w-0 items-center gap-2" title={title}>
				<span className="text-foreground">{NAME[deck]}</span>{" "}
				<Bar deck={cur} />{" "}
				<span className="tabular-nums">{countText(cur)}</span>{" "}
				<span>· {tail}</span>{" "}
			</span>
			<span className="shrink-0 opacity-60">
				{otherOff ? CONCEPTS_OFF : today[other].state === "paused" ? REWRITE_LINE : `${NAME[other]} ${today[other].state === "in_plan" ? `${today[other].done} of ${today[other].plan}` : `${today[other].done} · set done`}`}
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
				<span className="text-foreground">{MODE.problemCards}</span> {h.done} done in {h.minutes} min ·{" "}
				<span className="text-[var(--result-good)]">{h.recalled} from memory</span> · <span className="text-[var(--result-help)]">{h.helped} with help</span> ·{" "}
				<span className="text-[var(--result-miss)]">{h.missed} missed</span>
			</div>
			<div className="flex flex-wrap items-baseline justify-between gap-x-4">
				<span>
					{h.concepts ? (
						<>
							<span className="text-foreground">{MODE.conceptCards} next</span> {h.concepts.cards} in today's set · {fmtMinutes(h.concepts.minutes)}
						</>
					) : today.concepts.state === "paused" ? (
						REWRITE_LINE
					) : (
						CONCEPTS_OFF
					)}
				</span>
				<span>
					{enter}
					{h.moreProblems ? " · k more problem cards" : ""} · q stop
				</span>
			</div>
		</div>
	);
}
