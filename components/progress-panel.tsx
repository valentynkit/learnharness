"use client";

import { useEffect, useRef } from "react";
import { useBackdropDismiss } from "@/components/backdrop-dismiss";
import { cn } from "@/lib/utils";
import { GLOSSARY, MODE, type DayDeck, type QuizBlock, type WeekBlock, type WeekDay } from "@/src/core";
import { OUTCOME_BG, PracticeDots, PracticeLegend, ResultLegend, type Outcome } from "@/components/result-bar";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const dayName = (iso: string) => `${WEEKDAYS[new Date(`${iso}T00:00:00Z`).getUTCDay()]} ${Number(iso.slice(8, 10))}`;
const month = (iso: string) => MONTHS[Number(iso.slice(5, 7)) - 1]!;

/** "This week · Mon 23 – Sun 29 Nov"; across a month end both months are named. */
export function weekTitle(week: WeekBlock): string {
	const a = month(week.start);
	const b = month(week.end);
	return `This week · ${dayName(week.start)}${a === b ? "" : ` ${a}`} – ${dayName(week.end)} ${b}`;
}

const sum = (d: DayDeck, e: DayDeck): DayDeck => ({ done: d.done + e.done, recalled: d.recalled + e.recalled, helped: d.helped + e.helped, missed: d.missed + e.missed, confident_errors: d.confident_errors + e.confident_errors });

/** One day's cards (problems and concepts together) and LeetCode problems, plus the hover sentence. */
export function dayTile(day: WeekDay): { cards: DayDeck; empty: boolean; future: boolean; hover: string } {
	const cards = sum(day.problems, day.concepts);
	const p = day.practice;
	const future = day.review_day === null;
	const parts = [cards.recalled && `${cards.recalled} from memory`, cards.helped && `${cards.helped} with help`, cards.missed && `${cards.missed} missed`].filter(Boolean);
	const lc = [p.solved && `${p.solved} alone`, p.helped && `${p.helped} with hints`, p.gave_up && `${p.gave_up} gave up`].filter(Boolean);
	const q = day.quiz;
	const quiz = q && q.items ? `${MODE.quiz} ${q.items} (${[q.right && `${q.right} right`, q.partly && `${q.partly} partly`, q.missed && `${q.missed} missed`].filter(Boolean).join(", ")})` : "";
	const hover = [cards.done ? `${cards.done} cards (${parts.join(", ")})` : "no cards", p.logged ? `LeetCode ${p.logged} (${lc.join(", ")})` : "", quiz].filter(Boolean).join(" · ");
	return { cards, empty: cards.done === 0 && p.logged === 0 && !q?.items, future, hover: `${dayName(day.date)}: ${hover}` };
}

export type StatRow = { label: string; why: string; now: string; last: string; alert?: string[] };

const pct = (n: number, of: number) => (of ? ` (${Math.round((n / of) * 100)}%)` : "");
const lc = (p: { logged: number; solved: number; helped: number; gave_up: number }) => `${p.logged} logged: ${p.solved} alone · ${p.helped} with hints · ${p.gave_up} gave up`;
const lcShort = (p: { logged: number; solved: number; helped: number; gave_up: number }) => `${p.logged}: ${p.solved} · ${p.helped} · ${p.gave_up}`;
const quizLine = (q: QuizBlock) => `${q.items} items: ${q.right} right · ${q.partly} partly · ${q.missed} missed`;
const elapsedDays = (w: WeekBlock) => w.days.filter((d) => d.date <= w.today).length;

/** The stats rows (design §16.4) from `learn week --json`; `last` is last week's block. */
export function statRows(week: WeekBlock, last: WeekBlock | null): StatRow[] {
	const t = week.total;
	const l = last?.total;
	const elapsed = elapsedDays(week);
	const errors = t.confident_errors;
	const lastErrors = l?.confident_errors.length;
	return [
		{ label: "Days you reviewed", why: "", now: `${t.review_days} of ${elapsed} so far`, last: l && last ? `${l.review_days} of ${elapsedDays(last)}` : "" },
		{ label: "Days you finished the daily set", why: "all problem cards in the set and 3+ concept cards", now: String(t.plan_days), last: l ? String(l.plan_days) : "" },
		{ label: "Answered from memory", why: "without the options or a hint", now: `${t.recall_rate.recalled} of ${t.recall_rate.of}${pct(t.recall_rate.recalled, t.recall_rate.of)}`, last: l ? `${l.recall_rate.recalled} of ${l.recall_rate.of}${pct(l.recall_rate.recalled, l.recall_rate.of)}` : "" },
		{ label: "Right while sure (80%+)", why: "is your confidence trustworthy", now: `${t.calibration.right} of ${t.calibration.of}`, last: l ? `${l.calibration.right} of ${l.calibration.of}` : "" },
		{
			label: "Wrong while sure (80%+)",
			why: "the misses most worth fixing",
			now: errors.length ? String(errors.length) : "none",
			last: lastErrors === undefined ? "" : lastErrors ? String(lastErrors) : "none",
			alert: errors.map((e) => e.title),
		},
		{ label: "Time per concept card", why: "", now: `${t.concept_pace} s · aim under 150 s`, last: l && l.concept_pace ? `${l.concept_pace} s` : "" },
		{ label: "LeetCode", why: "", now: lc(t.practice), last: l ? lcShort(l.practice) : "" },
		...(t.quiz ? [{ label: MODE.quiz, why: `graded quiz items; ${GLOSSARY.dontKnow} counts as missed`, now: quizLine(t.quiz), last: l?.quiz ? quizLine(l.quiz) : "" }] : []),
	];
}

function Tile({ day, today, max }: { day: WeekDay; today: boolean; max: number }) {
	const t = dayTile(day);
	const segs: [Outcome, number][] = [["good", t.cards.recalled], ["help", t.cards.helped], ["miss", t.cards.missed]];
	const p = day.practice;
	return (
		<div title={t.future ? undefined : t.hover} data-testid="day-tile" data-today={today || undefined} className={cn("flex min-w-0 flex-col gap-1.5 rounded-lg border px-1.5 py-2 text-xs", today ? "border-foreground ring-1 ring-foreground" : "border-border", t.future && "opacity-40")}>
			<span className={cn("flex flex-col @lg:block", today ? "font-medium text-foreground" : "text-muted-foreground")}>{dayName(day.date).split(" ").map((w, i) => <span key={i} className={i ? "@lg:ml-1" : ""}>{w}</span>)}</span>
			{t.future ? (
				<span className="h-8" />
			) : t.empty ? (
				<span className="h-8 text-muted-foreground">–</span>
			) : (
				<>
					<span className="flex h-3 w-full">
						<span className="flex h-3 gap-px overflow-hidden rounded-[2px]" style={{ width: `${Math.max(12, (t.cards.done / max) * 100)}%` }}>
							{segs.map(([o, n]) => n > 0 && <span key={o} className={cn("h-3", OUTCOME_BG[o])} style={{ flexGrow: n }} />)}
						</span>
					</span>
					<span className="tabular-nums text-muted-foreground">{t.cards.done ? <><span className="hidden @lg:inline">cards </span>{t.cards.done}</> : <span className="@lg:hidden">0</span>}</span>
					{p.logged > 0 && (
						<span className="flex flex-wrap items-center gap-x-1">
							<span className="text-muted-foreground">LC</span>
							<PracticeDots solved={p.solved} helped={p.helped} gave_up={p.gave_up} />
						</span>
					)}
				</>
			)}
		</div>
	);
}

/** A modal over home: this week day by day, then against last week. Esc, Close or a click on the backdrop closes it; focus returns to where it came from. */
export function ProgressPanel({ week, last, error, onClose }: { week: WeekBlock | null; last: WeekBlock | null; error?: string; onClose: () => void }) {
	const panel = useRef<HTMLDivElement>(null);
	const backdropDismiss = useBackdropDismiss(onClose);
	useEffect(() => {
		const from = document.activeElement as HTMLElement | null;
		panel.current?.focus();
		const onKey = (e: KeyboardEvent) => {
			if (e.key !== "Escape") return;
			// One Esc: claimed here so the global handler does not also act on it.
			e.preventDefault();
			e.stopPropagation();
			onClose();
		};
		document.addEventListener("keydown", onKey);
		return () => {
			document.removeEventListener("keydown", onKey);
			const back = from?.isConnected ? from : document.querySelector<HTMLElement>('[data-testid="open-progress"]');
			back?.focus();
		};
	}, [onClose]);
	const max = week ? Math.max(1, ...week.days.map((d) => sum(d.problems, d.concepts).done)) : 1;
	return (
		<div data-testid="progress-panel" className="fixed inset-0 z-50 flex items-center justify-center bg-background/90 p-4 backdrop-blur-sm" {...backdropDismiss}>
			<div ref={panel} role="dialog" aria-modal="true" aria-label="This week" tabIndex={-1} className="@container max-h-full w-full max-w-[46rem] overflow-y-auto rounded-2xl border bg-card p-4 font-ui text-sm shadow-xl outline-none">
				<div className="mb-3 flex items-baseline justify-between gap-3">
					<span className="font-medium">{week ? weekTitle(week) : "This week"}</span>
					<button type="button" onClick={onClose} className="shrink-0 rounded-sm border border-border px-2 py-0.5 text-xs text-muted-foreground transition-colors hover:border-muted-foreground/50 hover:text-foreground cursor-pointer">
						Close · Esc
					</button>
				</div>
				{error && !week ? (
					<p className="text-xs text-muted-foreground">Review unavailable: {error}</p>
				) : week ? (
					<>
						<div className="grid grid-cols-7 gap-1.5">
							{week.days.map((d) => (
								<Tile key={d.date} day={d} today={d.date === week.today} max={max} />
							))}
						</div>
						<div className="mt-2 flex flex-wrap items-center justify-between gap-x-6 gap-y-1 text-xs text-muted-foreground">
							<ResultLegend />
							<PracticeLegend />
						</div>
						<dl className="mt-4 grid grid-cols-1 gap-y-3 border-t pt-3 @xl:grid-cols-[16rem_minmax(0,1fr)_7rem] @xl:items-baseline @xl:gap-x-4 @lg:gap-y-2.5">
							<span className="hidden @xl:block" />
							<span className="hidden text-xs text-muted-foreground @xl:block">this week</span>
							<span className="hidden text-xs text-muted-foreground @xl:block">{last ? "last week" : ""}</span>
							{statRows(week, last).map((r) => {
								const bad = r.alert && r.alert.length > 0;
								return (
									<div key={r.label} className="flex flex-col gap-0.5 @xl:col-span-3 @xl:grid @xl:grid-cols-subgrid @xl:items-baseline">
										<dt className="min-w-0">
											<div>{r.label}</div>
											{r.why && <div className="text-xs text-muted-foreground">{r.why}</div>}
										</dt>
										<dd className={cn("min-w-0 tabular-nums @xl:pr-3", bad && "text-[var(--result-miss)]")}>
											{r.now}
											{bad && <div className="text-xs">{r.alert!.join(", ")}</div>}
										</dd>
										{r.last && <dd className="min-w-0 text-xs tabular-nums text-muted-foreground"><span className="@xl:hidden">last week: </span>{r.last}</dd>}
									</div>
								);
							})}
						</dl>
					</>
				) : (
					<p className="text-xs text-muted-foreground">Loading…</p>
				)}
			</div>
		</div>
	);
}
