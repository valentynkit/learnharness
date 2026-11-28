"use client";

import { FoldRow, ResultHeader, type FoldRowItem } from "@/components/kit";
import { ROLE, resultColor, type ResultTone } from "@/lib/type-roles";
import { GLOSSARY, backIn, calibration, ratingMeta, ratingTone, splitNote, type RevealModel } from "@/src/core";

const READ = `max-w-[70ch] ${ROLE.reading}`;
const MINE = `max-w-[70ch] ${ROLE.hisWords}`;

/** One answer card for both Review decks (learning spec 2026-11-28 review reveal), drawn from the
 *  shared foundation (spec 2026-11-28 coherent UX §5.4-5.5): verdict first, then the right answer
 *  in labelled rows, the grader's line on his answer, then what he already knows, folded. */
export function ReviewReveal({ model, now = new Date(), noteOpen, onToggleNote }: { model: RevealModel; now?: Date; noteOpen?: boolean; onToggleNote?: () => void }) {
	const meta = ratingMeta(model.rating);
	const back = backIn(model.next, now) ?? undefined;
	const cal = calibration(model.right, model.conf);
	const folds: FoldRowItem[] = [];
	if (model.answer) folds.push({ id: "answer", label: GLOSSARY.yourAnswer, children: <p className={MINE}>{model.answer}</p> });
	if (model.keyWhy)
		folds.push({
			id: "idea",
			label: `${GLOSSARY.key} and ${GLOSSARY.why.toLowerCase()}`,
			children: (
				<div className={`flex flex-col gap-1 ${READ}`}>
					<p>{model.keyWhy.key}</p>
					{model.keyWhy.why && <p>{model.keyWhy.why}</p>}
				</div>
			),
		});
	if (model.hisWords) folds.push({ id: "words", label: "Your words", children: <p className={MINE}>{model.hisWords}</p> });
	if (model.wholeIdea) folds.push({ id: "idea", label: GLOSSARY.wholeIdea, children: <p className={READ}>{model.wholeIdea}</p> });
	if (model.note)
		folds.push({ id: "note", label: GLOSSARY.note, hint: "n", open: noteOpen, onToggle: onToggleNote, children: <p className={`whitespace-pre-line ${MINE}`}>{splitNote(model.note)}</p> });
	return (
		<div data-testid="review-reveal" className="flex flex-col gap-3">
			<ResultHeader
				chip={{ tone: ratingTone(meta.tone), word: meta.word }}
				meaning={meta.meaning || undefined}
				back={back}
				calibration={cal ? { text: cal.text, tone: (cal.tone === "again" ? "miss" : "neutral") as ResultTone } : undefined}
			/>
			<p className={`font-medium ${ROLE.reading}`}>{model.title}</p>
			{(model.rows.length > 0 || model.onYourAnswer) && (
				<dl className="grid grid-cols-1 gap-x-4 gap-y-2 sm:grid-cols-[7rem_1fr]">
					{model.rows.map((r) => (
						<div key={r.label} data-testid="reveal-row" className="contents">
							<dt className={`pt-1 ${ROLE.label}`}>{r.label}</dt>
							<dd className={READ}>{r.text}</dd>
						</div>
					))}
					{model.onYourAnswer && (
						<div data-testid="reveal-on-your-answer" className="contents">
							<dt className={`pt-1 ${ROLE.label}`}>{GLOSSARY.onYourAnswer}</dt>
							<dd className={READ}>{model.onYourAnswer}</dd>
						</div>
					)}
				</dl>
			)}
			{model.points?.length ? <RequiredPointsList points={model.points} /> : null}
			{model.modelAnswer && (
				<div data-testid="reveal-model-answer" className="flex flex-col gap-1">
					<div className={ROLE.label}>{GLOSSARY.modelAnswer}</div>
					<p className={READ}>{model.modelAnswer}</p>
				</div>
			)}
			{folds.length > 0 && <FoldRow items={folds} />}
		</div>
	);
}

/** The required points as a checklist (concept cards v2): hit or missed, the point, the grader's note. */
export function RequiredPointsList({ points }: { points: { point: string; hit: boolean; note: string }[] }) {
	return (
		<div className="flex flex-col gap-1.5">
			<div className={ROLE.label}>{GLOSSARY.requiredPoints}</div>
			<ul data-testid="reveal-points" className="flex flex-col gap-1.5">
				{points.map((p) => (
					<li key={p.point} data-testid="reveal-point" data-hit={p.hit} className={READ}>
						<span className="mr-2 font-ui text-sm" style={{ color: resultColor(p.hit ? "good" : "miss") }}>
							{p.hit ? "✓ hit" : "✗ missed"}
						</span>
						{p.point}
						{p.note && <span className="text-foreground/80"> · {p.note}</span>}
					</li>
				))}
			</ul>
		</div>
	);
}
