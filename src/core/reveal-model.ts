/** The Review reveal's view model, one shape for both decks (learning spec 2026-11-28 review reveal). Pure. */
import type { ConceptResultDetails } from "./concept.ts";
import { JUDGE_OUT, type FlashResultDetails } from "./flash.ts";
import { GLOSSARY } from "./glossary.ts";

/** A note's labels on their own lines; old notes say Held/Gap, new ones Right/Missing (spec 2026-11-28 coherent UX §7a.5). */
export function splitNote(note: string): string {
	return note.replace(/\s*(Gap:|Missing:|Next time:)/g, "\n$1");
}

export interface RevealModel {
	rating: number;
	right: boolean;
	conf: number;
	next?: string;
	title: string;
	rows: { label: string; text: string }[];
	/** The judge's or grader's line on his answer, always visible (spec §4.3). */
	onYourAnswer?: string;
	answer?: string;
	wholeIdea?: string;
	note?: string;
	/** Stored items (v2): the required points with hit or missed, then the model answer. */
	points?: { point: string; hit: boolean; note: string }[];
	/** v2: the wrong idea he stated, shown so a wrong verdict with points hit has its reason on screen. */
	trap?: string;
	modelAnswer?: string;
	/** v2: the key and why, folded; replaces the v1 whole idea. */
	keyWhy?: { key: string; why: string };
	hisWords?: string;
	/** The recall judge was out, so his typed answer was not graded. */
	graderOut?: boolean;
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
			...(g.trap ? { trap: g.trap } : {}),
			...(g.modelAnswer ? { modelAnswer: g.modelAnswer } : {}),
			answer: d.surrendered ? GLOSSARY.dontKnow : d.answer || undefined,
			...(g.feedback && !d.surrendered ? { onYourAnswer: g.feedback } : {}),
			keyWhy: { key: g.key, why: g.why ?? "" },
			...(g.hisWords ? { hisWords: g.hisWords } : {}),
			...(d.note ? { note: d.note } : {}),
		};
	}
	const rows: { label: string; text: string }[] = g.target ? [{ label: GLOSSARY.askedAbout, text: g.target }] : [];
	return {
		rating: g.rating,
		right: g.outcome === "solved" || g.outcome === "solved_with_hints",
		conf: d.conf,
		...(g.next ? { next: g.next } : {}),
		title: g.title,
		rows,
		...(g.feedback && !d.surrendered ? { onYourAnswer: g.feedback } : {}),
		answer: d.surrendered ? GLOSSARY.dontKnow : d.answer || undefined,
		...(g.key !== g.target ? { wholeIdea: g.key } : {}),
		...(d.note && (g.outcome === "solved" || g.outcome === "solved_with_hints") ? { note: d.note } : {}),
	};
}

export function flashReveal(d: FlashResultDetails): RevealModel | null {
	const a = d.answer;
	if (!a) return null;
	const rows: { label: string; text: string }[] = [];
	if (!a.correct) {
		const picked = d.dontKnow ? GLOSSARY.dontKnow : d.item.options.filter((o) => d.picks.includes(o.n)).map((o) => o.text).join("; ");
		if (picked) rows.push({ label: GLOSSARY.yourPick, text: picked });
		if (a.rebuttal) rows.push({ label: GLOSSARY.whyNot, text: a.rebuttal });
	}
	rows.push({ label: GLOSSARY.key, text: a.key.join("; ") }, { label: GLOSSARY.why, text: a.why });
	return {
		rating: a.rating,
		right: a.correct,
		conf: d.conf,
		...(a.next ? { next: a.next } : {}),
		title: a.title,
		rows,
		...(d.recall && d.recallWhy === JUDGE_OUT ? { graderOut: true } : d.recall && d.recallWhy ? { onYourAnswer: d.recallWhy } : {}),
		...(d.said ? { answer: d.said } : {}),
		...(d.note && a.correct ? { note: d.note } : {}),
	};
}
