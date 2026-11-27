"use client";

import { useEffect } from "react";
import type { WeekBlock } from "@/src/core";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const part = (iso: string) => ({ d: Number(iso.slice(8, 10)), m: MONTHS[Number(iso.slice(5, 7)) - 1]! });

function range(start: string, end: string): string {
	const a = part(start);
	const b = part(end);
	return a.m === b.m ? `${a.d}–${b.d} ${b.m}` : `${a.d} ${a.m}–${b.d} ${b.m}`;
}

type Row = [label: string, now: string, last: string];

/** The Progress lines (design §9), from `learn week --json`; the last column is last week's. */
export function progressLines(week: WeekBlock, last: WeekBlock | null): { title: string; rows: Row[] } {
	const t = week.total;
	const l = last?.total;
	const elapsed = week.days.filter((d) => d.review_day !== null).length;
	const errors = t.confident_errors;
	const lc = (p: { logged: number; solved: number; helped: number; gave_up: number }) => `${p.logged} logged · ${p.solved} solved · ${p.helped} with hints · ${p.gave_up} gave up`;
	return {
		title: `Progress · ${range(week.start, week.end)}`,
		rows: [
			["Review days", `${t.review_days} of ${elapsed} so far · plan reached ${t.plan_days}`, l ? `${l.review_days} · ${l.plan_days}` : ""],
			["Recall", `${t.recall_rate.recalled} of ${t.recall_rate.of} recalled from memory`, l ? `${l.recall_rate.recalled} of ${l.recall_rate.of}` : ""],
			["Confident errors", errors.length ? `${errors.length}: ${errors.map((e) => e.title).join(", ")}` : "none", ""],
			["Calibration", `at 80%+ sure: ${t.calibration.right} of ${t.calibration.of} right`, l ? `${l.calibration.right} of ${l.calibration.of}` : ""],
			["Concepts", `${t.concepts.done} cards · ${t.concept_pace} s each (aim < 150 s)`, ""],
			["LeetCode", lc(t.practice), l ? `${l.practice.logged} · ${l.practice.solved} · ${l.practice.helped} · ${l.practice.gave_up}` : ""],
		],
	};
}

/** A panel over home: this week against last, closed with Esc. */
export function ProgressPanel({ week, last, error, onClose }: { week: WeekBlock | null; last: WeekBlock | null; error?: string; onClose: () => void }) {
	useEffect(() => {
		const onKey = (e: KeyboardEvent) => {
			if (e.key !== "Escape") return;
			e.preventDefault();
			onClose();
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [onClose]);
	const lines = week ? progressLines(week, last) : null;
	return (
		<div data-testid="progress-panel" className="pointer-events-auto absolute inset-x-0 top-14 z-20 mx-auto w-full max-w-[46rem] px-4">
			<div className="rounded-2xl border bg-card p-4 font-ui text-sm shadow-lg">
				<div className="mb-3 flex items-baseline justify-between gap-3">
					<span className="font-medium">{lines ? lines.title : "Progress"}</span>
					<span className="flex items-baseline gap-3 text-xs text-muted-foreground">
						{lines && last && <span>last week</span>}
						<button type="button" aria-label="Close" onClick={onClose} className="hover:text-foreground">
							Esc
						</button>
					</span>
				</div>
				{error && !lines ? (
					<p className="text-xs text-muted-foreground">Review unavailable: {error}</p>
				) : lines ? (
					<dl className="flex flex-col gap-1.5">
						{lines.rows.map(([label, now, prev]) => (
							<div key={label} className="grid grid-cols-[8.5rem_1fr_auto] items-baseline gap-x-3">
								<dt className="text-muted-foreground">{label}</dt>
								<dd>{now}</dd>
								<dd className="text-xs text-muted-foreground">{prev}</dd>
							</div>
						))}
					</dl>
				) : (
					<p className="text-xs text-muted-foreground">Loading…</p>
				)}
			</div>
		</div>
	);
}
