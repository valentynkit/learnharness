import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

/**
 * Sessions start from the home composer; this route stays so old links and
 * the Electron allowlist keep working. `?mode=practice` sets the composer's
 * type chip.
 */
export default async function NewSessionPage({
	searchParams,
}: {
	searchParams: Promise<{ mode?: string }>;
}) {
	const { mode } = await searchParams;
	redirect(mode === "practice" ? "/?mode=practice" : "/");
}
