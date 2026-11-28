"use client";

import { Fold } from "@/components/kit";
import { ROLE } from "@/lib/type-roles";
import { GLOSSARY, splitNote } from "@/src/core";

/** The folded note on a right Review answer (learning spec 2026-11-28 review notes):
 *  closed by default, so the deck stays a deck; `open` makes it controlled (the dock's n key). */
export function ReviewNote({ note, open, onToggle }: { note?: string; open?: boolean; onToggle?: () => void }) {
	if (!note?.trim()) return null;
	return (
		<Fold label={GLOSSARY.note} testId="review-note" open={open} onToggle={onToggle}>
			<p className={`whitespace-pre-line ${ROLE.reading}`}>{splitNote(note)}</p>
		</Fold>
	);
}
