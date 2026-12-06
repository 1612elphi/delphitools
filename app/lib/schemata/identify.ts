import type { Identity } from './identify-core';

export * from './identify-core';

interface Pending {
	resolve: (identity: Identity) => void;
	reject: (error: Error) => void;
}

let worker: Worker | null = null;
let nextId = 1;
const pending = new Map<number, Pending>();

function start(): Worker {
	if (worker) return worker;
	const w = new Worker(new URL('./identify.worker.ts', import.meta.url), {
		type: 'module',
	});
	w.addEventListener('message', (event: MessageEvent) => {
		const { id, identity, error } = event.data as {
			id: number;
			identity?: Identity;
			error?: string;
		};
		const entry = pending.get(id);
		pending.delete(id);
		if (identity) entry?.resolve(identity);
		else entry?.reject(new Error(error));
	});
	// next call starts afresh
	const die = (event: Event) => {
		event.preventDefault();
		w.terminate();
		if (worker === w) worker = null;
		for (const entry of pending.values())
			entry.reject(new Error('identify failed'));
		pending.clear();
	};
	w.addEventListener('error', die);
	w.addEventListener('messageerror', die);
	worker = w;
	return w;
}

// requests interleave, none aborts
export function identify(file: File): Promise<Identity> {
	const id = nextId++;
	const { promise, resolve, reject } = Promise.withResolvers<Identity>();
	pending.set(id, { resolve, reject });
	start().postMessage({ id, file });
	return promise;
}
