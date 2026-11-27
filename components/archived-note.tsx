/** The one-line note after sending into an archived chat (Review design
 *  2026-11-27 §10); the server has already cleared `archived`. */
export function ArchivedNote({ initialArchived, sent }: { initialArchived: boolean; sent: boolean }) {
	if (!initialArchived || !sent) return null;
	return (
		<p data-testid="moved-out-note" className="text-xs text-muted-foreground">
			Moved out of Archived
		</p>
	);
}
