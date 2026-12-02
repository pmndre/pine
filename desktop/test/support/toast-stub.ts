// The page's toasts in a test without a window (test/support/page-hooks.mjs puts this in the
// place of src/components/ui/toast.tsx): nothing is drawn, and what was said is kept until it is
// closed, as the page's toast manager keeps it.
export type Said = { id: string; description?: unknown; title?: unknown; type?: string; [more: string]: unknown };

/** The toasts that are open, oldest first. */
export const said: Said[] = [];
let n = 0;

export const toast = {
	add(options: Omit<Said, "id"> & { id?: string }): string {
		const id = options.id ?? `toast-${++n}`;
		said.push({ ...options, id });
		return id;
	},
	close(id?: string): void {
		const at = said.findIndex((t) => t.id === id);
		if (at >= 0) said.splice(at, 1);
	},
};
