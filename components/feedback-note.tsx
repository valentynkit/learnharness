"use client";

import { MessageResponse } from "@/components/ai-elements/message";

/** The ladder's note on his previous answer (learning spec 2026-11-28 §6):
 *  agent prose with a small label, always visible, outside any reveal. */
export function FeedbackNote({ text }: { text: string | undefined }) {
	if (!text || !text.trim()) return null;
	return (
		<div className="my-2" data-testid="feedback-note">
			<div className="font-ui text-xs font-medium uppercase tracking-wide text-muted-foreground">On your answer</div>
			<MessageResponse>{text}</MessageResponse>
		</div>
	);
}
