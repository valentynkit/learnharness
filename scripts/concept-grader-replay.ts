/**
 * Concept grader ship test (Review design 2026-11-27 §7.1). Read-only: no
 * learn writes, no chat records. Prints one JSON report on stdout.
 *
 *   LH_DATA_DIR=~/PersonalOS/learning/harness npx tsx scripts/concept-grader-replay.ts <probes.jsonl> <concepts.jsonl>
 */
import fs from "node:fs";
import { FLASH_JUDGE_MODEL } from "../src/agent/flash-judge.ts";
import { piEngineForSpec } from "../src/agent/models.ts";
import { checkProbe, gradeAnswer, targetFor, writeProbe, type Cue, type Mode } from "../src/agent/concept-prompts.ts";

const [probesPath = "", conceptsPath = ""] = process.argv.slice(2);
const concepts = new Map<string, { title: string; key: string }>();
for (const line of fs.readFileSync(conceptsPath, "utf-8").split("\n")) {
	if (!line.trim()) continue;
	const c = JSON.parse(line) as { id: string; title: string; key: string };
	concepts.set(c.id, { title: c.title, key: c.key });
}
const engine = piEngineForSpec(FLASH_JUDGE_MODEL);
const bucket = (o: string) => (o === "solved" ? "recalled" : o === "solved_with_hints" ? "helped" : "missed");

const pairs = fs.readFileSync(probesPath, "utf-8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
const replay = [];
for (const p of pairs.filter((p) => p.probe)) {
	const c = concepts.get(p.concept);
	if (!c) continue;
	const tv = await targetFor(engine, p.probe, c.key);
	const g = tv ? await gradeAnswer(engine, { probe: p.probe, target: tv.target, value: tv.value, key: c.key, answer: p.answer }) : null;
	replay.push({ concept: p.concept, t: p.t, stored: p.outcome, stored_miss: p.miss, conf: p.conf, target: tv?.target ?? null, value: tv?.value ?? null, new: g?.outcome ?? null, new_miss: g?.miss ?? null, feedback: g?.feedback ?? null, agree: g ? bucket(g.outcome) === bucket(p.outcome) : null, probe: p.probe, answer: p.answer });
}

// Fresh probes: the first 15 concepts, cycling cue and mode; each also gets a
// synthetic borderline answer (right mechanism, the asked value wrong) for the first 10 with a value.
const cues: Cue[] = ["near", "varied", "transfer"];
const modes: Mode[] = ["recall", "discriminate", "transfer"];
const fresh = [];
let i = 0;
for (const [id, c] of [...concepts].slice(0, 15)) {
	const probe = await writeProbe(engine, { title: c.title, key: c.key, cue: cues[i % 3]!, mode: modes[Math.floor(i / 3) % 3]!, prior: [] });
	fresh.push({ id, cue: cues[i % 3]!, mode: modes[Math.floor(i / 3) % 3]!, probe, checks: probe ? checkProbe(probe, c.key) : ["no probe"] });
	i++;
}
console.log(JSON.stringify({ replay, fresh }, null, 1));
