/** One context marker for both decks: what the agent gets when he steps out of a card
 *  (spec learning 2026-11-29 step out and back §5.5). Model-only; the answered card is the face. Pure. */
import { RATING_NAMES, type ConceptResultDetails } from "./concept.ts";
import type { FlashResultDetails } from "./flash.ts";
import type { AssistantMessage, ToolResultMessage } from "@earendil-works/pi-ai";
import { CONCEPT_TOOL, FLASH_TOOL, newMessageId, type LhMarkerMessage, type LhMessage } from "./native-messages.ts";
import { parseRun } from "./question-core.ts";

export type CardDeck = "problems" | "concepts";
export const CARD_DECKS = ["problems", "concepts"] as const;
export const CARD_ASKS = ["explain", "similar", "confident-error", "code"] as const;
export type CardAsk = (typeof CARD_ASKS)[number];
/** What a concept card can be asked about; similar and code have no meaning there yet. */
export const CONCEPT_ASKS: readonly CardAsk[] = ["explain"];

const ASK_LINES: Record<CardAsk, string> = {
	explain: "He asks you to explain this card.",
	similar: "He asks for a similar problem.",
	"confident-error": "He was confident and wrong on this card; probe why.",
	code: "He asks to see the code for this card.",
};

function problemLines(details: FlashResultDetails, ask: CardAsk): string[] {
	const { item, answer } = details;
	const lines = [`Flash card: ${item.gist}`, `Phrasing: ${item.phrasing}`];
	if (item.options.length > 0) lines.push("Options:", ...item.options.map((o) => `${o.n}. ${o.text}`));
	if (answer) {
		lines.push(`Key: ${answer.key.join("; ")}`, `Why: ${answer.why}`);
		if (answer.rebuttal) lines.push(`Rebuttal: ${answer.rebuttal}`);
	}
	lines.push(details.dontKnow ? "He said he did not know." : details.picks.length > 0 ? `His picks: ${details.picks.join(", ")}` : "He picked nothing.");
	if (details.said) lines.push(`He said: ${details.said}`);
	if (details.recall) lines.push(`His recall: ${details.recall}`);
	if (details.recallWhy) lines.push(`Recall verdict: ${details.recallWhy}`);
	lines.push(`Confidence: ${details.conf}`);
	if (details.confRecall !== undefined) lines.push(`Recall confidence: ${details.confRecall}`);
	lines.push(`Seconds: ${details.secs}`);
	if (ask === "code") {
		// Tokens are <problem id>:<tell>:<n>:<seed>.
		lines.push(`Problem: ${item.token.split(":")[0]}`);
		const code = details.code;
		if (code) lines.push(`His crate ${code.crate}, src/lib.rs (his tests pass on it)${code.truncated ? ", cut at the size limit" : ""}:`, "```rust", code.source, "```");
		else lines.push("No crate source was found for this card.");
	}
	return lines;
}

function conceptLines(d: ConceptResultDetails): string[] {
	const { pose, graded: g } = d;
	const lines = [`Concept card: ${g?.title ?? pose.id} (${pose.id})`];
	if (pose.format) lines.push(`Format: ${pose.format}`);
	if (pose.setup) lines.push(`Setup: ${pose.setup}`);
	if (pose.code) lines.push(`\`\`\`${pose.lang ?? ""}`, pose.code, "```");
	lines.push(`Ask: ${pose.probe}`);
	for (const give of pose.give ?? []) lines.push(`Give: ${give}`);
	if (pose.options?.length) lines.push("Options:", ...pose.options.map((o, i) => `${i + 1}. ${o}`));
	lines.push(d.surrendered ? "He said he did not know." : `His answer: ${d.answer}`);
	lines.push(`Confidence: ${d.conf}`, `Hints: ${d.hints}`);
	if (g) {
		lines.push(`Outcome: ${g.outcome} · ${RATING_NAMES[g.rating] ?? g.rating}`);
		for (const p of g.points ?? []) lines.push(`[${p.hit ? "hit" : "missed"}] ${p.point}${p.note ? `: ${p.note}` : ""}`);
		if (g.feedback && !g.points?.length) lines.push(`Feedback: ${g.feedback}`);
		if (g.modelAnswer) lines.push(`Model answer: ${g.modelAnswer}`);
		lines.push(`Key: ${g.key}`);
		if (g.why) lines.push(`Why: ${g.why}`);
	}
	if (d.note) lines.push(`Note: ${d.note}`);
	return lines;
}

export function newCardContextMarker(deck: "problems", details: FlashResultDetails, ask: CardAsk): LhMarkerMessage;
export function newCardContextMarker(deck: "concepts", details: ConceptResultDetails, ask: CardAsk): LhMarkerMessage;
export function newCardContextMarker(deck: CardDeck, details: FlashResultDetails | ConceptResultDetails, ask: CardAsk): LhMarkerMessage;
export function newCardContextMarker(deck: CardDeck, details: FlashResultDetails | ConceptResultDetails, ask: CardAsk): LhMarkerMessage {
	const lines = deck === "problems" ? problemLines(details as FlashResultDetails, ask) : conceptLines(details as ConceptResultDetails);
	lines.push(ASK_LINES[ask]);
	return {
		id: newMessageId(),
		role: "custom",
		customType: "card-context",
		content: lines.join("\n"),
		display: false,
		details: { deck, ask },
		timestamp: Date.now(),
	};
}

/** A step-out marker: `card-context`, or `flash-context` in records written before 2026-11-29. */
export function isCardContext(m: LhMessage): boolean {
	return m.role === "custom" && ((m as { customType?: string }).customType === "card-context" || (m as { customType?: string }).customType === "flash-context");
}

const DECK_TOOL: Record<CardDeck, string> = { problems: FLASH_TOOL, concepts: CONCEPT_TOOL };

/** Whole seconds he spent stepped out between the previous card of `deck` and the pose of
 *  `poseCallId`: from the first step-out marker after that card to the pose. 0 when there was
 *  none, on the first card, or when another deck's card or a quiz item came between (spec §5.7). */
export function awayBefore(messages: readonly LhMessage[], poseCallId: string, deck: CardDeck): number {
	// The latest pose with this id: a flash call id is a hash of its token, which can repeat.
	const at = messages.findLastIndex((m) => m.role === "assistant" && (m as AssistantMessage).content.some((b) => b.type === "toolCall" && b.id === poseCallId));
	if (at < 0) return 0;
	let first: number | null = null;
	for (let i = at - 1; i >= 0; i--) {
		const m = messages[i]!;
		if (isCardContext(m)) first = m.timestamp;
		else if (m.role === "toolResult") {
			const name = (m as ToolResultMessage).toolName;
			if (name === DECK_TOOL[deck]) return first === null ? 0 : Math.max(0, Math.round((messages[at]!.timestamp - first) / 1000));
			if (name === FLASH_TOOL || name === CONCEPT_TOOL) return 0;
		} else if (m.role === "assistant" && (m as AssistantMessage).content.some((b) => b.type === "toolCall" && parseRun(b.arguments))) return 0;
	}
	return 0;
}
