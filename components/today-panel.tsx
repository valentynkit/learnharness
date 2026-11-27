"use client";

import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import type { DeckBlock, TodayBlock, WeekBlock } from "@/src/core";
import { CONCEPTS_ENABLED } from "@/components/review-progress";

const SHORT_BELOW = 700;
const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** Today's numbers and the week's dots from the CLI; `error` is the first stderr line when it failed. */
export function useTodayData(): { today: TodayBlock | null; week: WeekBlock | null; error: string } {
	const [today, setToday] = useState<TodayBlock | null>(null);
	const [week, setWeek] = useState<WeekBlock | null>(null);
	const [error, setError] = useState("");
	useEffect(() => {
		let live = true;
		const get = async <T,>(url: string, set: (v: T) => void) => {
			try {
				const res = await fetch(url, { cache: "no-store" });
				const json = (await res.json().catch(() => ({}))) as T & { error?: string };
				if (!live) return;
				if (res.ok) set(json);
				else setError(json.error ?? "the learn CLI failed");
			} catch {
				if (live) setError("the learn CLI failed");
			}
		};
		void get<TodayBlock>("/api/today", setToday);
		void get<WeekBlock>("/api/week", setWeek);
		return () => {
			live = false;
		};
	}, []);
	return { today, week, error };
}

function useShortWindow(): boolean {
	const [short, setShort] = useState(false);
	useEffect(() => {
		const read = () => setShort(window.innerHeight < SHORT_BELOW);
		read();
		window.addEventListener("resize", read);
		return () => window.removeEventListener("resize", read);
	}, []);
	return short;
}

function Cells({ deck }: { deck: DeckBlock }) {
	const cells = Math.max(1, Math.min(deck.plan, 15));
	const filled = deck.plan > 15 ? Math.round((Math.min(deck.done, deck.plan) / deck.plan) * cells) : Math.min(deck.done, cells);
	return (
		<span className="inline-flex items-center gap-px" aria-hidden="true">
			{Array.from({ length: cells }, (_, i) => (
				<span key={i} className={cn("h-2 w-1.5 rounded-[1px]", i < filled ? "bg-foreground" : "bg-muted-foreground/25")} />
			))}
		</span>
	);
}

const NAME = { problems: "Problems", concepts: "Concepts" } as const;

/** The home's Today panel (design §8): the week's days, today's two decks, one Start. */
export function TodayPanel({
	today,
	week,
	error,
	onStart,
	onProgress,
	busy,
	short,
	conceptsEnabled = CONCEPTS_ENABLED,
}: {
	today: TodayBlock | null;
	week: WeekBlock | null;
	error?: string;
	onStart: () => void;
	onProgress: () => void;
	busy?: boolean;
	/** Forces the collapsed layout; absent, the window height decides. */
	short?: boolean;
	conceptsEnabled?: boolean;
}) {
	const shortWindow = useShortWindow();
	const collapsed = short ?? shortWindow;
	const box = "mb-2 rounded-2xl border bg-card px-3 py-2 font-ui text-xs text-muted-foreground";
	if (!today) {
		return error ? (
			<div data-testid="today-panel" className={box}>
				Review unavailable: {error}
			</div>
		) : null;
	}
	const names = (conceptsEnabled ? ["problems", "concepts"] : ["problems"]) as ("problems" | "concepts")[];
	const decks = names.map((n) => today[n]);
	const states = decks.map((d) => d.state);
	const anyInPlan = states.includes("in_plan");
	const allEmpty = states.every((s) => s === "empty");
	const anyPlanDone = states.includes("plan_done");
	const minutes = decks.reduce((a, d) => a + d.minutes_left, 0);
	const cards = decks.reduce((a, d) => a + d.done, 0);
	const recalled = decks.reduce((a, d) => a + d.recalled, 0);
	const dots = week?.days.map((d, i) => `${DAYS[i]} ${d.review_day === null ? "·" : d.review_day ? "●" : "○"}`);
	const p = today.practice;
	const leet = p.logged > 0 ? (p.solved > 0 ? `${p.solved} solved today` : `${p.logged} logged today`) : null;

	let action: React.ReactNode = null;
	let status: React.ReactNode = null;
	if (allEmpty) status = "Nothing due today";
	else if (anyInPlan) {
		action = (
			<button type="button" data-testid="start-review" disabled={busy} onClick={onStart} className="rounded-sm border border-border bg-background px-3 py-1.5 text-foreground transition-colors hover:border-muted-foreground/50 hover:bg-accent cursor-pointer disabled:cursor-default disabled:opacity-50">
				{collapsed ? `Start review · ${decks.map((d) => `${d.done}/${d.plan}`).join(" · ")}` : `Start review · ~${minutes} min`}
			</button>
		);
	} else if (anyPlanDone) {
		status = "Plan done ✓";
		action = (
			<button type="button" data-testid="more-review" disabled={busy} onClick={onStart} className="text-muted-foreground transition-colors hover:text-foreground cursor-pointer disabled:cursor-default disabled:opacity-50">
				More
			</button>
		);
	} else status = `Review done · ${cards} cards · ${recalled} recalled`;

	return (
		<div data-testid="today-panel" className={cn(box, "flex flex-col gap-1.5")}>
			<div className="flex items-baseline justify-between gap-3">
				<span className="flex flex-wrap items-baseline gap-x-3">
					<span className="font-medium text-foreground">Today</span>
					{dots && <span>{dots.join(" ")}</span>}
				</span>
				<button type="button" data-testid="open-progress" onClick={onProgress} className="hover:text-foreground cursor-pointer">
					Progress
				</button>
			</div>
			{!collapsed && !allEmpty && (
				<div className="flex flex-wrap items-center gap-x-5 gap-y-1">
					{names.map((n) => (
						<span key={n} className="flex items-center gap-2">
							<span className="text-foreground">{NAME[n]}</span> <Cells deck={today[n]} />{" "}
							<span className="tabular-nums">
								{today[n].done} / {today[n].plan}
							</span>
						</span>
					))}
					{!conceptsEnabled && <span className="opacity-60">Concepts · /warmup in Claude Code</span>}
				</div>
			)}
			<div className="flex flex-wrap items-center justify-between gap-2">
				{status ? <span className="text-foreground">{status}</span> : <span />}
				{action}
			</div>
			{leet && (
				<div>
					<span className="text-foreground">LeetCode</span> {leet}
				</div>
			)}
		</div>
	);
}
