import { Decrypter, Encrypter, armor } from 'age-encryption';
import {
	HEAD_BYTES,
	failureOf,
	hasScryptStanza,
	isArmoured,
	type Failure,
	type Method,
	type Mode,
} from './logic';

export type AgeRequest = {
	mode: Mode;
	method: Method;
	input: Blob;
	passphrase: string;
	/** age1… recipients to encrypt to, or identities to decrypt with. */
	keys: string[];
	armour: boolean;
};

export type AgeReply =
	| { kind: 'progress'; share: number }
	| { kind: 'blob'; blob: Blob }
	| { kind: 'text'; text: string }
	| { kind: 'failed'; failure: Failure };

// webworker lib clashes lib.dom
declare const self: {
	onmessage: ((event: MessageEvent<AgeRequest>) => void) | null;
	postMessage(message: AgeReply): void;
};

const PROGRESS_MS = 100;

// reading the source is the payload pass, so bytes read track the work done
function counted(source: Blob): ReadableStream<Uint8Array> {
	let read = 0;
	let posted = 0;
	return source.stream().pipeThrough(
		new TransformStream<Uint8Array, Uint8Array>({
			transform(chunk, controller) {
				read += chunk.byteLength;
				const now = performance.now();
				if (now - posted > PROGRESS_MS) {
					posted = now;
					self.postMessage({
						kind: 'progress',
						share: read / source.size,
					});
				}
				controller.enqueue(chunk);
			},
		}),
	);
}

async function encrypt({
	input,
	method,
	passphrase,
	keys,
	armour,
}: AgeRequest) {
	const encrypter = new Encrypter();
	if (method === 'key')
		for (const key of keys) encrypter.addRecipient(key);
	else encrypter.setPassphrase(passphrase);
	if (armour) {
		const bytes = new Uint8Array(await input.arrayBuffer());
		self.postMessage({
			kind: 'text',
			text: armor.encode(await encrypter.encrypt(bytes)),
		});
		return;
	}
	const out = await encrypter.encrypt(counted(input));
	self.postMessage({
		kind: 'blob',
		blob: await new Response(out).blob(),
	});
}

async function decrypt({ input, method, passphrase, keys }: AgeRequest) {
	let source = input;
	if (
		isArmoured(
			new Uint8Array(
				await input.slice(0, HEAD_BYTES).arrayBuffer(),
			),
		)
	)
		source = new Blob([
			armor.decode(await input.text()) as BlobPart,
		]);
	const head = new Uint8Array(
		await source.slice(0, HEAD_BYTES * 4).arrayBuffer(),
	);
	const decrypter = new Decrypter();
	if (method === 'key')
		for (const key of keys) decrypter.addIdentity(key);
	else decrypter.addPassphrase(passphrase);
	try {
		const out = await decrypter.decrypt(counted(source));
		self.postMessage({
			kind: 'blob',
			blob: await new Response(out).blob(),
		});
	} catch (error) {
		self.postMessage({
			kind: 'failed',
			failure: failureOf(
				String(error),
				hasScryptStanza(head),
				method,
			),
		});
	}
}

self.onmessage = (event) => {
	const run = event.data.mode === 'encrypt' ? encrypt : decrypt;
	run(event.data).catch(() =>
		self.postMessage({
			kind: 'failed',
			failure:
				event.data.mode === 'encrypt'
					? 'read'
					: 'unreadable',
		}),
	);
};
