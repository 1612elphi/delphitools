import { drawnSample } from 'delphitools-v2/components/tools/image-compressor/sample';
import { decodeImage } from 'delphitools-v2/lib/decode-image';

// ?imgDiffSample: the image-compressor sample and a copy with one block painted over
export async function samplePair(): Promise<[File, File]> {
	const a = await drawnSample();
	const bitmap = await decodeImage(a);
	const canvas = document.createElement('canvas');
	canvas.width = bitmap.width;
	canvas.height = bitmap.height;
	const context = canvas.getContext('2d')!;
	context.drawImage(bitmap, 0, 0);
	bitmap.close();
	context.fillStyle = '#f6d58e';
	context.fillRect(1000, 300, 360, 240);
	const blob = await new Promise<Blob | null>((resolve) =>
		canvas.toBlob(resolve, 'image/png'),
	);
	return [
		a,
		new File([blob!], 'sample-edited.png', { type: 'image/png' }),
	];
}
