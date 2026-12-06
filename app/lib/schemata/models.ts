import type { BufferGeometry, Mesh, Object3D } from 'three';
import type { Conversion, Progress, Setting, Values } from './convert';

const STL = 'model/stl';
const OBJ = 'model/obj';
// ply has no registration
const PLY = 'model/x-ply';
const GLB = 'model/gltf-binary';
const GLTF = 'model/gltf+json';
const THREE_MF = 'model/3mf';
const MIMES = [STL, OBJ, PLY, GLB, GLTF, THREE_MF];

async function load(file: File, mime: string): Promise<Object3D> {
	const { Mesh, MeshStandardMaterial } = await import('three');
	const solid = (geometry: BufferGeometry) => {
		const normal = geometry.getAttribute('normal');
		// stl writers leave zeros
		if (!normal || normal.array.every((n) => n === 0))
			geometry.computeVertexNormals();
		return new Mesh(
			geometry,
			new MeshStandardMaterial({ color: 0x999999 }),
		);
	};
	switch (mime) {
		case STL: {
			const { STLLoader } =
				await import('three/examples/jsm/loaders/STLLoader.js');
			return solid(
				new STLLoader().parse(await file.arrayBuffer()),
			);
		}
		case PLY: {
			const { PLYLoader } =
				await import('three/examples/jsm/loaders/PLYLoader.js');
			return solid(
				new PLYLoader().parse(await file.arrayBuffer()),
			);
		}
		case OBJ: {
			const { OBJLoader } =
				await import('three/examples/jsm/loaders/OBJLoader.js');
			return new OBJLoader().parse(await file.text());
		}
		case THREE_MF: {
			const { ThreeMFLoader } =
				await import('three/examples/jsm/loaders/3MFLoader.js');
			return new ThreeMFLoader().parse(
				await file.arrayBuffer(),
			);
		}
		default: {
			const [{ GLTFLoader }, { LoadingManager }] =
				await Promise.all([
					import('three/examples/jsm/loaders/GLTFLoader.js'),
					import('three'),
				]);
			// blocks external uris
			const manager = new LoadingManager().setURLModifier(
				(url) =>
					/^(data|blob):/.test(url)
						? url
						: 'data:,',
			);
			// ponytail: one file only; a .gltf that names external buffers or images fails here
			const gltf = await new GLTFLoader(manager).parseAsync(
				await file.arrayBuffer(),
				'',
			);
			return gltf.scene;
		}
	}
}

function meshes(root: Object3D): Mesh[] {
	const found: Mesh[] = [];
	root.updateMatrixWorld(true);
	root.traverse((node) => {
		if ((node as Mesh).isMesh) found.push(node as Mesh);
	});
	return found;
}

async function triangleLists(root: Object3D): Promise<Float32Array[]> {
	const { Vector3 } = await import('three');
	const point = new Vector3();
	return meshes(root).map((mesh) => {
		const position = mesh.geometry.getAttribute('position');
		const index = mesh.geometry.getIndex();
		const corners = index ? index.count : position.count;
		const soup = new Float32Array(corners * 3);
		for (let i = 0; i < corners; i++) {
			point.fromBufferAttribute(
				position,
				index ? index.getX(i) : i,
			).applyMatrix4(mesh.matrixWorld);
			point.toArray(soup, i * 3);
		}
		return soup;
	});
}

const FOV = 30;

async function view(root: Object3D) {
	const THREE = await import('three');
	const sphere = new THREE.Box3()
		.setFromObject(root)
		.getBoundingSphere(new THREE.Sphere());
	const camera = new THREE.PerspectiveCamera(FOV, 1);
	const distance = sphere.radius / Math.sin(((FOV / 2) * Math.PI) / 180);
	camera.near = distance / 100;
	camera.far = distance * 4;
	return {
		camera,
		centre: sphere.center,
		// turn 0 to 1
		aim: (turn: number) => {
			const angle = Math.PI / 4 + turn * Math.PI * 2;
			camera.position
				.set(
					Math.SQRT2 * Math.sin(angle),
					0.7,
					Math.SQRT2 * Math.cos(angle),
				)
				.normalize()
				.multiplyScalar(distance * 1.05)
				.add(sphere.center);
			camera.lookAt(sphere.center);
			camera.updateProjectionMatrix();
		},
	};
}

function dispose(root: Object3D) {
	for (const mesh of meshes(root)) {
		mesh.geometry.dispose();
		for (const material of [mesh.material].flat())
			material.dispose();
	}
}

async function stage(root: Object3D, size: number, ground?: number) {
	const THREE = await import('three');
	const canvas = new OffscreenCanvas(size, size);
	const renderer = new THREE.WebGLRenderer({
		canvas,
		antialias: true,
		alpha: ground === undefined,
		// frames read after render
		preserveDrawingBuffer: true,
	});
	if (ground !== undefined) renderer.setClearColor(ground, 1);
	const scene = new THREE.Scene();
	scene.add(root);
	scene.add(new THREE.HemisphereLight(0xffffff, 0x555555, 2));
	const sun = new THREE.DirectionalLight(0xffffff, 2);
	const { camera, centre, aim } = await view(root);
	sun.target.position.copy(centre);
	scene.add(sun, sun.target);
	return {
		canvas,
		shoot(turn: number) {
			aim(turn);
			// light turns with camera
			sun.position
				.copy(camera.position)
				.sub(centre)
				.applyAxisAngle(camera.up, 0.6)
				.setY(camera.position.distanceTo(centre))
				.add(centre);
			renderer.render(scene, camera);
		},
		close() {
			dispose(root);
			renderer.dispose();
			renderer.forceContextLoss();
		},
	};
}

async function render(root: Object3D, values: Values): Promise<Blob> {
	const shot = await stage(root, values['size'] as number);
	try {
		shot.shoot(0);
		return await shot.canvas.convertToBlob({ type: 'image/png' });
	} finally {
		shot.close();
	}
}

const FPS = [12, 24, 30];

function turntable(container: 'mp4' | 'webm' | 'gif') {
	return async (
		root: Object3D,
		values: Values,
		progress: Progress,
		signal: AbortSignal,
	): Promise<Blob> => {
		const encoder = await import('./model-video');
		const shot = await stage(
			root,
			values['size'] as number,
			0xffffff,
		);
		const fps = FPS[values['fps'] as number]!;
		const frames = Math.round((values['seconds'] as number) * fps);
		const draw = (i: number) => shot.shoot(i / frames);
		try {
			return container === 'gif'
				? await encoder.encodeGif(
						shot.canvas,
						frames,
						fps,
						draw,
						progress,
						signal,
					)
				: await encoder.encodeVideo(
						shot.canvas,
						frames,
						fps,
						container,
						draw,
						progress,
						signal,
					);
		} finally {
			shot.close();
		}
	};
}

const TURNTABLE: Setting[] = [
	{
		id: 'size',
		nerd: true,
		label: 'Size',
		type: 'number',
		min: 128,
		max: 2048,
		// even sizes for h.264
		step: 64,
		initial: 512,
		unit: 'px',
	},
	{
		id: 'seconds',
		nerd: true,
		label: 'Length',
		type: 'slider',
		min: 1,
		max: 20,
		step: 1,
		initial: 4,
		unit: 's',
	},
	{
		id: 'fps',
		nerd: true,
		label: 'Frame rate',
		type: 'choice',
		items: FPS.map((n) => `${n} fps`),
		initial: 1,
	},
];

// no hidden-line removal
async function wireframe(root: Object3D, values: Values): Promise<string> {
	const { EdgesGeometry, Vector3 } = await import('three');
	const size = values['size'] as number;
	const { camera, aim } = await view(root);
	aim(0);
	camera.updateMatrixWorld();
	const point = new Vector3();
	const xy = (n: number) => Math.round(n * size * 50) / 100;
	const paths = meshes(root).map((mesh) => {
		const edges = new EdgesGeometry(mesh.geometry, 1);
		const position = edges.getAttribute('position');
		let d = '';
		for (let i = 0; i < position.count; i++) {
			point.fromBufferAttribute(position, i)
				.applyMatrix4(mesh.matrixWorld)
				.project(camera);
			d += `${i % 2 ? 'L' : 'M'}${xy(point.x + 1)} ${xy(1 - point.y)}`;
		}
		edges.dispose();
		return d && `<path d="${d}"/>`;
	});
	return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><g fill="none" stroke="#000" stroke-width="${size / 1024}" stroke-linecap="round">${paths.join('')}</g></svg>`;
}

const UP_AXIS: Setting = {
	id: 'up',
	label: 'Up axis',
	type: 'choice',
	// stl z-up, gltf y-up
	items: ['Keep', 'Z to Y', 'Y to Z'],
	initial: 0,
	nerd: true,
};

function model(
	id: string,
	label: string,
	mime: string,
	write: (
		root: Object3D,
		values: Values,
		progress: Progress,
		signal: AbortSignal,
	) => Promise<BlobPart>,
	settings: Setting[] = [],
	ext = id,
	via?: string,
): Conversion {
	return {
		id,
		label,
		ext,
		output: { mime, animated: id === 'turntable-gif' },
		via,
		// 3mf DOMParser, usdz canvas
		main: (identity) =>
			identity.mime === THREE_MF ||
			(id === 'usdz' &&
				identity.mime.startsWith('model/gltf')),
		accepts: (identity) =>
			MIMES.includes(identity.mime) && identity.mime !== mime,
		settings: [...settings, UP_AXIS],
		async run(file, identity, values, progress, signal) {
			let root: Object3D;
			try {
				root = await load(file, identity.mime);
			} catch (cause) {
				throw new Error('unreadable model', { cause });
			}
			signal.throwIfAborted();
			if (!meshes(root).length)
				throw new Error('no triangles');
			root.rotation.x =
				[0, -Math.PI / 2, Math.PI / 2][
					values['up'] as number
				] ?? 0;
			root.updateMatrixWorld(true);
			progress(0.5);
			let part: BlobPart;
			try {
				part = await write(
					root,
					values,
					(f) => progress(0.5 + f / 2),
					signal,
				);
			} catch (cause) {
				signal.throwIfAborted();
				if (
					cause instanceof Error &&
					cause.message === 'no video encoder'
				)
					throw cause;
				throw new Error('export failed', { cause });
			}
			return part instanceof Blob
				? part
				: new Blob([part], { type: mime });
		},
	};
}

export const MODEL_CONVERSIONS: Conversion[] = [
	model('stl', 'STL', STL, async (root) => {
		const { STLExporter } =
			await import('three/examples/jsm/exporters/STLExporter.js');
		return new STLExporter().parse(root, { binary: true });
	}),
	model('obj', 'OBJ', OBJ, async (root) => {
		const { OBJExporter } =
			await import('three/examples/jsm/exporters/OBJExporter.js');
		return new OBJExporter().parse(root);
	}),
	model('ply', 'PLY', PLY, async (root) => {
		const { PLYExporter } =
			await import('three/examples/jsm/exporters/PLYExporter.js');
		return new Promise<ArrayBuffer>((resolve) =>
			new PLYExporter().parse(root, (data) => resolve(data), {
				binary: true,
				littleEndian: true,
			}),
		);
	}),
	model('glb', 'GLB', GLB, async (root) => {
		const { GLTFExporter } =
			await import('three/examples/jsm/exporters/GLTFExporter.js');
		return (await new GLTFExporter().parseAsync(root, {
			binary: true,
		})) as ArrayBuffer;
	}),
	model('3mf', '3MF', THREE_MF, async (root) => {
		const { write3mf } = await import('./model-3mf');
		return write3mf(
			await triangleLists(root),
		) as Uint8Array<ArrayBuffer>;
	}),
	model('usdz', 'USDZ', 'model/vnd.usdz+zip', async (root) => {
		const { MeshStandardMaterial } = await import('three');
		const { USDZExporter } =
			await import('three/examples/jsm/exporters/USDZExporter.js');
		// usdz needs standard material
		for (const mesh of meshes(root))
			if (
				!(
					mesh.material as {
						isMeshStandardMaterial?: true;
					}
				).isMeshStandardMaterial
			)
				mesh.material = new MeshStandardMaterial({
					color: 0x999999,
				});
		return await new USDZExporter().parseAsync(root);
	}),
	model(
		'render',
		'Rendered PNG',
		'image/png',
		render,
		[
			{
				id: 'size',
				nerd: true,
				label: 'Size',
				type: 'number',
				min: 256,
				max: 4096,
				step: 256,
				initial: 1024,
				unit: 'px',
			},
		],
		'png',
		'render',
	),
	model(
		'turntable',
		'Turntable MP4',
		'video/mp4',
		turntable('mp4'),
		TURNTABLE,
		'mp4',
		'turntable',
	),
	model(
		'turntable-webm',
		'Turntable WebM',
		'video/webm',
		turntable('webm'),
		TURNTABLE,
		'webm',
		'turntable',
	),
	model(
		'turntable-gif',
		'Turntable GIF',
		'image/gif',
		turntable('gif'),
		TURNTABLE,
		'gif',
		'turntable',
	),
	model(
		'wireframe',
		'Wireframe SVG',
		'image/svg+xml',
		wireframe,
		[
			{
				id: 'size',
				nerd: true,
				label: 'Size',
				type: 'number',
				min: 256,
				max: 4096,
				step: 256,
				initial: 1024,
				unit: 'px',
			},
		],
		'svg',
		'wireframe',
	),
];
