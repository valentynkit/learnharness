/** GET /api/week?weeksAgo=N: the CLI's `learn week --json`, for the Progress panel. */
import { runLearn } from "@/src/server";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
	const raw = new URL(req.url).searchParams.get("weeksAgo");
	const args = ["week", "--json"];
	if (raw !== null) {
		if (!/^\d{1,2}$/.test(raw) || Number(raw) > 52) return Response.json({ error: "bad weeksAgo" }, { status: 400 });
		args.push("--weeks-ago", raw);
	}
	const r = await runLearn(args);
	return r.ok ? Response.json(r.json) : Response.json({ error: r.error }, { status: 503 });
}
