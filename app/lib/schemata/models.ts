import type { BufferGeometry, Mesh, Object3D } from 'three';
import type { Conversion, Setting } from './convert';

const STL = 'model/stl';
const OBJ = 'model/obj';
// ply has no registration
const PLY = 'model/x-ply';
const GLB = 'model/gltf-binary';
const GLTF = 'model/gltf+json';
const THREE_MF = 'model/3mf';
const MIMES = [STL, OBJ, PLY, GLB, GLTF, THREE_MF];

const latin1 = new TextDecoder('latin1');

/** The model type of a file wasmagic reports as text, JSON, ZIP or data; null when it is none of them. */
export function detect(
	head: Uint8Array,
	file: File,
	mime: string,
): string | null {
	const start = latin1.decode(head.subarray(0, 512));
	if (start.startsWith('glTF')) return GLB;
	if (/^ply\r?\n/.test(start)) return PLY;
	if (head.length >= 84) {
		const count = new DataView(
			head.buffer,
			head.byteOffset,
			head.byteLength,
		).getUint32(80, true);
		// binary stl: 84+50n bytes
		if (count > 0 && file.size === 84 + 50 * count) return STL;
	}
	const text = latin1.decode(head);
	if (/^\s*solid\b/.test(start) && text.includes('facet')) return STL;
	// ponytail: finds the model part by its conventional name in the first 1 MiB; read the package relationships if a writer names it otherwise
	if (start.startsWith('PK') && text.includes('3D/3dmodel.model'))
		return THREE_MF;
	if (/^\s*\{/.test(start) && /"asset"\s*:\s*\{/.test(text)) return GLTF;
	if (
		mime.startsWith('text/') &&
		/^v\s+-?[\d.]/m.test(text) &&
		/^f\s+\d/m.test(text)
	)
		return OBJ;
	return null;
}

async function load(file: File, mime: string): Promise<Object3D> {
	const { Mesh, MeshStandardMaterial } = await import('three');
	const solid = (geometry: BufferGeometry) => {
		if (!geometry.getAttribute('normal'))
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

async function render(root: Object3D, size: number): Promise<Blob> {
	const THREE = await import('three');
	const canvas = new OffscreenCanvas(size, size);
	const renderer = new THREE.WebGLRenderer({
		canvas,
		antialias: true,
		alpha: true,
	});
	try {
		const scene = new THREE.Scene();
		scene.add(root);
		scene.add(new THREE.HemisphereLight(0xffffff, 0x555555, 2));
		const sun = new THREE.DirectionalLight(0xffffff, 2);
		sun.position.set(2, 3, 1);
		scene.add(sun);
		const sphere = new THREE.Box3()
			.setFromObject(root)
			.getBoundingSphere(new THREE.Sphere());
		const fov = 30;
		const camera = new THREE.PerspectiveCamera(fov, 1);
		const distance =
			sphere.radius / Math.sin(((fov / 2) * Math.PI) / 180);
		camera.position
			.set(1, 0.7, 1)
			.normalize()
			.multiplyScalar(distance * 1.05)
			.add(sphere.center);
		camera.near = distance / 100;
		camera.far = distance * 4;
		camera.lookAt(sphere.center);
		camera.updateProjectionMatrix();
		renderer.render(scene, camera);
		// buffer clears after task
		return await canvas.convertToBlob({ type: 'image/png' });
	} finally {
		renderer.dispose();
	}
}

const UP_AXIS: Setting = {
	id: 'up',
	label: 'Up axis',
	type: 'choice',
	// stl z-up, gltf y-up
	items: ['Keep', 'Z to Y', 'Y to Z'],
	initial: 0,
};

function model(
	id: string,
	label: string,
	mime: string,
	write: (root: Object3D, size: number) => Promise<BlobPart>,
	settings: Setting[] = [],
	ext = id,
): Conversion {
	return {
		id,
		label,
		ext,
		accepts: (identity) =>
			MIMES.includes(identity.mime) && identity.mime !== mime,
		settings: [...settings, UP_AXIS],
		async run(file, identity, values, progress) {
			let root: Object3D;
			try {
				root = await load(file, identity.mime);
			} catch (cause) {
				throw new Error('unreadable model', { cause });
			}
			if (!meshes(root).length)
				throw new Error('no triangles');
			root.rotation.x =
				[0, -Math.PI / 2, Math.PI / 2][
					values['up'] as number
				] ?? 0;
			root.updateMatrixWorld(true);
			progress(0.5);
			const part = await write(
				root,
				(values['size'] as number) ?? 0,
			);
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
	),
];
