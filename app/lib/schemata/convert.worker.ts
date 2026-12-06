import { ENTRIES, prepared, type Job, type Reply } from './convert';

const reply = (message: Reply) => postMessage(message);

self.onmessage = async ({ data }: MessageEvent<Job>) => {
	const { index, id, file, identity, values, ready } = data;
	try {
		const conversion = ENTRIES[index];
		// both registries must match
		if (conversion?.id !== id) throw new Error('conversion failed');
		if (ready !== undefined) prepared.set(file, ready);
		const out = await conversion.run(
			file,
			identity,
			values,
			(progress) => reply({ progress }),
			new AbortController().signal,
		);
		reply({ out });
	} catch (cause) {
		const error =
			cause instanceof Error
				? cause
				: new Error(String(cause));
		reply({ error: error.message, name: error.name });
	}
};
