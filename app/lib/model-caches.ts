// @huggingface/transformers 3.8.1 utils/hub.js; onnxruntime-web caches nothing
export const MODEL_CACHES = ['transformers-cache'];

export interface ModelCacheEntry {
	cache: string;
	url: string;
	/** org/name from a huggingface.co url, else the url */
	model: string;
	bytes: number;
}

const modelOf = (url: string): string =>
	/^https:\/\/huggingface\.co\/([^/]+\/[^/]+)\//.exec(url)?.[1] ?? url;

async function sizeOf(response: Response | undefined): Promise<number> {
	if (!response) return 0;
	const length = Number(response.headers.get('content-length'));
	if (length > 0) return length;
	return (await response.blob()).size;
}

/** empty where Cache Storage is missing (insecure origin, old Safari) */
export async function listModelCaches(
	names = MODEL_CACHES,
): Promise<ModelCacheEntry[]> {
	if (typeof caches === 'undefined') return [];
	const entries: ModelCacheEntry[] = [];
	for (const name of names) {
		if (!(await caches.has(name))) continue;
		const cache = await caches.open(name);
		for (const request of await cache.keys()) {
			entries.push({
				cache: name,
				url: request.url,
				model: modelOf(request.url),
				bytes: await sizeOf(await cache.match(request)),
			});
		}
	}
	return entries;
}

export async function clearModelCaches(names = MODEL_CACHES): Promise<void> {
	if (typeof caches === 'undefined') return;
	await Promise.all(names.map((name) => caches.delete(name)));
}
