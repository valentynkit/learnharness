"use client";

import { useEffect, useState } from "react";

/** A topic an outside tool queued for teaching (GET /api/teach-queue). */
export interface TeachTopic {
	id: string;
	title: string;
	lane: string;
	evidence: string[];
	confident: boolean;
}

/** The opening message a queued topic starts its Teaching session with. */
export function teachOpening(topic: Pick<TeachTopic, "id" | "title">): string {
	return `teach ${topic.id}: ${topic.title}`;
}

/** The queue, read once per home visit; empty when the file is absent. */
export function useTeachQueue(): TeachTopic[] {
	const [topics, setTopics] = useState<TeachTopic[]>([]);
	useEffect(() => {
		let live = true;
		fetch("/api/teach-queue")
			.then((r) => (r.ok ? r.json() : { topics: [] }))
			.then((body: { topics?: TeachTopic[] }) => {
				if (live) setTopics(body.topics ?? []);
			})
			.catch(() => {});
		return () => {
			live = false;
		};
	}, []);
	return topics;
}

/** Queued topics as buttons above the Teach composer; a click starts the session. */
export function TeachQueueList({ topics, onPick }: { topics: TeachTopic[]; onPick: (topic: TeachTopic) => void }) {
	if (topics.length === 0) return null;
	return (
		<div className="mb-2 flex flex-wrap items-center gap-1.5" data-testid="teach-queue">
			<span className="font-ui text-[11px] uppercase tracking-wider text-muted-foreground">Up next to learn</span>
			{topics.map((t) => (
				<button
					key={t.id}
					type="button"
					data-testid="teach-queue-topic"
					title={t.evidence.join("\n")}
					onClick={() => onPick(t)}
					className="rounded-sm border border-border bg-card px-2.5 py-1 font-ui text-xs text-foreground transition-colors hover:border-muted-foreground/50 hover:bg-accent cursor-pointer"
				>
					{t.title}
					<span className="ml-1.5 text-muted-foreground">{t.evidence.length}</span>
				</button>
			))}
		</div>
	);
}
