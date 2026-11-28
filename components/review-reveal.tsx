"use client";

import { useState } from "react";
import { GLOSSARY, backIn, calibration, ratingMeta, type RevealModel } from "@/src/core";

/** One answer card for both Review decks (learning spec 2026-11-28 review reveal): verdict first,
 *  then the right answer in labelled rows, then what he already knows, folded. */
export function ReviewReveal({ model, now = new Date(), noteOpen, onToggleNote }: { model: RevealModel; now?: Date; noteOpen?: boolean; onToggleNote?: () => void }) {
	const [answerOpen, setAnswerOpen] = useState(false);
	const [ideaOpen, setIdeaOpen] = useState(false);
	const [wordsOpen, setWordsOpen] = useState(false);
	const [ownNote, setOwnNote] = useState(false);
	const meta = ratingMeta(model.rating);
	const back = backIn(model.next, now);
	const cal = calibration(model.right, model.conf);
	const tone = (t: string) => (t === "none" ? undefined : { color: `var(--rate-${t})` });
	const noteShown = noteOpen ?? ownNote;
	const toggleNote = onToggleNote ?? (() => setOwnNote((v) => !v));
	const toggle = (id: string, open: boolean, flip: () => void, text: string) => (
		<button type="button" data-testid={`reveal-toggle-${id}`} onClick={flip} className="transition-colors hover:text-foreground">
			{open ? "▾" : "▸"} {text}
		</button>
	);
	return (
		<div data-testid="review-reveal" className="flex flex-col gap-3">
			<div className="flex flex-wrap items-baseline gap-x-2 gap-y-1 font-ui text-sm">
				<span
					data-testid="reveal-chip"
					data-tone={meta.tone}
					className="rounded px-1.5 py-0.5 font-medium"
					style={meta.tone === "none" ? undefined : { color: `var(--rate-${meta.tone})`, background: `color-mix(in oklch, var(--rate-${meta.tone}) 15%, transparent)` }}
				>{meta.word}</span>
				{meta.meaning && <span className="text-foreground/80">{meta.meaning}</span>}
				{back && <span className="text-muted-foreground">· {back}</span>}
				{cal && <span style={tone(cal.tone)} className={cal.tone === "none" ? "text-muted-foreground" : undefined}>· {cal.text}</span>}
			</div>
			<p className="font-prose text-lg font-medium leading-snug">{model.title}</p>
			<dl className="grid grid-cols-1 gap-x-4 gap-y-2 sm:grid-cols-[7rem_1fr]">
				{model.rows.map((r) => (
					<div key={r.label} data-testid="reveal-row" className="contents">
						<dt className="pt-1 font-ui text-xs text-muted-foreground">{r.label}</dt>
						<dd className="max-w-[70ch] font-prose text-lg leading-relaxed">{r.text}</dd>
					</div>
				))}
			</dl>
			{model.points?.length ? (
				<div className="flex flex-col gap-1.5">
					<div className="font-ui text-xs text-muted-foreground">{GLOSSARY.requiredPoints}</div>
					<ul data-testid="reveal-points" className="flex flex-col gap-1.5">
						{model.points.map((p) => (
							<li key={p.point} data-testid="reveal-point" data-hit={p.hit} className="max-w-[70ch] font-prose text-lg leading-relaxed">
								<span className="mr-2 font-ui text-sm" style={{ color: `var(--rate-${p.hit ? "good" : "again"})` }}>{p.hit ? "✓ hit" : "✗ missed"}</span>
								{p.point}
								{p.note && <span className="text-foreground/70"> · {p.note}</span>}
							</li>
						))}
					</ul>
				</div>
			) : null}
			{model.modelAnswer && (
				<div data-testid="reveal-model-answer" className="flex flex-col gap-1">
					<div className="font-ui text-xs text-muted-foreground">Model answer</div>
					<p className="max-w-[70ch] font-prose text-lg leading-relaxed">{model.modelAnswer}</p>
				</div>
			)}
			{(model.answer || model.wholeIdea || model.keyWhy || model.hisWords || model.note) && (
				<div className="flex flex-col gap-2">
					<div className="flex flex-wrap gap-x-4 font-ui text-xs text-muted-foreground">
						{model.answer && toggle("answer", answerOpen, () => setAnswerOpen((v) => !v), "Your answer")}
						{model.keyWhy && toggle("idea", ideaOpen, () => setIdeaOpen((v) => !v), `${GLOSSARY.key} and ${GLOSSARY.why.toLowerCase()}`)}
						{model.hisWords && toggle("words", wordsOpen, () => setWordsOpen((v) => !v), "Your words")}
						{model.wholeIdea && toggle("idea", ideaOpen, () => setIdeaOpen((v) => !v), "Whole idea")}
						{model.note && toggle("note", noteShown, toggleNote, "Note")}
					</div>
					{answerOpen && model.answer && <p className="max-w-[70ch] font-prose text-lg leading-relaxed text-foreground/80">{model.answer}</p>}
					{ideaOpen && model.keyWhy && (
						<div className="flex max-w-[70ch] flex-col gap-1 font-prose text-lg leading-relaxed text-foreground/80">
							<p>{model.keyWhy.key}</p>
							{model.keyWhy.why && <p>{model.keyWhy.why}</p>}
						</div>
					)}
					{wordsOpen && model.hisWords && <p className="max-w-[70ch] font-prose text-lg leading-relaxed text-foreground/80">{model.hisWords}</p>}
					{ideaOpen && model.wholeIdea && <p className="max-w-[70ch] font-prose text-lg leading-relaxed text-foreground/80">{model.wholeIdea}</p>}
					{noteShown && model.note && <p className="max-w-[70ch] whitespace-pre-line font-prose text-lg leading-relaxed text-foreground/80">{model.note.replace(/\s*(Gap:|Next time:)/g, "\n$1")}</p>}
				</div>
			)}
		</div>
	);
}
