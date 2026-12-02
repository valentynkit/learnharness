/** One name per thing across Learn, Practice, Quiz and Review (spec 2026-11-28 coherent UX §4.3, §7a).
 *  Every learner-facing label imports from here. Pure. */
import type { ResultTone } from "../../lib/type-roles.ts";

export const GLOSSARY = {
	dontKnow: "Don't know",
	showOptions: "Show options",
	yourPick: "Your pick",
	yourAnswer: "Your answer",
	yourThinking: "Your thinking",
	key: "Key",
	wholeIdea: "Whole idea",
	why: "Why",
	modelSolution: "Model solution",
	modelAnswer: "Model answer",
	onYourAnswer: "On your answer",
	note: "Note",
	requiredPoints: "Required points",
	give: "Give",
	confidence: "Confidence",
	details: "Details",
	submit: "submit",
	newline: "newline",
	submitAnswer: "Submit answer",
	problemDismissed: "Problem dismissed.",
	skipped: "skipped",
	miss: "Miss",
	askedAbout: "Asked about",
	whyNot: "Why not",
	yourWords: "Your words",
	retry: "Retry",
	hint: "Hint",
	explain: "explain",
	onEmpty: "↵ on empty",
	back: "↵ on empty to go back",
	wrongIdea: "wrong idea",
} as const;

/** The way back after he steps out of a deck or quiz (spec learning 2026-11-29 step out and back §5.1). */
export const NEXT = {
	problemCards: "Next problem card",
	conceptCards: "Next concept card",
	quiz: "Next quiz item",
	practice: "Next problem",
	startConcepts: "Start concept cards",
	finishReview: "Finish review",
} as const;

export const VERDICT: Record<"right" | "partly" | "missed" | "dontKnow" | "guess", { word: string; tone: ResultTone }> = {
	right: { word: "Right", tone: "good" },
	partly: { word: "Partly", tone: "help" },
	missed: { word: "Missed", tone: "miss" },
	dontKnow: { word: "Don't know", tone: "neutral" },
	guess: { word: "Your guess", tone: "neutral" },
};

export const MODE = { learn: "Learn", practice: "Practice", quiz: "Quiz", review: "Review", problemCards: "Problem cards", conceptCards: "Concept cards" } as const;

/** A practice conclude outcome as a verdict (spec 2026-11-28 coherent UX §5.2): moving on is a miss too. */
export const OUTCOME_VERDICT: Record<string, "right" | "partly" | "missed"> = {
	solved: "right",
	solvedWithHints: "partly",
	movedOn: "missed",
	surrendered: "missed",
};

/** A wrong answer at or above this confidence is a confident error, in every mode. */
export const CONFIDENT_ERROR_AT = 80;

export function sureText(conf: number): string {
	return `you were ${conf}% sure`;
}
