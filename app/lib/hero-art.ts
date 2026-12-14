export interface HeroArt {
	src: string;
	srcDark?: string;
	artist?: string;
	url?: string;
}

export const ART: HeroArt[] = [
	{
		src: '/heroes/delphi.webp',
		artist: 'delphi',
		url: 'https://rmv.fyi/',
	},
	{
		src: '/heroes/Valkyrie.webp',
		artist: 'Valkyrie',
		url: 'https://theslightlychippedmoon.com/',
	},
	{
		src: '/heroes/rowan-oats-1.webp',
		artist: 'Rowan Oats',
		url: 'https://rowanoats.com/',
	},
	{
		src: '/heroes/rowan-oats-2.webp',
		artist: 'Rowan Oats',
		url: 'https://rowanoats.com/',
	},
	{
		src: '/heroes/olive.webp',
		artist: 'olive',
		url: 'https://wikipedia.org/wiki/Olive',
	},
	{
		src: '/heroes/osukguri.webp',
		srcDark: '/heroes/osukguri-dark.webp',
		artist: 'osukguri',
		url: 'https://www.instagram.com/osukguri/',
	},
	{
		src: '/heroes/katrina.webp',
		artist: 'Katrina Wold Art',
		url: 'https://katrinawoldart.com/',
	},
	{
		src: '/heroes/gooblin.webp',
		artist: 'Gooblin Arts',
		url: 'https://gooblin-arts.square.site/',
	},
	{
		src: '/heroes/ash.webp',
		artist: 'Ash Joseph',
		url: 'https://ashjoseph.com/',
	},
	{
		src: '/heroes/missmaple.webp',
		artist: 'Missmaple',
		url: 'https://missmaple.carrd.co/',
	},
	{
		src: '/heroes/artandmagic.webp',
		artist: 'Art&Magic',
		url: 'https://artandmagic.carrd.co/?utm_source=delphitools',
	},
	{
		src: '/heroes/beatrice-lebrun.webp',
		artist: 'Beatrice Lebrun',
		url: 'https://beatricelebrunauthor.com/',
	},
	{
		src: '/heroes/beau.webp',
		artist: 'beau',
		url: 'https://bsky.app/profile/glasswave.bsky.social',
	},
];

/** file basename: delphi, rowan-oats-1, ... */
export const heroArtId = (art: HeroArt): string =>
	art.src.replace(/^.*\//, '').replace(/\.\w+$/, '');

export const HERO_ART_IDS = ART.map(heroArtId);

// html.halloween is set by the boot script in index.html
export const isHalloween = (): boolean =>
	typeof document !== 'undefined' &&
	document.documentElement.classList.contains('halloween');

export const HERO_ART: HeroArt[] = isHalloween()
	? [{ src: '/heroes/garbajtools.gif' }]
	: ART;
