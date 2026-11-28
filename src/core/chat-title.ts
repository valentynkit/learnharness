/** A new session's title from what he typed (spec 2026-11-28 coherent UX §5.6): a queued Learn
 *  topic's opening `teach <id>: <title>` titles the chat by the topic and stays its first message,
 *  because the prompt reads the id from it. Pure. */
const OPENING = /^teach (\S+): (.+)$/s;

export function chatTitleFor(text: string): { title: string; openingPrompt?: string; topicId?: string } {
	const m = OPENING.exec(text.trim());
	return m ? { title: m[2]!.trim(), openingPrompt: text.trim(), topicId: m[1]! } : { title: text };
}
