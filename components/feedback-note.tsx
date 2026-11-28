"use client";

import { MessageResponse } from "@/components/ai-elements/message";
import { ROLE } from "@/lib/type-roles";
import { GLOSSARY } from "@/src/core";

/** The ladder's note on his previous answer (learning spec 2026-11-28 §6):
 *  agent prose with a small label, always visible, outside any reveal. */
export function FeedbackNote({ text }: { text: string | undefined }) {
	if (!text || !text.trim()) return null;
	return (
		<div className="my-2" data-testid="feedback-note">
			<div className={ROLE.label}>{GLOSSARY.onYourAnswer}</div>
			<div data-testid="feedback-note-body" className={ROLE.reading}>
				<MessageResponse>{text}</MessageResponse>
			</div>
		</div>
	);
}
