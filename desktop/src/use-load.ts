import { useEffect, useRef, useState } from "react";

/**
 * How a first load is shown, in step with the skeleton's own timing in index.css (`skeleton-wait`): a skeleton
 * stays invisible for `SKELETON_DELAY`, so what comes before shows at once and none is seen; one that was seen
 * stays at least `SKELETON_MIN` before what it waited for takes its place, so that it never only flashes.
 */
export const SKELETON_DELAY = 300;
export const SKELETON_MIN = 400;

/** Load something when the part appears, and again when `reload` is called or a dependency changes. */
export function useLoad<T>(load: () => Promise<T>, deps: unknown[] = []): { data?: T; error?: string; loading: boolean; reload: () => void } {
	const [state, setState] = useState<{ data?: T; error?: string; loading: boolean }>({ loading: true });
	const [tick, setTick] = useState(0);
	// Only a load with nothing shown yet draws skeletons; a reload keeps what was there and waits for nothing.
	const shown = useRef(false);
	useEffect(() => {
		let live = true;
		let hold: ReturnType<typeof setTimeout> | undefined;
		const start = performance.now();
		const first = !shown.current;
		setState((s) => ({ ...s, loading: true }));
		const settle = (next: { data?: T; error?: string; loading: boolean }) => {
			if (!live) return;
			const elapsed = performance.now() - start;
			const wait = first && elapsed >= SKELETON_DELAY ? SKELETON_DELAY + SKELETON_MIN - elapsed : 0;
			const apply = () => live && ((shown.current = true), setState(next));
			if (wait > 0) hold = setTimeout(apply, wait);
			else apply();
		};
		load().then(
			(data) => settle({ data, loading: false }),
			(e) => settle({ error: e instanceof Error ? e.message : String(e), loading: false }),
		);
		return () => {
			live = false;
			clearTimeout(hold);
		};
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [...deps, tick]);
	return { ...state, reload: () => setTick((t) => t + 1) };
}
