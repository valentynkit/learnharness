/** The Review reveal's view model, one shape for both decks (learning spec 2026-11-28 review reveal). Pure. */
import type { ConceptResultDetails } from "./concept.ts";
import type { FlashResultDetails } from "./flash.ts";

export interface RevealModel {
	rating: number;
	right: boolean;
	conf: number;
	next?: string;
	title: string;
	rows: { label: string; text: string }[];
	answer?: string;
	wholeIdea?: string;
	note?: string;
	/** Stored items (v2): the required points with hit or missed, then the model answer. */
	points?: { point: string; hit: boolean; note: string }[];
	modelAnswer?: string;
	/** v2: the key and why, folded; replaces the v1 whole idea. */
	keyWhy?: { key: string; why: string };
	hisWords?: string;
}

export function conceptReveal(d: ConceptResultDetails): RevealModel | null {
	const g = d.graded;
	if (!g) return null;
	if (g.points?.length || g.modelAnswer || d.pose.iid) {
		return {
			rating: g.rating,
			right: g.outcome === "solved" || g.outcome === "solved_with_hints",
			conf: d.conf,
			...(g.next ? { next: g.next } : {}),
			title: g.title,
			rows: [],
			points: g.points ?? [],
			...(g.modelAnswer ? { modelAnswer: g.modelAnswer } : {}),
			answer: d.surrendered ? "No idea" : d.answer || undefined,
			keyWhy: { key: g.key, why: g.why ?? "" },
			...(g.hisWords ? { hisWords: g.hisWords } : {}),
			...(d.note ? { note: d.note } : {}),
		};
	}
	const rows: { label: string; text: string }[] = g.target ? [{ label: "Asked about", text: g.target }] : [];
	if (g.feedback) rows.push({ label: "What to add", text: g.feedback });
	return {
		rating: g.rating,
		right: g.outcome === "solved" || g.outcome === "solved_with_hints",
		conf: d.conf,
		...(g.next ? { next: g.next } : {}),
		title: g.title,
		rows,
		answer: d.surrendered ? "No idea" : d.answer || undefined,
		...(g.key !== g.target ? { wholeIdea: g.key } : {}),
		...(d.note && (g.outcome === "solved" || g.outcome === "solved_with_hints") ? { note: d.note } : {}),
	};
}

export function flashReveal(d: FlashResultDetails): RevealModel | null {
	const a = d.answer;
	if (!a) return null;
	const rows: { label: string; text: string }[] = [];
	if (!a.correct) {
		const picked = d.dontKnow ? "Don't know" : d.item.options.filter((o) => d.picks.includes(o.n)).map((o) => o.text).join("; ");
		if (picked) rows.push({ label: "Your pick", text: picked });
		if (a.rebuttal) rows.push({ label: "Why not", text: a.rebuttal });
	}
	rows.push({ label: "Key", text: a.key.join("; " ) }, { label: "Why", text: a.why });
	const judged = d.recall ? ` (judged ${d.recall}${d.recallWhy ? `: ${d.recallWhy}` : ""})` : "";
	return {
		rating: a.rating,
		right: a.correct,
		conf: d.conf,
		...(a.next ? { next: a.next } : {}),
		title: a.title,
		rows,
		...(d.said ? { answer: `${d.said}${judged}` } : {}),
		...(d.note && a.correct ? { note: d.note } : {}),
	};
}
