/** Where "back" goes once he steps out of a deck or a quiz run (spec learning 2026-11-29 step out and back §5.2).
 *  The composer's back button and Enter on an empty composer both read it. Pure. */
import type { DeckBlock, TodayBlock } from "./contracts/review.ts";
import { conceptDeckOpen, lastDeckOf } from "./concept.ts";
import { flashDeckOpen } from "./flash.ts";
import { GLOSSARY, MODE, NEXT } from "./glossary.ts";
import { activeProblemOf, pendingQuestionOf, type LhMessage } from "./native-messages.ts";
import { quizProgress } from "./quiz-run.ts";
import { conceptsHandoffOf, enterSwitchesOf, handoffOf } from "./review.ts";

export type ResumeDeck = "problems" | "concepts";

/** `go` is what the button does: serve the deck's next card, take its hand-off, switch decks, end, or send Next. */
export type Resume =
	| { kind: "card"; deck: ResumeDeck; go: "next"; label: string; count: string | null }
	| { kind: "handoff"; deck: ResumeDeck; go: "handoff" | "switch" | "end"; label: string; count: null }
	| { kind: "quiz"; go: "send-next"; label: string; count: string }
	| { kind: "practice"; go: "send-next"; label: string; count: null };

export interface ResumeInput {
	messages: readonly LhMessage[];
	today: TodayBlock | null;
	review: boolean;
	conceptsEnabled: boolean;
	/** A card owns the dock (pending or revealed): its own keys move on. */
	cardOnScreen: boolean;
	/** A practice chat past a problem or probe, where Next asks the agent for the next one. */
	practiceNextReady: boolean;
}

/** Cards left in today's plan, `extra` once he took more than the plan; nothing for a paused or empty deck. */
function countOf(d: DeckBlock): string | null {
	if (d.state === "in_plan") return `${Math.max(0, d.plan - d.done)} left`;
	return d.state === "paused" || d.state === "empty" || d.left <= 0 ? null : "extra";
}

function deckResume(deck: ResumeDeck, today: TodayBlock | null, conceptsEnabled: boolean): Resume {
	if (today && deck === "problems") {
		const h = handoffOf(today, conceptsEnabled);
		if (h) return { kind: "handoff", deck, go: "handoff", label: h.concepts ? NEXT.startConcepts : NEXT.finishReview, count: null };
		if (enterSwitchesOf(today, conceptsEnabled)) return { kind: "handoff", deck, go: "switch", label: NEXT.startConcepts, count: null };
	}
	if (today && deck === "concepts" && conceptsHandoffOf(today)) return { kind: "handoff", deck, go: "end", label: NEXT.finishReview, count: null };
	const label = deck === "problems" ? NEXT.problemCards : NEXT.conceptCards;
	return { kind: "card", deck, go: "next", label, count: today ? countOf(today[deck]) : null };
}

export function resumeOf(i: ResumeInput): Resume | null {
	const { messages } = i;
	if (i.cardOnScreen || pendingQuestionOf(messages) || activeProblemOf(messages)) return null;
	const flash = flashDeckOpen(messages);
	const concepts = i.review && i.conceptsEnabled && conceptDeckOpen(messages);
	if (flash || concepts) {
		const last = lastDeckOf(messages);
		const deck: ResumeDeck = concepts && (last === "concepts" || !flash) ? "concepts" : "problems";
		return deckResume(deck, i.review ? i.today : null, i.conceptsEnabled);
	}
	if (!i.practiceNextReady) return null;
	const q = quizProgress(messages);
	if (q && !q.done) return { kind: "quiz", go: "send-next", label: NEXT.quiz, count: `${q.item + 1} of ${q.of}` };
	return { kind: "practice", go: "send-next", label: NEXT.practice, count: null };
}

/** The muted line above the composer while he types, so the way back stays in view. */
export function resumeHint(r: Resume): string {
	if (r.kind === "handoff" || r.kind === "practice") return `${r.label} · ${GLOSSARY.onEmpty}`;
	const name = r.kind === "quiz" ? MODE.quiz : r.deck === "problems" ? MODE.problemCards : MODE.conceptCards;
	return [name, r.count, GLOSSARY.back].filter(Boolean).join(" · ");
}
