import { flowHooks } from './flow-hooks';
import { shouldShare } from './output-prefs';
import { getSetting } from './settings/store';

function click(url: string, filename: string): void {
	const link = document.createElement('a');
	link.href = url;
	link.download = filename;
	link.click();
}

export function downloadUrl(url: string, filename: string): void {
	const flow = flowHooks.current;
	if (flow?.capturing) {
		void fetch(url)
			.then((response) => response.blob())
			.then((blob) =>
				flow.capture(
					new File([blob], filename, {
						type: blob.type,
					}),
				),
			)
			.catch(() => click(url, filename));
		return;
	}
	if (getSetting('output.saveOrShare') === 'share') {
		void fetch(url)
			.then((response) => response.blob())
			.then((blob) => saveBlob(blob, filename))
			.catch(() => click(url, filename));
		return;
	}
	click(url, filename);
}

function download(blob: Blob, filename: string): void {
	const url = URL.createObjectURL(blob);
	click(url, filename);
	// revoke after download starts
	setTimeout(() => URL.revokeObjectURL(url), 0);
}

/** shares instead when output.saveOrShare is 'share' and the browser can */
export function saveBlob(blob: Blob, filename: string): void {
	const file = new File([blob], filename, { type: blob.type });
	if (!shouldShare(file)) return download(blob, filename);
	navigator.share({ files: [file] }).catch((error: unknown) => {
		const closed =
			error instanceof DOMException &&
			error.name === 'AbortError';
		if (!closed) download(blob, filename);
	});
}

export function downloadBlob(blob: Blob, filename: string): void {
	const flow = flowHooks.current;
	if (flow?.capturing) {
		flow.capture(new File([blob], filename, { type: blob.type }));
		return;
	}
	saveBlob(blob, filename);
}

export function downloadText(
	text: string,
	filename: string,
	mimeType = 'text/plain;charset=utf-8',
): void {
	downloadBlob(new Blob([text], { type: mimeType }), filename);
}
