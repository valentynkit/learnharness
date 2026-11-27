/** GET /api/today: the CLI's `learn today --json`, the only source of the day's numbers. */
import { runLearn } from "@/src/server";

export const dynamic = "force-dynamic";

export async function GET() {
	const r = await runLearn(["today", "--json"]);
	return r.ok ? Response.json(r.json) : Response.json({ error: r.error }, { status: 503 });
}
