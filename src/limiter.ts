/**
 * Bounds how many agent runs talk to the model server at once. Higher priority waits less;
 * equal priorities are first come, first served.
 */
export class Limiter {
	max: number;
	private active = 0;
	private seq = 0;
	private queue: Array<{ priority: number; seq: number; key?: number; resolve: (acquired: boolean) => void }> = [];
	private onChange?: () => void;

	constructor(max: number, onChange?: () => void) {
		this.max = Math.max(1, max);
		this.onChange = onChange;
	}

	get stats() {
		return { active: this.active, waiting: this.queue.length, max: this.max };
	}

	/** Current waiting line, in the order slots will be handed out (1-based position). */
	waitingList(): Array<{ key?: number; priority: number; position: number }> {
		return this.queue.map((e, i) => ({ key: e.key, priority: e.priority, position: i + 1 }));
	}

	async acquire(priority = 0): Promise<Slot> {
		await this.take(priority);
		return new Slot(this, priority);
	}

	/** Wait for a slot with a removable key (e.g. a task id). Returns undefined if dropped before acquiring. */
	async tryAcquire(priority = 0, key?: number): Promise<Slot | undefined> {
		const ok = await this.takeKeyed(priority, key);
		return ok ? new Slot(this, priority) : undefined;
	}

	take(priority: number): Promise<void> {
		return this.takeKeyed(priority).then(() => {});
	}

	private takeKeyed(priority: number, key?: number): Promise<boolean> {
		if (this.active < this.max) {
			this.active++;
			return Promise.resolve(true);
		}
		return new Promise((resolve) => {
			this.queue.push({ priority, seq: this.seq++, key, resolve });
			this.queue.sort((a, b) => b.priority - a.priority || a.seq - b.seq);
			this.onChange?.();
		});
	}

	/** Remove a queued waiter before it acquires a slot, shifting everyone behind it forward. */
	drop(key: number): boolean {
		const i = this.queue.findIndex((e) => e.key === key);
		if (i < 0) return false;
		const [removed] = this.queue.splice(i, 1);
		removed.resolve(false);
		this.onChange?.();
		return true;
	}

	setMax(n: number): void {
		if (!Number.isFinite(n)) return;
		const next = Math.max(1, Math.floor(n));
		if (next === this.max) return;
		this.max = next;
		const drained = this.drain();
		if (!drained && this.queue.length > 0) this.onChange?.();
	}

	free(): void {
		this.active--;
		const had = this.queue.length > 0;
		const drained = this.drain();
		if (!drained && had) this.onChange?.();
	}

	private drain(): boolean {
		let changed = false;
		while (this.active < this.max && this.queue.length > 0) {
			const next = this.queue.shift()!;
			this.active++;
			changed = true;
			next.resolve(true);
		}
		if (changed) this.onChange?.();
		return changed;
	}
}

/** One run's place at the model server. A run that only waits for other runs lends its place out with suspend(). */
export class Slot {
	private limiter: Limiter;
	private priority: number;
	private held = true;
	private done = false;
	private waiters = 0;
	private reacquiring?: Promise<void>;

	constructor(limiter: Limiter, priority: number) {
		this.limiter = limiter;
		this.priority = priority;
	}

	/** Give the place up while `fn` runs (a delegated task, sub-agents), then take one again before returning. */
	async suspend<T>(fn: () => Promise<T>): Promise<T> {
		while (this.reacquiring) await this.reacquiring;
		this.waiters++;
		if (this.held && !this.done) {
			this.held = false;
			this.limiter.free();
		}
		try {
			return await fn();
		} finally {
			this.waiters--;
			if (this.waiters === 0 && !this.held && !this.done && !this.reacquiring) {
				// A run that already started goes ahead of runs that have not.
				this.reacquiring = this.limiter.take(this.priority + 1000).then(() => {
					this.held = true;
					this.reacquiring = undefined;
					if (this.done) this.release();
				});
			}
			while (this.reacquiring) await this.reacquiring;
		}
	}

	release(): void {
		this.done = true;
		if (!this.held) return;
		this.held = false;
		this.limiter.free();
	}
}
