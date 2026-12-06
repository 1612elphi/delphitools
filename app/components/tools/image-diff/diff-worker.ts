import {
	diffPixels,
	type DiffStats,
	type Frame,
	type Rect,
} from 'delphitools-v2/components/tools/image-diff/diff';

/** New images with a frame, or only a new threshold for the held ones. */
export type DiffRequest =
	| {
			id: number;
			a: ImageBitmap;
			b: ImageBitmap;
			frame: Frame;
			threshold: number;
	  }
	| { id: number; threshold: number };

export interface DiffReply {
	id: number;
	stats?: DiffStats;
	heatmap?: ImageData;
}

// tsconfig lacks worker lib
const scope = self as unknown as {
	onmessage: ((event: MessageEvent<DiffRequest>) => void) | null;
	postMessage(reply: DiffReply, transfer?: Transferable[]): void;
};

let held:
	| { a: Uint8ClampedArray; b: Uint8ClampedArray; width: number }
	| undefined;

function pixels(bitmap: ImageBitmap, frame: Frame, at: Rect) {
	const canvas = new OffscreenCanvas(frame.width, frame.height);
	const context = canvas.getContext('2d', {
		willReadFrequently: true,
	})!;
	context.drawImage(bitmap, at.x, at.y, at.width, at.height);
	bitmap.close();
	return context.getImageData(0, 0, frame.width, frame.height).data;
}

scope.onmessage = ({ data }) => {
	if ('frame' in data) {
		const { frame } = data;
		held = {
			a: pixels(data.a, frame, frame.a),
			b: pixels(data.b, frame, frame.b),
			width: frame.width,
		};
	}
	if (!held) return scope.postMessage({ id: data.id });
	const heatmap = new ImageData(
		held.width,
		held.a.length / 4 / held.width,
	);
	const stats = diffPixels(
		held.a,
		held.b,
		held.width,
		data.threshold,
		heatmap.data,
	);
	scope.postMessage({ id: data.id, stats, heatmap }, [
		heatmap.data.buffer,
	]);
};
