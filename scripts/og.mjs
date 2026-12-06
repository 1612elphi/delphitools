import { readFileSync, mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import satori from 'satori';
import { Resvg } from '@resvg/resvg-js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const assets = join(root, 'assets/og');
const read = (f) => readFileSync(join(assets, f));
const dataUri = (f, type) =>
	`data:${type};base64,${read(f).toString('base64')}`;

export const OG_SIZE = { width: 1200, height: 630 };

// light theme --canon-card, --canon-foreground, --canon-border
const CARD = '#fcf8ed';
const FOREGROUND = '#14270f';
const HAIRLINE = '#ddd8c2';
// --suite-ink in app/components/suite-box.css (light)
export const INK = {
	primary: '#1e6626',
	errata: '#b96f08',
	schemata: '#2b6a99',
};

export const ogFonts = [700, 400].map((weight) => ({
	name: 'Open Sans Condensed',
	data: read(`open-sans-condensed-${weight}.ttf`),
	weight,
	style: 'normal',
}));

const MARK = dataUri('mark.jpg', 'image/jpeg');
const heroFile = read('hero.png');
const HERO = `data:image/png;base64,${heroFile.toString('base64')}`;
// png dimensions come from ihdr
const HERO_ASPECT = heroFile.readUInt32BE(16) / heroFile.readUInt32BE(20);

const h = (type, props = {}, children) => ({
	type,
	props: children === undefined ? props : { ...props, children },
});

// same lookup as gen-icons: the drawing, else the lucide original
function iconInner(name) {
	const drawn = join(root, 'app/icons', `${name}.svg`);
	const file = existsSync(drawn)
		? drawn
		: join(root, 'node_modules/lucide-static/icons', `${name}.svg`);
	return /<svg[^>]*>([\s\S]*)<\/svg>/.exec(readFileSync(file, 'utf8'))[1];
}

const svgUri = (width, height, body) =>
	`data:image/svg+xml;base64,${Buffer.from(
		`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${body}</svg>`,
	).toString('base64')}`;

const iconAt = (inner, colour, x, y, size) =>
	`<svg x="${x}" y="${y}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="${colour}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`;

// lib/icon-pattern.ts patternStyle at twice the size
const patternTile = (name, colour) => {
	const inner = iconInner(name);
	return svgUri(
		112,
		96,
		iconAt(inner, colour, 8, 4, 40) +
			iconAt(inner, colour, 64, 52, 40),
	);
};

const Frame = (ink, children) =>
	h(
		'div',
		{
			style: {
				display: 'flex',
				width: '100%',
				height: '100%',
				padding: 14,
				backgroundColor: ink,
				fontFamily: 'Open Sans Condensed',
			},
		},
		h(
			'div',
			{
				style: {
					display: 'flex',
					flexDirection: 'column',
					flex: 1,
					overflow: 'hidden',
					backgroundColor: CARD,
					color: FOREGROUND,
				},
			},
			children,
		),
	);

// feathered in from the left, as .dt-suite-pattern
const Pattern = (icon, ink) =>
	h('div', {
		style: {
			position: 'absolute',
			top: 0,
			left: 0,
			width: '100%',
			height: '100%',
			backgroundImage: `url(${patternTile(icon, ink)})`,
			backgroundRepeat: 'repeat',
			backgroundSize: '112px 96px',
			opacity: 0.3,
			maskImage: 'linear-gradient(to right, rgba(0,0,0,0) 40%, rgba(0,0,0,1))',
		},
	});

// .dt-suite-band, frozen
const Band = (text, ink) => {
	const sparkle = svgUri(
		24,
		24,
		iconAt(iconInner('sparkle'), CARD, 0, 0, 24),
	);
	return h(
		'div',
		{
			style: {
				display: 'flex',
				alignItems: 'center',
				height: 56,
				paddingLeft: 24,
				backgroundColor: ink,
				color: CARD,
				fontSize: 24,
				fontWeight: 700,
				letterSpacing: '0.025em',
				whiteSpace: 'nowrap',
				gap: 24,
			},
		},
		[0, 1, 2, 3].flatMap(() => [
			// satori measures before textTransform, so uppercase here
			h(
				'div',
				{ style: { display: 'flex', flexShrink: 0 } },
				text.toUpperCase(),
			),
			h('img', {
				src: sparkle,
				width: 16,
				height: 16,
				style: { flexShrink: 0, opacity: 0.6 },
			}),
		]),
	);
};

// dark pixels become the ink, light ones transparent over the card;
// alpha stretched so the jpeg's cream (luma 0.95) is 0 and its green (0.27) is 1
const markCache = new Map();
const markIn = (ink) => {
	if (!markCache.has(ink)) {
		const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="320" height="320">
			<filter id="ink" color-interpolation-filters="sRGB">
				<feColorMatrix type="matrix" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 -0.3125 -1.0513 -0.1061 0 1.396" result="alpha"/>
				<feFlood flood-color="${ink}"/>
				<feComposite in2="alpha" operator="in"/>
			</filter>
			<image width="320" height="320" filter="url(#ink)" xlink:href="${MARK}"/>
		</svg>`;
		const png = new Resvg(svg).render().asPng();
		markCache.set(
			ink,
			`data:image/png;base64,${png.toString('base64')}`,
		);
	}
	return markCache.get(ink);
};

const Mark = (ink) =>
	h('img', {
		src: markIn(ink),
		width: 112,
		height: 112,
		style: { position: 'absolute', right: 40, top: 40 },
	});

const SiteUrl = () =>
	h(
		'div',
		{
			style: {
				display: 'flex',
				marginTop: 28,
				fontSize: 30,
				opacity: 0.55,
			},
		},
		'https://delphi.tools/',
	);

const Description = (text) =>
	h(
		'div',
		{
			style: {
				display: 'flex',
				maxWidth: 760,
				marginTop: 20,
				fontSize: 40,
				lineHeight: 1.25,
				opacity: 0.75,
			},
		},
		text,
	);

const titleSize = (text) =>
	text.length <= 14
		? 120
		: text.length <= 20
			? 100
			: text.length <= 26
				? 80
				: 64;

const Face = (icon, ink, children) =>
	h(
		'div',
		{
			style: {
				position: 'relative',
				display: 'flex',
				flex: 1,
			},
		},
		[Pattern(icon, ink), Mark(ink), ...children],
	);

/** A tool page: name, description, the shared frame and band. */
export const toolCard = (
	{ name, description, icon },
	band = 'a free tool on delphitools',
	ink = INK.primary,
) =>
	Frame(ink, [
		Face(icon, ink, [
			h(
				'div',
				{
					style: {
						display: 'flex',
						flexDirection: 'column',
						justifyContent: 'flex-end',
						flex: 1,
						padding: '48px 56px 40px',
					},
				},
				[
					h(
						'div',
						{
							style: {
								display: 'flex',
								color: ink,
								fontSize: titleSize(
									name,
								),
								fontWeight: 700,
								lineHeight: 1,
							},
						},
						name,
					),
					description
						? Description(description)
						: null,
					SiteUrl(),
				].filter(Boolean),
			),
		]),
		Band(band, ink),
	]);

const NAME_COLUMN = 176;

/** A suite from tools.ts `suites`: its home-page card at share size. */
export const suiteCard = ({
	tool: { id, name, description, icon },
	word,
	tagline,
	ink = INK[id] ?? INK.primary,
}) =>
	Frame(ink, [
		Face(icon, ink, [
			// .dt-suite-name: reads bottom to top, hairline on its right
			h(
				'div',
				{
					style: {
						position: 'relative',
						display: 'flex',
						width: NAME_COLUMN,
						marginTop: 40,
						marginBottom: 40,
						borderRight: `2px solid ${HAIRLINE}`,
					},
				},
				h(
					'div',
					{
						style: {
							position: 'absolute',
							top: 0,
							left: 0,
							display: 'flex',
							justifyContent:
								'flex-end',
							alignItems: 'center',
							width: 480,
							height: NAME_COLUMN,
							transform: `translate(${(NAME_COLUMN - 480) / 2}px, ${(480 - NAME_COLUMN) / 2}px) rotate(-90deg)`,
							color: ink,
							fontSize: 112,
							fontWeight: 700,
						},
					},
					name,
				),
			),
			h(
				'div',
				{
					style: {
						display: 'flex',
						flexDirection: 'column',
						justifyContent: 'flex-end',
						flex: 1,
						padding: '48px 56px 40px 48px',
					},
				},
				[
					h(
						'div',
						{
							style: {
								display: 'flex',
								color: ink,
								fontSize: 132,
								fontWeight: 700,
								letterSpacing:
									'-0.025em',
								lineHeight: 1,
								opacity: 0.12,
								whiteSpace: 'nowrap',
							},
						},
						word.toUpperCase(),
					),
					Description(description),
					SiteUrl(),
				],
			),
		]),
		Band(tagline, ink),
	]);

const Hero = () =>
	h(
		'div',
		{
			style: {
				display: 'flex',
				flex: 1,
				alignItems: 'center',
				justifyContent: 'center',
			},
		},
		h('img', {
			src: HERO,
			width: 1000,
			height: Math.round(1000 / HERO_ASPECT),
		}),
	);

export const siteCard = () =>
	Frame(INK.primary, [
		Hero(),
		h(
			'div',
			{
				style: {
					display: 'flex',
					justifyContent: 'center',
					paddingBottom: 24,
				},
			},
			SiteUrl(),
		),
	]);

export async function renderPng(element) {
	const svg = await satori(element, { ...OG_SIZE, fonts: ogFonts });
	return new Resvg(svg, {
		fitTo: { mode: 'width', value: OG_SIZE.width },
	})
		.render()
		.asPng();
}

if (import.meta.url === `file://${process.argv[1]}`) {
	const outDir = process.argv[2] ?? join(root, 'tmp/og');
	mkdirSync(outDir, { recursive: true });
	const { allTools, suites } = await import('../app/lib/tools.ts');
	const tool = (id) => allTools.find((t) => t.id === id);
	writeFileSync(
		join(outDir, 'px-to-rem.png'),
		await renderPng(toolCard(tool('px-to-rem'))),
	);
	writeFileSync(
		join(outDir, 'colourblind.png'),
		await renderPng(toolCard(tool('colorblind-sim'))),
	);
	for (const suite of suites)
		writeFileSync(
			join(outDir, `${suite.tool.id}.png`),
			await renderPng(suiteCard(suite)),
		);
	writeFileSync(join(outDir, 'site.png'), await renderPng(siteCard()));
	console.log('wrote', outDir);
}
