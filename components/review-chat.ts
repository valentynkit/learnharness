import { flashDeckOpen, pendingFlashOf } from "@/src/core";

type Messages = Parameters<typeof pendingFlashOf>[0];

/** Today's Review chat id when it still holds an open deck or a pending card; null otherwise. */
export async function findOpenReviewChat(title: string, fetchLike: typeof fetch = fetch): Promise<string | null> {
	try {
		const list = (await (await fetchLike("/api/chats", { cache: "no-store" })).json()) as { chats?: { id: string; title: string; kind: string; updatedAt: string }[] };
		const mine = (list.chats ?? []).filter((c) => c.kind === "practice" && c.title === title).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
		for (const c of mine) {
			const res = await fetchLike(`/api/chats/${encodeURIComponent(c.id)}`, { cache: "no-store" });
			if (!res.ok) continue;
			const messages = ((await res.json()) as { messages?: Messages }).messages ?? [];
			if (pendingFlashOf(messages) || flashDeckOpen(messages)) return c.id;
		}
	} catch {
		// a failed lookup falls back to a new chat
	}
	return null;
}
