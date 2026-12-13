import { module, test } from 'qunit';
import fc from 'fast-check';
import {
	compressImageData,
	stopCompression,
} from 'delphitools-v2/lib/image-compress';

// matches holds() seed
const SEED = 0x64656c70;

module('Property | fix image-compressor', function () {
	// f1246787
	test('stopCompression: every pending encode rejects with the reason, the next gets a new worker', async function (assert) {
		const workers: { ended: boolean }[] = [];
		class FakeWorker {
			ended = false;
			constructor() {
				workers.push(this);
			}
			postMessage() {}
			terminate() {
				this.ended = true;
			}
		}
		const scope = globalThis as { Worker: unknown };
		const real = scope.Worker;
		scope.Worker = FakeWorker;
		const image = {
			width: 1,
			height: 1,
			data: new Uint8ClampedArray(4),
		} as ImageData;
		try {
			await fc.assert(
				fc.asyncProperty(
					fc.integer({ min: 1, max: 6 }),
					fc.oneof(
						fc
							.string()
							.map(
								(m) =>
									new Error(
										m,
									),
							),
						fc.string(),
					),
					async (count, reason) => {
						stopCompression('reset');
						workers.length = 0;
						const encodes = Array.from(
							{ length: count },
							() =>
								compressImageData(
									image,
									'webp',
								),
						);
						stopCompression(reason);
						const settled =
							await Promise.allSettled(
								encodes,
							);
						const next = compressImageData(
							image,
							'webp',
						);
						next.catch(() => {});
						return (
							settled.every(
								(s) =>
									s.status ===
										'rejected' &&
									(reason instanceof
									Error
										? s.reason ===
											reason
										: (
												s.reason as Error
											)
												.message ===
											reason),
							) &&
							workers.length === 2 &&
							workers[0]!.ended &&
							!workers[1]!.ended
						);
					},
				),
				{ seed: SEED, numRuns: 100 },
			);
			assert.ok(true);
		} finally {
			stopCompression('reset');
			scope.Worker = real;
		}
	});
});
