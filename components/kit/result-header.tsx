import { resultColor, type ResultTone } from "@/lib/type-roles";
import { ResultChip } from "./result-chip";

/** The verdict row every answered item opens with: chip, meaning, when it is back, calibration. */
export function ResultHeader({
	chip,
	meaning,
	calibration,
	back,
}: {
	chip: { tone: ResultTone; word: string };
	meaning?: string;
	calibration?: { text: string; tone: ResultTone };
	back?: string;
}) {
	return (
		<div data-testid="result-header" className="flex flex-wrap items-baseline gap-x-2 gap-y-1 font-ui text-sm">
			<ResultChip tone={chip.tone} word={chip.word} />
			{meaning && <span className="text-foreground/80">{meaning}</span>}
			{back && <span className="text-muted-foreground">· {back}</span>}
			{calibration && (
				<span style={calibration.tone === "neutral" ? undefined : { color: resultColor(calibration.tone) }} className={calibration.tone === "neutral" ? "text-muted-foreground" : undefined}>
					· {calibration.text}
				</span>
			)}
		</div>
	);
}
