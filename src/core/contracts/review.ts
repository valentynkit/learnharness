/** The `learn today --json` / `learn week --json` contracts (Review design 2026-11-27 §5).
 *  The CLI is the only source of these numbers; the app renders them. */

export type DeckState = "empty" | "done" | "plan_done" | "in_plan" | "paused";

export interface DeckBlock {
	plan: number;
	target: number;
	pace: number;
	done: number;
	recalled: number;
	helped: number;
	missed: number;
	confident_errors: number;
	flagged: number;
	/** For the app's logic only; no UI prints it. */
	left: number;
	minutes_left: number;
	/** Sum of today's answer times, seconds. */
	secs: number;
	state: DeckState;
	/** The deck's configured minutes (lanes.toml); absent from older CLIs. */
	budget_minutes?: number;
}

export interface PracticeBlock {
	logged: number;
	solved: number;
	helped: number;
	gave_up: number;
}

/** Graded quiz items (`learn quiz item`); absent from an older CLI. Don't know counts in missed. */
export interface QuizBlock {
	runs: number;
	items: number;
	right: number;
	partly: number;
	missed: number;
	confident_errors: number;
}

export interface Remember {
	deck: "problems" | "concepts";
	title: string;
	conf: number;
	key: string;
}

export interface TodayBlock {
	date: string;
	problems: DeckBlock;
	concepts: DeckBlock;
	practice: PracticeBlock;
	quiz?: QuizBlock;
	next_problem: string | null;
	remember: Remember | null;
}

/** The block embedded in answers: no `practice`, `next_problem`. */
export type AnswerToday = Omit<TodayBlock, "practice" | "quiz" | "next_problem"> & Partial<Pick<TodayBlock, "practice" | "quiz" | "next_problem">>;

export interface DayDeck {
	done: number;
	recalled: number;
	helped: number;
	missed: number;
	confident_errors: number;
}

export interface WeekDay {
	date: string;
	review_day: boolean | null;
	plan_day: boolean | null;
	problems: DayDeck;
	concepts: DayDeck;
	practice: PracticeBlock;
	quiz?: QuizBlock;
}

export interface WeekTotal {
	problems: DayDeck;
	concepts: DayDeck;
	practice: PracticeBlock;
	quiz?: QuizBlock;
	review_days: number;
	plan_days: number;
	recall_rate: { recalled: number; of: number };
	calibration: { right: number; of: number };
	confident_errors: { date: string; deck: "problems" | "concepts"; title: string; conf: number }[];
	concept_pace: number;
	overdue_days_median: number;
}

export interface WeekBlock {
	start: string;
	end: string;
	today: string;
	days: WeekDay[];
	total: WeekTotal;
}
