import { strToU8, zipSync } from 'fflate';

const CONTENT_TYPES =
	'<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>';
const RELS =
	'<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>';

/**
 * A 3MF package (core spec 1.3) with one object per solid.
 * A solid is a triangle list: nine numbers per triangle, in world space.
 * Equal positions become one vertex, and a triangle left with two equal corners is dropped: the spec forbids both.
 * The source formats carry no unit, so the coordinates are written as millimetres, the 3MF default.
 */
export function write3mf(solids: ArrayLike<number>[]): Uint8Array {
	const objects: string[] = [];
	const items: string[] = [];
	for (const soup of solids) {
		const seen = new Map<string, number>();
		const vertices: string[] = [];
		const triangles: string[] = [];
		const corner = [0, 0, 0];
		for (let at = 0; at + 8 < soup.length; at += 9) {
			for (let c = 0; c < 3; c++) {
				const x = soup[at + c * 3]!;
				const y = soup[at + c * 3 + 1]!;
				const z = soup[at + c * 3 + 2]!;
				const key = `${x} ${y} ${z}`;
				let index = seen.get(key);
				if (index === undefined) {
					index = vertices.length;
					seen.set(key, index);
					vertices.push(
						`<vertex x="${x}" y="${y}" z="${z}"/>`,
					);
				}
				corner[c] = index;
			}
			const [a, b, c] = corner;
			if (a !== b && b !== c && a !== c)
				triangles.push(
					`<triangle v1="${a}" v2="${b}" v3="${c}"/>`,
				);
		}
		if (!triangles.length) continue;
		const id = objects.length + 1;
		objects.push(
			`<object id="${id}" type="model"><mesh><vertices>${vertices.join('')}</vertices><triangles>${triangles.join('')}</triangles></mesh></object>`,
		);
		items.push(`<item objectid="${id}"/>`);
	}
	if (!objects.length) throw new Error('no triangles');
	const model = `<?xml version="1.0" encoding="UTF-8"?><model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><resources>${objects.join('')}</resources><build>${items.join('')}</build></model>`;
	return zipSync({
		'[Content_Types].xml': strToU8(CONTENT_TYPES),
		'_rels/.rels': strToU8(RELS),
		'3D/3dmodel.model': strToU8(model),
	});
}
