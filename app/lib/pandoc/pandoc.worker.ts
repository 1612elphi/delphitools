import { createPandocInstance } from './pandoc-core.js';
import type { PandocInstance } from './pandoc-core.js';

type InMessage =
	| { type: 'init'; wasm: ArrayBuffer }
	| {
			type: 'convert';
			id: number;
			options: Record<string, unknown>;
			stdin: string | null;
			files: Record<string, Blob | string>;
	  };

type OutMessage =
	| { type: 'ready' }
	| { type: 'init-error'; error: string }
	| { type: 'result'; id: number; ok: true; data: unknown }
	| { type: 'result'; id: number; ok: false; error: string };

// webworker lib clashes lib.dom
declare const self: {
	onmessage: ((event: MessageEvent<InMessage>) => void) | null;
	postMessage(message: OutMessage): void;
};

let instance: PandocInstance | null = null;

self.onmessage = (event: MessageEvent<InMessage>) => {
	void handleMessage(event.data);
};

async function handleMessage(msg: InMessage): Promise<void> {
	if (msg.type === 'init') {
		try {
			instance = await createPandocInstance(msg.wasm);
			self.postMessage({ type: 'ready' });
		} catch (err) {
			self.postMessage({
				type: 'init-error',
				error: String(err),
			});
		}
		return;
	}

	if (!instance) {
		self.postMessage({
			type: 'result',
			id: msg.id,
			ok: false,
			error: 'Pandoc engine is not initialised yet.',
		});
		return;
	}

	try {
		self.postMessage({
			type: 'result',
			id: msg.id,
			ok: true,
			data: await instance.convert(
				msg.options,
				msg.stdin,
				msg.files,
			),
		});
	} catch (err) {
		self.postMessage({
			type: 'result',
			id: msg.id,
			ok: false,
			error: String(err),
		});
	}
}
