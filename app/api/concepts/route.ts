/**
 * /api/concepts: the Concepts deck inside a Review chat. The learn CLI owns
 * the cards and the schedule; src/server/concept-deck.ts writes each probe,
 * grades each answer and appends poses and results to the record.
 */
import { handleConceptsRequest } from "@/src/server";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
	if (!process.env.LH_QUEUE_CMD) return Response.json({ error: "read-only" }, { status: 501 });
	const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
	if (!body || typeof body !== "object") return Response.json({ error: "bad json" }, { status: 400 });
	return handleConceptsRequest(body);
}
