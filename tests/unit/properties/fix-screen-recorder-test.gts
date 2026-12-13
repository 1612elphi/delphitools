import { module, test } from 'qunit';
import fc from 'fast-check';
import { render } from '@ember/test-helpers';
import { setupRenderingTest } from 'delphitools-v2/tests/helpers';
import ScreenRecorder from 'delphitools-v2/components/tools/screen-recorder';
import { holdsAsync } from '../../helpers/property';

class Probe extends ScreenRecorder {
	static last: Probe;
	constructor(...args: ConstructorParameters<typeof ScreenRecorder>) {
		super(...args);
		Probe.last = this;
	}
}

const cancels = ['NotAllowedError', 'AbortError'];
const errorName = fc.constantFrom(
	...cancels,
	'NotFoundError',
	'NotReadableError',
	'OverconstrainedError',
	'InvalidStateError',
	'TypeError',
);
const candidates = [
	'video/webm;codecs=vp9,opus',
	'video/webm;codecs=vp8,opus',
	'video/webm;codecs=vp9',
	'video/webm;codecs=vp8',
	'video/webm',
];

interface Stubs {
	display: () => Promise<MediaStream>;
	mic?: () => Promise<MediaStream>;
	supported?: (type: string) => boolean;
}

async function recordWith(micMixIn: boolean, stubs: Stubs) {
	const calls = { display: 0, mic: 0 };
	const made: { stream: MediaStream; options: MediaRecorderOptions }[] =
		[];
	const devices = navigator.mediaDevices as unknown as Record<
		string,
		unknown
	>;
	const saved = {
		recorder: window.MediaRecorder,
		context: window.AudioContext,
	};
	Object.defineProperty(devices, 'getDisplayMedia', {
		configurable: true,
		value: () => (calls.display++, stubs.display()),
	});
	Object.defineProperty(devices, 'getUserMedia', {
		configurable: true,
		value: () => (calls.mic++, stubs.mic!()),
	});
	window.MediaRecorder = class {
		static isTypeSupported(type: string) {
			return stubs.supported!(type);
		}
		constructor(
			stream: MediaStream,
			options: MediaRecorderOptions,
		) {
			made.push({ stream, options });
			throw new Error('stub');
		}
	} as unknown as typeof MediaRecorder;
	window.AudioContext = class {
		constructor() {
			throw new Error('stub');
		}
	} as unknown as typeof AudioContext;
	const tool = Probe.last;
	tool.micMixIn = micMixIn;
	try {
		tool.record();
		while (tool.starting)
			await new Promise((r) => setTimeout(r, 0));
	} finally {
		delete devices.getDisplayMedia;
		delete devices.getUserMedia;
		window.MediaRecorder = saved.recorder;
		window.AudioContext = saved.context;
	}
	return { calls, made, error: tool.error };
}

module('Property | fix screen-recorder', function (hooks) {
	setupRenderingTest(hooks);

	hooks.beforeEach(async function () {
		await render(<template><Probe /></template>);
	});

	test('cfc3b9bd cancelling the screen picker opens it once, with no error', async function (assert) {
		await holdsAsync(
			assert,
			fc.asyncProperty(
				errorName,
				errorName,
				async (first, second) => {
					const names = [first, second];
					const { calls, error } =
						await recordWith(false, {
							display: () =>
								Promise.reject(
									new DOMException(
										'stub',
										names.shift(),
									),
								),
						});
					const cancelled =
						cancels.includes(first) ||
						cancels.includes(second);
					return (
						calls.display ===
							(cancels.includes(first)
								? 1
								: 2) &&
						(error === '') === cancelled
					);
				},
			),
			40,
		);
	});

	test('cfc3b9bd a refused microphone is asked for once', async function (assert) {
		const canvas = document.createElement('canvas');
		await holdsAsync(
			assert,
			fc.asyncProperty(errorName, async (name) => {
				const { calls, made } = await recordWith(true, {
					display: () =>
						Promise.resolve(
							canvas.captureStream(),
						),
					mic: () =>
						Promise.reject(
							new DOMException(
								'stub',
								name,
							),
						),
					supported: () => true,
				});
				return calls.mic === 1 && made.length === 1;
			}),
			20,
		);
	});

	test('9e418e59 a recording without audio never asks for opus, and a failing type probe is survived', async function (assert) {
		const canvas = document.createElement('canvas');
		const context = new AudioContext();
		try {
			await holdsAsync(
				assert,
				fc.asyncProperty(
					fc.boolean(),
					fc.subarray(candidates),
					fc.boolean(),
					async (
						withAudio,
						supported,
						throwing,
					) => {
						const tracks = [
							...canvas
								.captureStream()
								.getVideoTracks(),
							...(withAudio
								? context
										.createMediaStreamDestination()
										.stream.getAudioTracks()
								: []),
						];
						const { made } =
							await recordWith(
								false,
								{
									display: () =>
										Promise.resolve(
											new MediaStream(
												tracks,
											),
										),
									supported: (
										type,
									) => {
										if (
											throwing
										)
											throw new Error(
												'stub',
											);
										return supported.includes(
											type,
										);
									},
								},
							);
						if (made.length !== 1)
							return false;
						const { stream, options } =
							made[0]!;
						const mime = options.mimeType;
						const usable = supported.filter(
							(type) =>
								withAudio ||
								!type.includes(
									'opus',
								),
						);
						return (
							stream.getAudioTracks()
								.length ===
								(withAudio
									? 1
									: 0) &&
							stream.getVideoTracks()
								.length === 1 &&
							(throwing ||
							usable.length === 0
								? mime ===
									undefined
								: usable.includes(
										mime!,
									)) &&
							(options.audioBitsPerSecond !==
								undefined) ===
								withAudio
						);
					},
				),
				40,
			);
		} finally {
			await context.close();
		}
	});
});
