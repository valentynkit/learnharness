"use client";

import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import { MODE, REWRITE_LINE, fmtMinutes, plural, type DeckBlock, type QuizBlock, type TodayBlock, type WeekBlock } from "@/src/core";
import { CONCEPTS_ENABLED } from "@/components/review-progress";
import { outcomes, PracticeDots, practiceSentence, ResultBar, ResultLegend, type Outcome } from "@/components/result-bar";

const SHORT_BELOW = 700;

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

const NAME = { problems: MODE.problemCards, concepts: MODE.conceptCards } as const;
/** What "today's set" means, with the configured minutes when the CLI sends them. */
function setHint(t: TodayBlock): string {
	const p = t.problems.budget_minutes;
	const c = t.concepts.budget_minutes;
	const fit = p && c ? `${p} min (problems) / ${c} min (concepts)` : "your daily minutes";
	return `As many cards as fit in ${fit} at your usual pace. More are optional.`;
}

/** A deck's bar cells: today's set first (results, then to do), cards past the set after the divider. */
export function deckCells(d: DeckBlock): { set: Outcome[]; extra: Outcome[] } {
	const results = outcomes(d);
	const set = results.slice(0, d.plan);
	while (set.length < d.plan) set.push("todo");
	return { set, extra: results.slice(d.plan) };
}

function deckText(d: DeckBlock, hint: string): React.ReactNode {
	if (d.state === "empty") return "nothing due";
	if (d.state === "paused") return REWRITE_LINE;
	const extra = Math.max(0, d.done - d.plan);
	if (d.state === "in_plan") return <>{d.done} of {d.plan} in <span title={hint}>today's set</span></>;
	return (
		<>
			<span className="text-foreground">✓ {Math.min(d.done, d.plan)} of {d.plan} done</span>
			{extra > 0 && ` · ${extra} extra`}
		</>
	);
}

/** The home's Daily review panel (design §16.3): today's two decks as coloured bars, one Start. */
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
	const box = "@container mb-2 rounded-2xl border bg-card px-4 py-3 font-ui text-xs text-muted-foreground";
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
	const minutes = decks.reduce((a, d) => a + d.minutes_left, 0);
	const cards = decks.reduce((a, d) => a + d.done, 0);
	const left = decks.reduce((a, d) => a + d.left, 0);
	const spent = Math.round(decks.reduce((a, d) => a + d.secs, 0) / 60);
	const elapsed = week?.days.filter((d) => d.review_day !== null).length ?? 0;
	const p = today.practice;
	const q = today.quiz;
	const button = "rounded-sm border border-border bg-background px-3 py-1.5 text-foreground transition-colors hover:border-muted-foreground/50 hover:bg-accent cursor-pointer disabled:cursor-default disabled:opacity-50";

	let title: React.ReactNode = "Daily review";
	let right: React.ReactNode = null;
	let status: React.ReactNode = null;
	let action: React.ReactNode = null;
	if (allEmpty) title = <>Daily review <span className="font-normal text-muted-foreground">· nothing due today</span></>;
	else if (anyInPlan) {
		right = `${fmtMinutes(minutes)} left`;
		action = (
			<button type="button" data-testid="start-review" disabled={busy} onClick={onStart} className={button}>
				{collapsed ? `Start review · ${decks.map((d) => `${d.done} of ${d.plan}`).join(" · ")}` : "Start review"}
			</button>
		);
	} else {
		title = <>Daily review <span className="font-normal text-foreground">✓ done · {cards} cards · {spent} min</span></>;
		if (left > 0) {
			status = <span title={setHint(today)}>Today's set done · more are optional</span>;
			action = (
				<button type="button" data-testid="more-review" disabled={busy} onClick={onStart} className="text-muted-foreground transition-colors hover:text-foreground cursor-pointer disabled:cursor-default disabled:opacity-50">
					Review more (optional)
				</button>
			);
		}
	}

	return (
		<div data-testid="today-panel" className={cn(box, "flex flex-col gap-2")}>
			<div className="flex items-baseline justify-between gap-3">
				<span className="text-sm font-medium text-foreground">{title}</span>
				{right && <span className="tabular-nums">{right}</span>}
			</div>
			{!collapsed && !allEmpty && (
				<div className="flex flex-col gap-1.5">
					{names.map((n) => {
						const d = today[n];
						const c = deckCells(d);
						return (
							<div key={n} className="flex flex-wrap items-center gap-x-3 gap-y-1">
								<span className="w-[6.75rem] shrink-0 text-foreground">{NAME[n]}</span>
								<ResultBar set={c.set} extra={c.extra} className="order-last basis-full @md:order-none @md:basis-auto @md:flex-1" />
								<span className="ml-auto tabular-nums">{deckText(d, setHint(today))}</span>
							</div>
						);
					})}
					{!conceptsEnabled && <span className="opacity-60">Concept cards · off</span>}
					<ResultLegend todo className="mt-0.5" />
				</div>
			)}
			{(status || action) && (
				<div className="flex flex-wrap items-center justify-between gap-2">
					{status ? <span>{status}</span> : <span />}
					{action}
				</div>
			)}
			<div className="flex flex-wrap items-baseline justify-between gap-x-3 border-t pt-2">
				<span>
					<span className="text-foreground">This week</span>
					{week && <span className="ml-3">reviewed on {week.total.review_days} of {elapsed} days</span>}
				</span>
				<button type="button" data-testid="open-progress" onClick={onProgress} className="hover:text-foreground cursor-pointer">
					Week →
				</button>
			</div>
			{q && q.items > 0 && (
				<div title="Quiz items graded in the app today." className="flex flex-wrap items-center gap-x-3">
					<span className="text-foreground">{MODE.quiz} today</span>
					<PracticeDots solved={q.right} helped={q.partly} gave_up={q.missed} />
					<span>{quizSentence(q)}</span>
				</div>
			)}
			{p.logged > 0 && (
				<div title="Problems logged with `learn log` in your LeetCode session today." className="flex flex-wrap items-center gap-x-3">
					<span className="text-foreground">LeetCode today</span>
					<PracticeDots solved={p.solved} helped={p.helped} gave_up={p.gave_up} />
					<span>{practiceSentence(p)}</span>
				</div>
			)}
		</div>
	);
}

/** "3 items · 1 right · 1 confident error" (spec 2026-11-28 coherent UX §5.2). */
export function quizSentence(q: QuizBlock): string {
	const errors = q.confident_errors ? ` · ${plural(q.confident_errors, "confident error")}` : "";
	return `${plural(q.items, "item")} · ${q.right} right${errors}`;
}
