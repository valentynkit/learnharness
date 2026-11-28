"use client";

import { useState } from "react";

/** The folded note on a right Review answer (learning spec 2026-11-28 review notes):
 *  closed by default, so the deck stays a deck; `open` makes it controlled (the dock's n key). */
export function ReviewNote({ note, open, onToggle }: { note?: string; open?: boolean; onToggle?: () => void }) {
	const [own, setOwn] = useState(false);
	if (!note?.trim()) return null;
	const shown = open ?? own;
	const toggle = onToggle ?? (() => setOwn((v) => !v));
	return (
		<div data-testid="review-note" className="font-ui text-xs text-muted-foreground">
			<button type="button" onClick={toggle} className="transition-colors hover:text-foreground">
				{shown ? "Note ▾" : "Note ▸"}
			</button>
			{shown && <p className="mt-1 whitespace-pre-line font-prose text-sm text-foreground/70">{note.replace(/\s*(Gap:|Next time:)/g, "\n$1")}</p>}
		</div>
	);
}
