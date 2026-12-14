import { check, finish, launch, sleep, visit } from './harness.mjs';

const { browser, page } = await launch();

const dropFile = async (selector, name, type) => {
	await page.evaluate(
		([sel, n, t]) => {
			const transfer = new DataTransfer();
			transfer.items.add(new File(['x'], n, { type: t }));
			document.querySelector(sel).dispatchEvent(
				new DragEvent('drop', { dataTransfer: transfer, bubbles: true }),
			);
		},
		[selector, name, type],
	);
	await sleep(400);
};
const openInIds = () =>
	page.evaluate(() =>
		[...document.querySelectorAll('.dt-atlas-open [data-tool]')].map(
			(a) => a.dataset.tool,
		),
	);

await visit(page, '/tools/image-atlas');
check(
	'image-atlas: the open-in block is inert before a file',
	await page.evaluate(
		() =>
			!!document.querySelector('.ia-open--blank[inert] .dt-atlas-open [data-tool]') &&
			!document.querySelector('.ia-open:not([inert])'),
	),
);
await page.evaluate(
	() =>
		new Promise((resolve) => {
			const canvas = document.createElement('canvas');
			canvas.width = 8;
			canvas.height = 8;
			canvas.toBlob((blob) => {
				const transfer = new DataTransfer();
				transfer.items.add(
					new File([blob], 'IMG_2041.png', { type: 'image/png' }),
				);
				document.querySelector('.image-atlas').dispatchEvent(
					new DragEvent('drop', { dataTransfer: transfer, bubbles: true }),
				);
				resolve();
			}, 'image/png');
		}),
);
await sleep(600);
const imageTools = await openInIds();
check('image-atlas: open-in lists image tools', imageTools.includes('metadata-stripper'));
check('image-atlas: open-in omits itself', !imageTools.includes('image-atlas'));
check(
	'image-atlas: open-in omits route-only entries',
	!imageTools.includes('substrata'),
);

// page.click hangs mid-navigation
await page.evaluate(() =>
	document.querySelector('.dt-atlas-open [data-tool="metadata-stripper"]').click(),
);
await page
	.waitForFunction(
		() =>
			location.pathname === '/tools/metadata-stripper' &&
			!!document.querySelector('.ms-source .canon-row-title'),
		{ timeout: 15000 },
	)
	.catch(() => {});
const handed = await page
	.$eval('.ms-source .canon-row-title', (el) => el.textContent.trim())
	.catch(() => '');
check('image-atlas: picking a tool hands the file over', handed.startsWith('IMG_2041'));

await visit(page, '/tools/video-atlas');
await dropFile('.video-atlas', 'clip.mp4', 'video/mp4');
check('video-atlas: open-in lists video tools', (await openInIds()).includes('video-muter'));

await visit(page, '/tools/audio-atlas');
await dropFile('.audio-atlas', 'take.mp3', 'audio/mpeg');
check('audio-atlas: open-in lists audio tools', (await openInIds()).includes('audio-trimmer'));

await visit(page, '/');
const paneRows = async (id, n) => {
	await page.click(`.dt-nav-drill[data-category="${id}"]`);
	await sleep(400);
	const rows = await page.$$eval(
		'.dt-nav-pane:last-child .canon-sidebar-row:not(.dt-nav-back)',
		(els) => els.map((el) => el.textContent.trim()),
	);
	await page.click('.dt-nav-pane:last-child .dt-nav-back');
	await sleep(400);
	return rows.slice(0, n);
};
const nav = {
	images: await paneRows('img-assets', 2),
	av: await paneRows('audio-video', 3),
	colour: await paneRows('colour', 2),
};
check('sidebar: Image Atlas leads its category', nav.images[0] === 'Image Atlas', nav.images.join());
check('sidebar: Audio and Video Atlas lead theirs', nav.av[0] === 'Audio Atlas' && nav.av[1] === 'Video Atlas', nav.av.join());
check('sidebar: Colour Atlas leads its category', nav.colour[0] === 'Colour Atlas', nav.colour.join());

await finish(browser);
