/**
 * Keyboard shortcuts (shortcut wave, 2026-09-17) — the single source of truth
 * for every app action that has a binding. This module is PURE (no React, no
 * window access at module scope beyond the guarded helpers) so it can render
 * a cheat sheet, match events, and — at the settings milestone — drive a
 * user-editable key map without touching any component.
 *
 * Design (owner-approved plan):
 * - Tab is DEAD: browser tab-focus navigation is abandoned entirely. Tab
 *   does nothing; Shift+Tab alone cycles the thinking level.
 * - Esc is a layered dismiss: topmost popover (each popover stopPropagation's
 *   its own Esc) → dictation stop → abort in-flight turn.
 * - The key map persists overrides in localStorage (`lh:keymap`, overrides
 *   only) merged over DEFAULT_BINDINGS — the settings wave adds the editor.
 *
 * Binding strings are normalized, cross-platform:
 *   "mod+d"    — mod = ⌘ on macOS, Ctrl elsewhere (both are accepted live)
 *   "shift+tab", "alt+arrowdown", "mod+shift+f", "?", "f2", "escape"
 * Order is fixed: mod, alt, shift, then the key.
 */

export type KeyAction =
	| "toggle-dictation"
	| "open-model-picker"
	| "cycle-thinking"
	| "toggle-sidebar"
	| "sessions-search"
	| "jump-graph"
	| "new-session"
	| "rename-session"
	| "cheat-sheet"
	| "find"
	| "question-focus"
	| "question-next-row"
	| "question-prev-row"
	| "question-pick-row"
	| "question-submit"
	| "open-settings"
	| "toggle-user-thinking"
	| "toggle-why"
	| "review-next"
	| "review-explain"
	| "review-similar"
	| "review-code"
	| "review-flag"
	| "review-note"
	| "review-switch"
	| "review-more"
	| "review-stop"
	| "review-dont-know"
	| "review-show-options"
	| "review-hint"
	| "review-retry"
	| "review-pick"
	| "review-flag-reason"
	| "confidence-down"
	| "confidence-up"
	| "confidence-down-field"
	| "confidence-up-field"
	| "open-review";

/** Where the cheat sheet groups an action (display only — dispatch is
 *  global; a seam that isn't mounted simply no-ops). */
export type KeyScope = "global" | "chat" | "graph";

export interface KeyActionDef {
	id: KeyAction;
	/** Cheat-sheet label. */
	label: string;
	scope: KeyScope;
	binding: string;
	/** Display-only (cheat sheet) — contextual keys a SURFACE owns (the
	 *  question dock's row machine); never dispatched from the registry,
	 *  so they can't leak to pages where the surface isn't mounted. */
	displayOnly?: boolean;
}

export const KEYBOARD_ACTIONS: readonly KeyActionDef[] = [
	{ id: "toggle-dictation", label: "Toggle dictation", scope: "global", binding: "mod+d" },
	{ id: "open-settings", label: "Open settings", scope: "global", binding: "mod+," },
	{ id: "open-model-picker", label: "Model selector", scope: "global", binding: "mod+k" },
	{ id: "cycle-thinking", label: "Cycle thinking level", scope: "global", binding: "shift+tab" },
	{ id: "toggle-sidebar", label: "Toggle sessions sidebar", scope: "global", binding: "mod+b" },
	{ id: "sessions-search", label: "Search sessions", scope: "global", binding: "mod+shift+f" },
	// (The Alt+↑/↓/↵ session cycle was RETIRED, owner 2026-10-10: barely
	// used, felt laggy. Session navigation lives IN the search now — ↑/↓
	// walk the filtered list, Enter opens (first match when nothing
	// walked) — see sidebar.tsx's search input.)
	{ id: "jump-graph", label: "Graph view", scope: "global", binding: "mod+g" },
	{ id: "open-review", label: "Open today's Review", scope: "global", binding: "mod+shift+r" },
	{ id: "new-session", label: "New session", scope: "global", binding: "mod+n" },
	{ id: "rename-session", label: "Rename session", scope: "chat", binding: "f2" },
	{ id: "toggle-user-thinking", label: "Toggle all your thinking", scope: "chat", binding: "mod+t" },
	// The newest Why on the page (spec 2026-11-28 coherent UX §5.1); bare, so fields keep the letter.
	{ id: "toggle-why", label: "Toggle the latest Why", scope: "chat", binding: "w" },
	// Mod+F is surface-scoped: graph node search and session text Find share
	// one action/binding. Only the currently mounted surface listens.
	{ id: "find", label: "Find", scope: "global", binding: "mod+f" },
	{ id: "cheat-sheet", label: "Shortcut cheat sheet", scope: "global", binding: "?" },
	// The question dock's row machine (wave B) — displayOnly: the dock owns
	// the keys while a question is expanded; the registry never dispatches
	// them, so bare arrows stay free everywhere else.
	{ id: "question-focus", label: "Question · focus thinking ↔ rows", scope: "chat", binding: "tab", displayOnly: true },
	// (The model-menu entries — "walk results" ↑/↓, "pick result" ↵ — were
	// REMOVED, owner 2026-10-10: obvious in-field menu navigation, never
	// dispatched, never rebindable — not settings material. The menu's own
	// arrow machine (menu-shell.tsx) is unchanged.)
	{ id: "question-next-row", label: "Question · next row", scope: "chat", binding: "arrowdown", displayOnly: true },
	{ id: "question-prev-row", label: "Question · previous row", scope: "chat", binding: "arrowup", displayOnly: true },
	{ id: "question-pick-row", label: "Question · pick row", scope: "chat", binding: "space", displayOnly: true },
	{ id: "question-submit", label: "Question · submit", scope: "chat", binding: "enter", displayOnly: true },
	// The Review docks' keys (spec 2026-11-28 coherent UX §5.4): display-only, the docks own them.
	{ id: "review-next", label: "Review · next card", scope: "chat", binding: "enter", displayOnly: true },
	{ id: "review-explain", label: "Review · explain", scope: "chat", binding: "e", displayOnly: true },
	{ id: "review-similar", label: "Review · similar problem (on a miss)", scope: "chat", binding: "s", displayOnly: true },
	{ id: "review-code", label: "Review · the code", scope: "chat", binding: "c", displayOnly: true },
	{ id: "review-flag", label: "Review · flag the card", scope: "chat", binding: "b", displayOnly: true },
	{ id: "review-note", label: "Review · open the note", scope: "chat", binding: "n", displayOnly: true },
	{ id: "review-switch", label: "Review · switch deck", scope: "chat", binding: "d", displayOnly: true },
	{ id: "review-more", label: "Review · more cards past the set", scope: "chat", binding: "k", displayOnly: true },
	{ id: "review-stop", label: "Review · stop for now", scope: "chat", binding: "q", displayOnly: true },
	{ id: "review-dont-know", label: "Review · Don't know", scope: "chat", binding: "0", displayOnly: true },
	{ id: "review-show-options", label: "Review · show options (concept cards)", scope: "chat", binding: "o", displayOnly: true },
	{ id: "review-hint", label: "Review · hint (concept cards)", scope: "chat", binding: "alt+h", displayOnly: true },
	{ id: "review-retry", label: "Review · retry grading (concept cards)", scope: "chat", binding: "r", displayOnly: true },
	{ id: "review-pick", label: "Review · pick an option", scope: "chat", binding: "1-4", displayOnly: true },
	{ id: "review-flag-reason", label: "Review · flag reason (after b)", scope: "chat", binding: "1-4", displayOnly: true },
	{ id: "confidence-down", label: "Confidence · less sure", scope: "chat", binding: "arrowleft", displayOnly: true },
	{ id: "confidence-up", label: "Confidence · more sure", scope: "chat", binding: "arrowright", displayOnly: true },
	{ id: "confidence-down-field", label: "Confidence · less sure, in an answer field", scope: "chat", binding: "alt+arrowleft", displayOnly: true },
	{ id: "confidence-up-field", label: "Confidence · more sure, in an answer field", scope: "chat", binding: "alt+arrowright", displayOnly: true },
];

const STORAGE_KEY = "lh:keymap";

/** localStorage overrides ({actionId: binding}) — read once per module
 *  instance; the settings editor will write this key. Guarded: SSR and a
 *  corrupt/absent store both fall back to defaults. */
export function loadOverrides(): Partial<Record<KeyAction, string>> {
	if (typeof window === "undefined") return {};
	try {
		const raw = window.localStorage.getItem(STORAGE_KEY);
		if (!raw) return {};
		const parsed = JSON.parse(raw) as Partial<Record<KeyAction, string>>;
		if (parsed && typeof parsed === "object") return parsed;
	} catch {
		/* corrupt store = defaults */
	}
	return {};
}

/** Write the full overrides map ({actionId: binding}) — the settings
 *  editor's rebind/reset persistence. Guarded: SSR no-ops. An empty
 *  map clears the store entirely (all-defaults). */
export function saveOverrides(overrides: Partial<Record<KeyAction, string>>): void {
	if (typeof window === "undefined") return;
	try {
		if (Object.keys(overrides).length) window.localStorage.setItem(STORAGE_KEY, JSON.stringify(overrides));
		else window.localStorage.removeItem(STORAGE_KEY);
	} catch {
		/* storage unavailable = overrides don't persist, defaults keep working */
	}
}

/** The live key map: defaults with user overrides applied. */
export function effectiveKeymap(): Map<string, KeyAction> {
	const overrides = loadOverrides();
	const map = new Map<string, KeyAction>();
	for (const def of KEYBOARD_ACTIONS) {
		if (def.displayOnly) continue; // surface-owned, never dispatched
		const binding = overrides[def.id] ?? def.binding;
		if (typeof binding === "string" && binding) map.set(binding, def.id);
	}
	return map;
}

/** Which action a normalized binding fires, if any (override-aware). */
export function actionForBinding(binding: string): KeyAction | undefined {
	return effectiveKeymap().get(binding);
}

/** The effective (override-aware) binding for one action — display use. */
export function bindingForAction(id: KeyAction): string {
	const overrides = loadOverrides();
	const def = KEYBOARD_ACTIONS.find((a) => a.id === id);
	if (!def) return "";
	return overrides[id] ?? def.binding;
}

/**
 * Normalize a KeyboardEvent to a canonical binding string. Rules:
 * - mod matches BOTH meta (⌘) and ctrl — Ctrl+K works on a Mac keyboard too.
 * - a printable key ("?") bakes its shift in: "shift+/?" collapses to "?".
 * - with mod or alt held, a single non-ASCII character falls back to its
 *   physical A–Z/comma position (Russian Ctrl+"л" → mod+k). ASCII characters
 *   keep following `key`, including AZERTY/Dvorak mappings.
 */
export function eventBinding(e: KeyboardEvent): string {
	const mod = e.metaKey || e.ctrlKey;
	// A bare printable key bakes its shift into the character ("?" not
	// "shift+/"), so it returns alone. With a real modifier riding along,
	// shift is explicit (⌘⇧F = "mod+shift+f"); non-printable keys (Tab,
	// arrows) always keep their shift (Shift+Tab = "shift+tab").
	if (e.key.length === 1 && !mod && !e.altKey) {
		// A bare letter on a non-Latin layout is its physical key (ц on KeyW is w), and a
		// shifted letter says so, so Shift+W is not w; shifted symbols keep their character.
		const k = physicalLetter(e) ?? e.key.toLowerCase();
		return e.shiftKey && /^[a-z]$/.test(k) ? `shift+${k}` : k;
	}
	const mods: string[] = [];
	if (mod) mods.push("mod");
	if (e.altKey) mods.push("alt");
	if (e.shiftKey) mods.push("shift");
	return [...mods, modifiedKey(e)].join("+");
}

/** The key part of a modified binding. A non-ASCII `key` (the layout's own
 *  letter) falls back to `code` — KeyK → "k", Comma → "," — the only keys the
 *  registry binds by character. */
function modifiedKey(e: KeyboardEvent): string {
	if (!(e.metaKey || e.ctrlKey || e.altKey)) return e.key.toLowerCase();
	return physicalLetter(e) ?? e.key.toLowerCase();
}

/** A single non-ASCII character's physical key (KeyK → "k", Comma → ","); null for ASCII,
 *  named keys and unmapped codes. Tests the reported character, since lowercasing can expand it. */
function physicalLetter(e: KeyboardEvent): string | null {
	if (e.key.length !== 1 || e.key <= "\x7f") return null;
	if (e.code === "Comma") return ",";
	const letter = /^Key([A-Z])$/.exec(e.code);
	return letter?.[1] ? letter[1].toLowerCase() : null;
}

/** An open dialog, alert or menu: bare-key shortcuts stand down behind it. */
export function layerOpen(doc: Document): boolean {
	return !!doc.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"]');
}

/** The key a dock handler reads: a printed key as the registry matches it (physical letter on a
 *  non-Latin layout, "shift+x" for a shifted letter), named keys as `key`; null behind a layer. */
export function dockKey(e: KeyboardEvent): string | null {
	if (typeof document !== "undefined" && layerOpen(document)) return null;
	return e.key.length === 1 ? eventBinding(e) : e.key;
}

/** The window event name a registry action dispatches/answers on —
 *  the ONE spelling shared by the dispatcher (keyboard-shortcuts) and
 *  every surface listener. Born from the ⌘B bug (owner interlude
 *  2026-09-25): the sidebar listened on the pre-convention name
 *  "lh:toggle-sidebar" while the dispatcher sent "lh:kbd-toggle-sidebar",
 *  so ⌘B silently did nothing. With both sides composing through this
 *  helper the mismatch is structurally impossible.
 */
export function kbdEventForAction(action: KeyAction): string {
	return `lh:kbd-${action}`;
}

/** True when the event lands in a typing surface (input, textarea, or a
 *  contentEditable). In one, only mod/alt combos (and Tab, which types
 *  nothing) may fire — bare keys belong to the field (typing, caret). */
export function isTypingSurface(e: KeyboardEvent): boolean {
	const target = e.target as HTMLElement | null;
	if (!target) return false;
	const tag = target.tagName;
	if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
	return target.isContentEditable;
}

/** macOS styling for binding display ("⌘D", "⇧⇥", "⌥↑"). */
export const IS_MAC =
	typeof navigator !== "undefined" && /mac/i.test(navigator.platform || navigator.userAgent);

const MOD_GLYPH = IS_MAC ? "⌘" : "Ctrl+";
const ALT_GLYPH = IS_MAC ? "⌥" : "Alt+";
const SHIFT_GLYPH = IS_MAC ? "⇧" : "Shift+";

const KEY_GLYPH: Record<string, string> = {
	arrowup: "↑",
	arrowdown: "↓",
	arrowleft: "←",
	arrowright: "→",
	enter: "↵",
	tab: "⇥",
	escape: "Esc",
	space: "Space",
};

/** Format a binding for display: "mod+shift+f" → "⌘⇧F". */
export function formatBinding(binding: string): string {
	const parts = binding.split("+");
	const key = parts.pop()!; // last part is always the key
	const glyphs: string[] = [];
	for (const part of parts) {
		if (part === "mod") glyphs.push(MOD_GLYPH);
		else if (part === "alt") glyphs.push(ALT_GLYPH);
		else if (part === "shift") glyphs.push(SHIFT_GLYPH);
	}
	const keyGlyph = KEY_GLYPH[key] ?? key.toUpperCase();
	return glyphs.join("") + keyGlyph;
}

const DOC_KEY: Record<string, string> = { arrowdown: "↓", arrowup: "↑", arrowleft: "←", arrowright: "→", enter: "Enter", tab: "Tab", space: "Space", escape: "Esc" };

/** A binding as docs/keyboard.md writes it: "mod+shift+f" → "Mod+Shift+F". */
export function docBinding(binding: string): string {
	const parts = binding.split("+");
	const key = parts.pop()!;
	const mods = parts.map((p) => (p === "mod" ? "Mod" : p === "alt" ? "Alt" : p === "shift" ? "Shift" : p));
	return [...mods, DOC_KEY[key] ?? (key.length === 1 ? key.toUpperCase() : key[0]!.toUpperCase() + key.slice(1))].join("+");
}

/** The docs/keyboard.md table: every registry action, in registry order (spec 2026-11-28 coherent UX §5.7). */
export function keyboardTable(): string {
	return ["| Action | Binding |", "|---|---|", ...KEYBOARD_ACTIONS.map((a) => `| ${a.label} | ${docBinding(a.binding)} |`)].join("\n");
}
