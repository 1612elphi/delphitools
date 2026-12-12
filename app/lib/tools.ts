// ios requires extensions
export const AUDIO_ACCEPT = [
	'audio/*',
	'.mp3',
	'.m4a',
	'.wav',
	'.aac',
	'.flac',
	'.ogg',
	'.oga',
	'.opus',
	'.aiff',
	'.caf',
];

export const VIDEO_ACCEPT = [
	'video/*',
	'.mp4',
	'.m4v',
	'.mov',
	'.webm',
	'.mkv',
	'.avi',
];
export const SUBTITLE_ACCEPT = ['.srt', '.vtt'];
export const TEXT_ACCEPT = ['.md', '.txt', 'text/markdown', 'text/plain'];

export const COLOUR_OUTPUT = 'colour';

export const acceptAttr = (list: readonly string[]): string => list.join(',');

export type IconName = string;

export interface Tool {
	id: string;
	name: string;
	description: string;
	icon: IconName;
	href: string;
	beta?: boolean;
	external?: boolean;
	// opens magazine page
	magazine?: boolean;
	route?: string;
	highlight?: boolean;
	atlas?: boolean;
	// kit-built; drawer marker
	canon?: boolean;
	// may exceed 1200 px
	expands?: boolean;
	accepts?: string[];
	carryColour?: boolean;
	// same vocabulary as accepts
	produces?: string[];
	keywords?: string[];
	// registry file when not id
	component?: string;
}

export interface ToolCategory {
	id: string;
	name: string;
	tools: Tool[];
}

export const CANON_KIT_ID = 'canon-ui-kit';

export const toolCategories: ToolCategory[] = [
	{
		id: 'social-media',
		name: 'Social Media',
		tools: [
			{
				id: 'matte-genny',
				name: 'Matte Generator',
				description:
					'Put non-square images on a square matte',
				icon: 'square',
				href: '/tools/matte-genny',
				canon: true,
				expands: true,
				produces: ['image/png'],
				accepts: ['image/*'],
			},
			{
				id: 'scroll-genny',
				name: 'Seamless Scroll Generator',
				description:
					'Split images for Instagram carousel scrolls',
				icon: 'gallery-vertical',
				href: '/tools/scroll-genny',
				canon: true,
				expands: true,
				produces: ['image/png'],
				accepts: ['image/*'],
			},
			{
				id: 'social-cropper',
				name: 'Social Media Cropper',
				description:
					'Crop images for Instagram, Bluesky & Threads',
				icon: 'crop',
				href: '/tools/social-cropper',
				produces: ['image/png'],
				accepts: ['image/*'],
				canon: true,
				expands: true,
			},
			{
				id: 'watermarker',
				name: 'Watermarker',
				description: 'Add watermarks to images',
				icon: 'stamp',
				href: '/tools/watermarker',
				canon: true,
				expands: true,
				produces: ['image/png'],
				accepts: ['image/*'],
			},
		],
	},
	{
		id: 'colour',
		name: 'Colour',
		tools: [
			{
				id: 'colour-atlas',
				name: 'Colour Atlas',
				description:
					'Everything about one colour, on one page',
				icon: 'swatch-book',
				href: '/tools/colour-atlas',
				atlas: true,
				carryColour: true,
				canon: true,
				expands: true,
			},
			{
				id: 'colorblind-sim',
				name: 'Colour Blindness Simulator',
				description:
					'Simulate how colours appear to colour blind users',
				icon: 'eye',
				href: '/tools/colorblind-sim',
				accepts: ['image/*'],
				carryColour: true,
				canon: true,
				expands: true,
			},
			{
				id: 'colour-converter',
				name: 'Colour Converter',
				description: 'Convert between colour formats',
				icon: 'pipette',
				href: '/tools/colour-converter',
				produces: [COLOUR_OUTPUT],
				carryColour: true,
				canon: true,
				expands: true,
			},
			{
				id: 'contrast-checker',
				name: 'Contrast Checker',
				description:
					'Check WCAG colour contrast compliance',
				icon: 'contrast',
				href: '/tools/contrast-checker',
				carryColour: true,
				canon: true,
			},
			{
				id: 'gradient-genny',
				name: 'Gradient Generator',
				description:
					'Create linear, corner, and freeform gradients',
				icon: 'blend',
				href: '/tools/gradient-genny',
				produces: ['image/png'],
				carryColour: true,
				canon: true,
				expands: true,
			},
			{
				id: 'harmony-genny',
				name: 'Harmony Generator',
				description: 'Generate colour harmonies',
				icon: 'rainbow',
				href: '/tools/harmony-genny',
				carryColour: true,
				canon: true,
			},
			{
				id: 'palette-collection',
				name: 'Palette Collection',
				description: 'Browse curated colour palettes',
				icon: 'library',
				href: '/tools/palette-collection',
				canon: true,
			},
			{
				id: 'palette-extractor',
				name: 'Palette Extractor',
				description:
					'Extract colour palettes from images',
				icon: 'palette',
				href: '/tools/palette-extractor',
				accepts: ['image/*'],
				canon: true,
				expands: true,
			},
			{
				id: 'palette-genny',
				name: 'Palette Generator',
				description:
					'Generate beautiful colour palettes',
				icon: 'pen-line',
				href: '/tools/palette-genny',
				produces: ['image/png'],
				canon: true,
			},
			{
				id: 'pixel-picker',
				name: 'Pixel Picker',
				description:
					'Sample colours from any image with a zoom loupe',
				icon: 'crosshair',
				href: '/tools/pixel-picker',
				produces: [COLOUR_OUTPUT],
				accepts: ['image/*'],
				canon: true,
				expands: true,
			},
			{
				id: 'tailwind-shades',
				name: 'Tailwind Shade Generator',
				description: 'Generate Tailwind colour scales',
				icon: 'wind',
				href: '/tools/tailwind-shades',
				carryColour: true,
				canon: true,
			},
		],
	},
	{
		id: 'img-assets',
		name: 'Images & Assets',
		tools: [
			{
				id: 'image-atlas',
				name: 'Image Atlas',
				description:
					'Everything about one image, on one page',
				icon: 'image',
				href: '/tools/image-atlas',
				atlas: true,
				accepts: ['image/*'],
				beta: true,
				canon: true,
				expands: true,
			},
			{
				id: 'substrata',
				name: 'Substrata',
				description:
					'Edit, arrange and mark up images in the browser',
				icon: 'substrata',
				href: '/editor',
				route: 'editor',
				accepts: ['image/*'],
				beta: true,
				highlight: true,
			},
			{
				id: 'errata',
				name: 'Errata',
				description:
					'Edit PDFs in your browser. Yeah. For real.',
				icon: 'errata',
				href: '/errata',
				route: 'errata',
				accepts: ['application/pdf', 'image/*'],
				beta: true,
			},
			{
				id: 'artwork-enhancer',
				name: 'Artwork Enhancer',
				description:
					'Add colour noise overlay to artwork',
				icon: 'sparkles',
				href: '/tools/artwork-enhancer',
				produces: ['image/png'],
				accepts: ['image/*'],
				canon: true,
				expands: true,
			},
			{
				id: 'background-remover',
				name: 'Background Remover',
				description:
					'Remove backgrounds from images automatically',
				icon: 'eraser',
				href: '/tools/background-remover',
				produces: ['image/png'],
				accepts: ['image/*'],
				beta: true,
				canon: true,
				expands: true,
			},
			{
				id: 'favicon-genny',
				name: 'Favicon Generator',
				description: 'Generate favicons from any image',
				icon: 'image',
				href: '/tools/favicon-genny',
				canon: true,
				produces: [
					'image/png',
					'image/x-icon',
					'application/zip',
				],
				accepts: ['image/*'],
			},
			{
				id: 'image-clipper',
				name: 'Image Clipper',
				description:
					'Trim transparent edges from PNGs to the smallest dimensions',
				icon: 'crop',
				href: '/tools/image-clipper',
				produces: ['image/png'],
				accepts: ['.png'],
				canon: true,
				expands: true,
			},
			{
				id: 'image-compressor',
				name: 'Image Compressor',
				description:
					'Shrink JPEG, WebP, PNG and AVIF files',
				icon: 'shrink',
				href: '/tools/image-compressor',
				canon: true,
				produces: [
					'image/webp',
					'image/jpeg',
					'image/png',
					'image/avif',
				],
				accepts: ['image/*'],
			},
			{
				id: 'image-converter',
				name: 'Image Converter',
				description:
					'Convert between PNG, JPEG, WebP, JXL, GIF, BMP, TIFF, ICO, ICNS with resize and format options',
				icon: 'refresh-cw',
				href: '/tools/image-converter',
				canon: true,
				expands: true,
				produces: [
					'image/png',
					'image/jpeg',
					'image/webp',
					'image/gif',
					'image/tiff',
					'image/x-icon',
					'application/zip',
				],
				accepts: ['image/*', '.jxl'],
			},
			{
				id: 'image-deskewer',
				name: 'Image De-skewer',
				description:
					'Straighten an image by the corners',
				icon: 'vector-square',
				href: '/tools/image-deskewer',
				produces: ['image/png'],
				accepts: ['image/*'],
				canon: true,
				expands: true,
			},
			{
				id: 'image-ditherer',
				name: 'Image Ditherer',
				description:
					'Dither images to few colours to save space',
				icon: 'grip',
				href: '/tools/image-ditherer',
				produces: ['image/png', 'application/zip'],
				accepts: ['image/*'],
				canon: true,
				expands: true,
			},
			{
				id: 'image-masker',
				name: 'Image Masker',
				description: 'Cut images into shapes',
				icon: 'shapes',
				href: '/tools/image-masker',
				produces: ['image/png'],
				accepts: ['image/*'],
				canon: true,
				expands: true,
			},
			{
				id: 'image-splitter',
				name: 'Image Splitter',
				description: 'Split images into tiles',
				icon: 'scissors',
				href: '/tools/image-splitter',
				canon: true,
				expands: true,
				produces: ['image/png'],
				accepts: ['image/*'],
			},
			{
				id: 'image-stitcher',
				name: 'Image Stitcher',
				description: 'Combine multiple images into one',
				icon: 'combine',
				href: '/tools/image-stitcher',
				canon: true,
				expands: true,
				produces: [
					'image/png',
					'image/jpeg',
					'image/webp',
					'image/jxl',
				],
				accepts: ['image/*'],
			},
			{
				id: 'image-diff',
				name: 'Image Diff',
				description: 'Compare two images',
				icon: 'diff',
				href: '/tools/image-diff',
				canon: true,
				expands: true,
				produces: ['image/png'],
				accepts: ['image/*'],
			},
			{
				id: 'image-tracer',
				name: 'Image Tracer',
				description:
					'Trace raster images to SVG vectors',
				icon: 'scan-line',
				href: '/tools/image-tracer',
				produces: ['image/svg+xml'],
				accepts: ['image/*'],
				canon: true,
				expands: true,
			},
			{
				id: 'metadata-stripper',
				name: 'Metadata Stripper',
				description:
					'Strip EXIF and GPS metadata from images',
				icon: 'shield-check',
				href: '/tools/metadata-stripper',
				canon: true,
				produces: [
					'image/jpeg',
					'image/png',
					'image/webp',
					'image/gif',
					'application/pdf',
				],
				accepts: ['image/*', 'application/pdf'],
			},
			{
				id: 'paste-image',
				name: 'Paste Image',
				description:
					'Paste and download an image from your clipboard',
				icon: 'clipboard-paste',
				href: '/tools/paste-image',
				produces: ['image/png'],
				accepts: ['image/*'],
				canon: true,
				expands: true,
			},
			{
				id: 'placeholder-genny',
				name: 'Placeholder Generator',
				description: 'Generate placeholder images',
				icon: 'layout-grid',
				href: '/tools/placeholder-genny',
				produces: ['image/png', 'image/svg+xml'],
				canon: true,
				expands: true,
			},
			{
				id: 'svg-optimiser',
				name: 'SVG Optimiser',
				description: 'Optimise and minify SVG files',
				icon: 'file-image',
				href: '/tools/svg-optimiser',
				canon: true,
				produces: ['image/svg+xml'],
				accepts: ['.svg'],
			},
			{
				id: 'base64-image-encoder',
				name: 'Base64 Image Encoder',
				description:
					'Convert images to Base64 strings for CSS/HTML embedding',
				icon: 'file-code',
				href: '/tools/base64-image-encoder',
				accepts: ['image/*'],
				canon: true,
			},
		],
	},
	{
		id: 'audio-video',
		name: 'Audio & Video',
		tools: [
			{
				id: 'audio-atlas',
				name: 'Audio Atlas',
				description:
					'Everything about one audio file, on one page',
				icon: 'audio-lines',
				href: '/tools/audio-atlas',
				atlas: true,
				accepts: AUDIO_ACCEPT,
				canon: true,
				expands: true,
			},
			{
				id: 'video-atlas',
				name: 'Video Atlas',
				description: 'Everything about one video file',
				icon: 'clapperboard',
				href: '/tools/video-atlas',
				canon: true,
				atlas: true,
				accepts: VIDEO_ACCEPT,
			},
			{
				id: 'audio-extractor',
				name: 'Audio Extractor',
				description:
					'Extract the audio out of a video file',
				icon: 'file-audio',
				href: '/tools/audio-extractor',
				canon: true,
				produces: [
					'audio/wav',
					'audio/mp4',
					'audio/ogg',
					'audio/flac',
				],
				accepts: VIDEO_ACCEPT,
			},
			{
				id: 'audio-normaliser',
				name: 'Audio Normaliser',
				description: 'Normalise audio loudness',
				icon: 'gauge',
				href: '/tools/audio-normaliser',
				canon: true,
				produces: ['audio/wav'],
				accepts: AUDIO_ACCEPT,
			},
			{
				id: 'audio-trimmer',
				name: 'Audio Trimmer',
				description:
					'Cut and fade audio, export as WAV',
				icon: 'scissors',
				href: '/tools/audio-trimmer',
				canon: true,
				produces: ['audio/wav'],
				accepts: AUDIO_ACCEPT,
			},
			{
				id: 'auto-subtitle',
				name: 'Auto Subtitle',
				description:
					'Transcribe audio and video to subtitles',
				icon: 'captions',
				href: '/tools/auto-subtitle',
				canon: true,
				produces: ['.srt', '.vtt'],
				accepts: [...AUDIO_ACCEPT, ...VIDEO_ACCEPT],
			},
			{
				id: 'frame-extractor',
				name: 'Frame Extractor',
				description:
					'Grab stills and contact sheets from video',
				icon: 'film',
				href: '/tools/frame-extractor',
				canon: true,
				expands: true,
				produces: ['image/png', 'application/zip'],
				accepts: VIDEO_ACCEPT,
			},
			{
				id: 'screen-recorder',
				name: 'Screen Recorder',
				description:
					'Record your screen with optional tab audio (supported browsers only) and microphone audio',
				icon: 'monitor-up',
				href: '/tools/screen-recorder',
				produces: ['video/webm'],
				canon: true,
			},
			{
				id: 'subtitle-converter',
				name: 'Subtitle Converter',
				description:
					'Convert, shift and rescale SRT and VTT subtitles',
				icon: 'captions',
				href: '/tools/subtitle-converter',
				produces: ['.srt', '.vtt'],
				accepts: SUBTITLE_ACCEPT,
				canon: true,
			},
			{
				id: 'subtitle-studio',
				name: 'Subtitle Studio',
				description: 'Burn subtitles to video',
				icon: 'subtitles',
				href: '/tools/subtitle-studio',
				produces: ['video/webm'],
				accepts: [...VIDEO_ACCEPT, ...SUBTITLE_ACCEPT],
				canon: true,
			},
			{
				id: 'timecode-calc',
				name: 'Timecode Calculator',
				description:
					'Add and subtract timecodes, drop-frame aware',
				icon: 'clock',
				href: '/tools/timecode-calc',
				canon: true,
			},
			{
				id: 'video-compressor',
				name: 'Video Compressor',
				description:
					'Shrink a video to fit within a size limit',
				icon: 'shrink',
				href: '/tools/video-compressor',
				canon: true,
				produces: ['video/mp4'],
				accepts: VIDEO_ACCEPT,
			},
			{
				id: 'video-muter',
				name: 'Video Muter',
				description: 'Strip the audio from a video',
				icon: 'volume-x',
				href: '/tools/video-muter',
				canon: true,
				produces: ['video/mp4', 'video/webm'],
				accepts: VIDEO_ACCEPT,
			},
			{
				id: 'video-to-gif',
				name: 'Video to GIF',
				description:
					'Turn video clips into looping GIFs',
				icon: 'clapperboard',
				href: '/tools/video-to-gif',
				canon: true,
				produces: ['image/gif'],
				accepts: VIDEO_ACCEPT,
			},
			{
				id: 'video-trimmer',
				name: 'Video Trimmer',
				description: 'Cut a video in/out style',
				icon: 'scissors',
				href: '/tools/video-trimmer',
				canon: true,
				produces: ['video/mp4', 'video/webm'],
				accepts: VIDEO_ACCEPT,
			},
			{
				id: 'voice-recorder',
				name: 'Voice Recorder',
				description:
					'Record voice memos in the browser',
				icon: 'mic',
				href: '/tools/voice-recorder',
				produces: ['audio/webm'],
				canon: true,
			},
			{
				id: 'waveform-genny',
				name: 'Waveform Generator',
				description:
					'Render audio waveforms as PNG or SVG',
				icon: 'audio-waveform',
				href: '/tools/waveform-genny',
				canon: true,
				expands: true,
				produces: ['image/png', 'image/svg+xml'],
				accepts: AUDIO_ACCEPT,
			},
		],
	},
	{
		id: 'typo-text',
		name: 'Typography & Text',
		tools: [
			{
				id: 'doc-converter',
				name: 'Document Converter',
				description:
					'Convert documents between Markdown, HTML, Word, LaTeX, EPUB and more',
				icon: 'file-type-2',
				href: '/tools/doc-converter',
				canon: true,
				produces: [
					'.md',
					'.html',
					'.docx',
					'.epub',
					'.txt',
				],
				accepts: [
					'.md',
					'.html',
					'.docx',
					'.tex',
					'.epub',
				],
			},
			{
				id: 'text-editor',
				name: 'Text Editor',
				description: 'Distraction-free Markdown writer',
				icon: 'pen-line',
				href: '/tools/text-editor',
				canon: true,
				accepts: TEXT_ACCEPT,
			},
			{
				id: 'font-explorer',
				name: 'Font File Explorer',
				description: 'Explore font file contents',
				icon: 'file-type',
				href: '/tools/font-explorer',
				canon: true,
				expands: true,
				accepts: ['.ttf', '.otf', '.woff', '.woff2'],
			},
			{
				id: 'glyph-browser',
				name: 'Glyph Browser',
				description: 'Browse unicode glyphs',
				icon: 'type',
				href: '/tools/glyph-browser',
				canon: true,
			},
			{
				id: 'font-subsetter',
				name: 'Font Subsetter',
				description:
					'Subset fonts to only the characters you need',
				icon: 'scissors-line-dashed',
				href: '/tools/font-subsetter',
				canon: true,
				accepts: ['.ttf', '.otf', '.woff', '.woff2'],
			},
			{
				id: 'unicode-inspector',
				name: 'Unicode Inspector',
				description:
					'Reveal hidden and lookalike Unicode characters',
				icon: 'scan-text',
				href: '/tools/unicode-inspector',
				canon: true,
			},
			{
				id: 'large-type',
				name: 'Large Type',
				description: 'Text, but big',
				icon: 'case-upper',
				href: '/tools/large-type',
				canon: true,
				expands: true,
			},
			{
				id: 'line-height-calc',
				name: 'Line Height Calculator',
				description: 'Calculate optimal line heights',
				icon: 'type',
				href: '/tools/line-height-calc',
				canon: true,
			},
			{
				id: 'paper-sizes',
				name: 'Paper Sizes',
				description: 'Reference for paper dimensions',
				icon: 'file-text',
				href: '/tools/paper-sizes',
				canon: true,
				expands: true,
			},
			{
				id: 'px-to-rem',
				name: 'PX to REM',
				description: 'Convert pixels to rem units',
				icon: 'ruler',
				href: '/tools/px-to-rem',
				canon: true,
				keywords: ['rem to px'],
			},
			{
				id: 'text-diff',
				name: 'Text Diff',
				description:
					'Compare two texts and highlight differences',
				icon: 'git-compare',
				href: '/tools/text-diff',
				accepts: ['text/*', '.txt', '.md'],
				canon: true,
			},
			{
				id: 'typo-calc',
				name: 'Typography Calculator',
				description:
					'Convert between typographic units',
				icon: 'hash',
				href: '/tools/typo-calc',
				canon: true,
			},
			{
				id: 'word-counter',
				name: 'Word Counter',
				description: 'Count words, characters and more',
				icon: 'book-open',
				href: '/tools/word-counter',
				canon: true,
			},
		],
	},
	{
		id: 'pdf',
		name: 'PDF',
		tools: [
			{
				id: 'pdf-preflight',
				name: 'PDF Preflight',
				description:
					'Analyse PDFs for print-readiness issues',
				icon: 'file-search',
				href: '/tools/pdf-preflight',
				canon: true,
				accepts: ['.pdf'],
			},
			{
				id: 'pdf-organiser',
				name: 'PDF Organiser',
				description:
					'Merge, split and rearrange PDF pages',
				icon: 'file-stack',
				href: '/tools/pdf-organiser',
				canon: true,
				produces: [
					'application/pdf',
					'application/zip',
				],
				accepts: ['.pdf'],
			},
			{
				id: 'image-to-pdf',
				name: 'Images to PDF',
				description: 'Turn images into a PDF',
				icon: 'file-image',
				href: '/tools/image-to-pdf',
				canon: true,
				produces: ['application/pdf'],
				accepts: ['image/*'],
			},
			{
				id: 'pdf-to-images',
				name: 'PDF to Images',
				description: 'Turn PDF pages into images',
				icon: 'images',
				href: '/tools/pdf-to-images',
				component: 'image-to-pdf',
				canon: true,
				produces: [
					'image/png',
					'image/jpeg',
					'image/webp',
					'application/zip',
				],
				accepts: ['.pdf'],
			},
			{
				id: 'pdf-rotate-crop',
				name: 'PDF Rotate & Crop',
				description:
					'Rotate or crop pages or entire documents',
				icon: 'crop',
				href: '/tools/pdf-rotate-crop',
				canon: true,
				produces: ['application/pdf'],
				accepts: ['.pdf'],
			},
			{
				id: 'pdf-page-numberer',
				name: 'PDF Page Numbers',
				description:
					'Add page numbers or stamps to documents',
				icon: 'file-digit',
				href: '/tools/pdf-page-numberer',
				canon: true,
				produces: ['application/pdf'],
				accepts: ['.pdf'],
			},
			{
				id: 'pdf-compressor',
				name: 'PDF Compressor',
				description: 'Shrink PDF filesizes',
				icon: 'shrink',
				href: '/tools/pdf-compressor',
				canon: true,
				produces: ['application/pdf'],
				accepts: ['.pdf'],
			},
		],
	},
	{
		id: 'print-production',
		name: 'Print & Production',
		tools: [
			{
				id: 'imposer',
				name: 'Print Imposer',
				description:
					'Impose PDF pages for booklet, saddle-stitch, and N-up printing',
				icon: 'layers',
				href: '/tools/imposer',
				canon: true,
				produces: ['application/pdf'],
				accepts: ['.pdf'],
			},
			{
				id: 'zine-imposer',
				name: 'Zine Imposer',
				description:
					'Impose single-sheet zines: 8-page mini-zine and accordion folds',
				icon: 'book-open',
				href: '/tools/zine-imposer',
				produces: ['application/pdf'],
				accepts: ['.pdf', 'image/*'],
				canon: true,
			},
			{
				id: 'riso-separator',
				name: 'Riso Separator',
				description:
					'Split an image into spot colour layers for risograph printing',
				icon: 'printer',
				href: '/tools/riso-separator',
				produces: ['application/zip'],
				accepts: ['image/*'],
				canon: true,
				expands: true,
			},
		],
	},
	{
		id: 'dev-tools',
		name: 'Dev Tools',
		tools: [
			{
				id: 'cron-builder',
				name: 'Cron Builder',
				description:
					'Build a cron expression field by field or decode one',
				icon: 'calendar-clock',
				href: '/tools/cron-builder',
				canon: true,
			},
			{
				id: 'http-status',
				name: 'HTTP Status',
				description:
					'Search HTTP status codes with phrases and spec references',
				icon: 'server',
				href: '/tools/http-status',
				canon: true,
			},
			{
				id: 'json-formatter',
				name: 'JSON Formatter',
				description:
					'Format or minify JSON or look at it',
				icon: 'braces',
				href: '/tools/json-formatter',
				produces: ['application/json'],
				accepts: ['.json'],
				canon: true,
			},
			{
				id: 'jwt-decoder',
				name: 'JWT Decoder',
				description:
					"Decode a JWT's header, payload & claims",
				icon: 'key-square',
				href: '/tools/jwt-decoder',
				canon: true,
			},
			{
				id: 'cert-decoder',
				name: 'Certificate Decoder',
				description:
					'Decode X509 certs, chains and signing requests',
				icon: 'file-badge',
				href: '/tools/cert-decoder',
				canon: true,
			},
			{
				id: 'meta-tag-genny',
				name: 'Meta Tag Generator',
				description: 'Generate HTML meta tags',
				icon: 'tag',
				href: '/tools/meta-tag-genny',
				canon: true,
			},
			{
				id: 'regex-tester',
				name: 'Regex Tester',
				description: 'Test regular expressions',
				icon: 'regex',
				href: '/tools/regex-tester',
				canon: true,
			},
			{
				id: 'request-builder',
				name: 'Request Builder',
				description: 'Compose a cURL or HTTP request',
				icon: 'terminal',
				href: '/tools/request-builder',
				canon: true,
			},
			{
				id: 'tailwind-cheatsheet',
				name: 'Tailwind Cheat Sheet',
				description:
					'Quick reference for Tailwind classes',
				icon: 'book-open',
				href: '/tools/tailwind-cheatsheet',
				canon: true,
			},
			{
				id: 'uuid-genny',
				name: 'UUID Generator',
				description:
					'Generate bulk UUID v4 or v7 and Nano IDs',
				icon: 'fingerprint',
				href: '/tools/uuid-genny',
				canon: true,
			},
		],
	},
	{
		id: 'other-tools',
		name: 'Other Tools',
		tools: [
			{
				id: 'schemata',
				name: 'Schemata',
				description: 'File converter',
				icon: 'schemata',
				href: '/schemata',
				route: 'schemata',
				beta: true,
			},
			{
				id: 'code-genny',
				name: 'Barcode Generator',
				description:
					'Generate Data Matrix, Aztec, PDF417, Code 128, EAN-13, and more',
				icon: 'barcode',
				href: '/tools/code-genny',
				produces: ['image/png', 'application/zip'],
				canon: true,
				expands: true,
			},
			{
				id: 'decoder',
				name: 'Cipher Decoder',
				description:
					'Decode classical ciphers manually or auto-detect the cipher',
				icon: 'key-round',
				href: '/tools/decoder',
				canon: true,
			},
			{
				id: 'password-genny',
				name: 'Password Generator',
				description:
					'Generate strong passwords or multi-word passphrases',
				icon: 'key-square',
				href: '/tools/password-genny',
				canon: true,
			},
			{
				id: 'file-encrypter',
				name: 'File Encrypter',
				description: 'Encrypt or decrypt files',
				icon: 'file-lock',
				href: '/tools/file-encrypter',
				canon: true,
			},
			{
				id: 'qr-genny',
				name: 'QR Generator',
				description:
					'Generate styled QR codes with custom colours, shapes, and logos',
				icon: 'qr-code',
				href: '/tools/qr-genny',
				canon: true,
				expands: true,
				produces: [
					'image/png',
					'image/svg+xml',
					'application/zip',
				],
			},
			{
				id: 'markdown-writer',
				name: 'Text Scratchpad',
				description:
					'Text editor with manipulation tools',
				icon: 'pen-line',
				href: '/tools/markdown-writer',
				canon: true,
				produces: ['text/plain'],
				accepts: TEXT_ACCEPT,
			},
		],
	},
	{
		id: 'calculators',
		name: 'Calculators',
		tools: [
			{
				id: 'algebra-calc',
				name: 'Algebra Calculator',
				description:
					'Symbolic algebra: simplify, factor, solve, derivatives',
				icon: 'variable',
				href: '/tools/algebra-calc',
				canon: true,
			},
			{
				id: 'expression-builder',
				name: 'Expression Builder',
				// ∑CG: tool card description for the expression builder
				//   spec: one line, under 60 chars, says you build maths visually and copy it as LaTeX and other formats
				//   sample: "Build maths on a keypad, copy as LaTeX or MathML"
				description: '∑CG',
				icon: 'sigma',
				href: '/tools/expression-builder',
				canon: true,
			},
			{
				id: 'base-converter',
				name: 'Base Converter',
				description:
					'Convert between decimal, hex, binary, and octal',
				icon: 'binary',
				href: '/tools/base-converter',
				canon: true,
			},
			{
				id: 'encoder',
				name: 'Encoding Tools',
				description:
					'Base64, URL encoding, and hash generation',
				icon: 'file-code',
				href: '/tools/encoder',
				canon: true,
			},
			{
				id: 'graph-calc',
				name: 'Graph Calculator',
				description:
					'Plot and visualise mathematical functions',
				icon: 'line-chart',
				href: '/tools/graph-calc',
				canon: true,
				expands: true,
			},
			{
				id: 'sci-calc',
				name: 'Scientific Calculator',
				description:
					'Full-featured scientific calculator with history',
				icon: 'calculator',
				href: '/tools/sci-calc',
				canon: true,
			},
			{
				id: 'time-calc',
				name: 'Time Calculator',
				description:
					'Unix timestamps, date arithmetic, timezone conversion',
				icon: 'clock',
				href: '/tools/time-calc',
				canon: true,
			},
			{
				id: 'unit-converter',
				name: 'Unit Converter',
				description:
					'Convert between units of length, weight, data, and more',
				icon: 'scale',
				href: '/tools/unit-converter',
				canon: true,
			},
		],
	},
	{
		id: 'turbo-nerd',
		name: 'Turbo-nerd Shit',
		tools: [
			{
				id: 'shavian-transliterator',
				name: 'Shavian Transliterator',
				description:
					'Transliterate English text to the Shavian alphabet',
				icon: 'languages',
				href: '/tools/shavian-transliterator',
				produces: ['image/png'],
				canon: true,
			},
			{
				id: 'morse-code',
				name: 'Morse Code',
				description:
					'Encode, decode and play Morse code',
				icon: 'radio',
				href: '/tools/morse-code',
				produces: ['text/plain'],
				canon: true,
			},
			{
				id: 'braille-converter',
				name: 'Braille Converter',
				description: 'Turn text into Braille cells',
				icon: 'grip-vertical',
				href: '/tools/braille-converter',
				produces: ['text/plain'],
				canon: true,
			},
			{
				id: 'ipa-transcriber',
				name: 'IPA Transcription',
				description: 'Transcribe English text into IPA',
				icon: 'ear',
				href: '/tools/ipa-transcriber',
				produces: ['text/plain'],
				canon: true,
			},
			{
				id: 'nato-phonetic',
				name: 'NATO Phonetic',
				description:
					'Translate text to NATO or DIN-5009 calls',
				icon: 'radio-tower',
				href: '/tools/nato-phonetic',
				produces: ['text/plain'],
				canon: true,
			},
			{
				id: 'recipe-table',
				name: 'Recipe Table',
				description:
					'Write a recipe as a Cooking for Engineers table',
				icon: 'chef-hat',
				href: '/tools/recipe-table',
				canon: true,
				expands: true,
			},
		],
	},
	{
		id: 'elsewhere',
		name: 'Elsewhere',
		tools: [
			{
				id: 'ios-app',
				name: 'delphitools for iOS',
				description:
					'Built natively for iPhone and iPad. No accounts, no tracking, no compromises.',
				icon: 'smartphone',
				href: 'https://apps.apple.com/us/app/delphitools/id6761313703',
				external: true,
				magazine: true,
			},
			{
				id: 'cli',
				name: 'delphitools CLI',
				description:
					'The same tools, in your shell. Entirely offline.',
				icon: 'square-terminal',
				href: 'https://github.com/1612elphi/delphitools-cli',
				external: true,
				magazine: true,
			},
			{
				id: CANON_KIT_ID,
				name: "Delphi's Canon UI Kit",
				description:
					'The components that make up delphitools',
				icon: 'component',
				href: '/canon',
				route: 'canon',
				magazine: true,
			},
			{
				id: 'all-apps',
				name: 'All apps',
				description: 'Every delphitools app',
				icon: 'globe',
				href: '/elsewhere',
				route: 'elsewhere',
			},
		],
	},
	{
		id: 'experiments',
		name: "Alien Delphi's Experiments",
		tools: [
			{
				id: 'stupid-units',
				name: 'Stupid Units',
				description:
					'Convert between bananas, Waleses and Warhols',
				icon: 'banana',
				href: '/tools/stupid-units',
				canon: true,
			},
			{
				id: 'rhyme-finder',
				name: 'Rhyme Finder',
				description: 'Find English words that rhyme',
				icon: 'ear',
				href: '/tools/rhyme-finder',
				canon: true,
			},
			{
				id: 'iban-checker',
				name: 'IBAN Checker',
				description: 'Check an IBAN and/or BIC',
				icon: 'landmark',
				href: '/tools/iban-checker',
				canon: true,
			},
		],
	},
];

const EXPERIMENTS_ID = 'experiments';

export const experimentsCategory = toolCategories.find(
	(category) => category.id === EXPERIMENTS_ID,
)!;

// experiments excluded from home
export const homeCategories = toolCategories.filter(
	(category) => category !== experimentsCategory,
);

const elsewhereCategory = toolCategories.find(
	(category) => category.id === 'elsewhere',
)!;

export interface ElsewhereApp {
	tool: Tool;
	// app icon under /elsewhere/
	image?: string;
	// released version, set by hand
	version?: string;
	platforms: string;
	// button label; none means unreleased
	action?: string;
	// warns before the link opens
	beta?: boolean;
}

const elsewhereTool = (id: string) =>
	elsewhereCategory.tools.find((tool) => tool.id === id)!;

export interface ElsewhereGroup {
	name?: string;
	apps: ElsewhereApp[];
	// shared libraries, listed in the last cell
	kits?: string[];
}

export const elsewhereGroups: ElsewhereGroup[] = [
	{
		apps: [
			{
				tool: elsewhereTool('ios-app'),
				version: '2.1',
				image: 'ios',
				platforms: 'iPhone & iPad. Swift, UIKit',
				action: 'App Store',
			},
			{
				tool: {
					id: 'android-app',
					name: 'delphitools for Android',
					description:
						'Built with native technologies for Android, begrudgingly.',
					icon: 'smartphone',
					href: 'https://github.com/1612elphi/delphitools-android/releases',
					external: true,
				},
				image: 'android',
				action: 'Test build',
				beta: true,
				platforms: 'Kotlin & Jetpack. Coming this Xmas. Beta APK available',
			},
		],
	},
	{
		apps: [
			{
				tool: {
					id: 'substrata-ios',
					name: 'Substrata for iOS',
					description:
						'The delphitools image editor, for iPhone and iPad.',
					icon: 'substrata',
					href: 'https://apps.apple.com/us/app/substrata-image-editor/id6822955808',
					external: true,
				},
				image: 'substrata',
				version: '1.0',
				platforms: 'iPhone & iPad. Swift, UIKit, SubstrataKit',
				action: 'App Store',
			},
		],
	},
	{
		apps: [
			{
				tool: {
					...elsewhereTool('cli'),
					name: 'delphitools CLI 1.0',
				},
				version: '0.2.0',
				platforms: 'Rust',
				action: 'GitHub',
			},
			{
				tool: elsewhereTool(CANON_KIT_ID),
				version: '0.1.0',
				platforms: 'Ember, Vue, Svelte, React. UIKit, AppKit. Jetpack Compose',
				action: 'Docs',
			},
		],
	},
	{
		name: 'Coming soon',
		kits: [
			'DelphiCore',
			'DelphiCanon',
			'DelphiMacros',
			'SubstrataKit',
			'TaxiwayCore',
		],
		apps: [
			{
				tool: {
					id: 'mac-app',
					name: 'delphitools for Mac',
					description:
						'All the tools, as well as some Mac exclusive goodies like Text Expansion, a Spotlight Replacement and Screenshotting.',
					icon: 'panel-top',
					href: '',
				},
				image: 'mac',
				platforms: 'Macintosh. Swift, AppKit',
			},
			{
				tool: {
					id: 'cli-2',
					name: 'delphitools CLI 2.0',
					description:
						'The same tools, in the command line, with a beautiful and performant new look.',
					icon: 'square-terminal',
					href: '',
				},
				platforms: 'Go',
			},
			{
				tool: {
					id: 'errata-ios',
					name: 'Errata for iOS',
					description:
						'The delphitools document editor, for iPhone and iPad.',
					icon: 'errata',
					href: '',
				},
				platforms: 'iPhone & iPad. Swift, UIKit',
			},
		],
	},
];

export const allTools = toolCategories.flatMap((category) => category.tools);

const featuredToolIds = [
	'substrata',
	'qr-genny',
	'auto-subtitle',
	'background-remover',
];
export const featuredTools = featuredToolIds
	.map((id) => allTools.find((tool) => tool.id === id))
	.filter((tool): tool is Tool => tool !== undefined);

const workflowsEntry: Tool = {
	id: 'workflows',
	name: 'Workflows',
	description: 'Execute multi-tool procedures',
	icon: 'workflow',
	href: '/workflows',
	route: 'workflows',
	highlight: true,
};

const experimentsEntry: Tool = {
	id: 'experiments',
	name: "Alien Delphi's Experiments",
	description: 'Unfinished tool sketches',
	icon: 'flask-conical',
	href: '/experiments',
	route: 'experiments',
};

export interface Suite {
	tool: Tool;
	route: string;
	tagline: string;
	word: string;
	features: string[];
}

export const suites: Suite[] = [
	{
		id: 'substrata',
		tagline: 'the delphitools image editor',
		word: 'Edit images',
		features: ['Layers', 'Masks', 'Crop', 'Text'],
	},
	{
		id: 'errata',
		tagline: 'the delphitools document editor',
		word: 'Edit PDFs',
		features: ['Redact', 'Forms', 'Sign', 'Impose'],
	},
	{
		id: 'schemata',
		tagline: 'the delphitools file converter',
		word: 'Convert files',
		features: ['Images', 'Audio', 'Hex', 'Checksums'],
	},
].flatMap(({ id, ...rest }) => {
	const tool = allTools.find((t) => t.id === id);
	return tool?.route ? [{ tool, route: tool.route, ...rest }] : [];
});

export const homeFeatured: Tool[] = [
	...featuredTools.filter((tool) => tool.highlight),
	workflowsEntry,
	experimentsEntry,
	...featuredTools.filter((tool) => !tool.highlight),
];

export function getToolById(id: string): Tool | undefined {
	return allTools.find((tool) => tool.id === id);
}

export function getCategoryByToolId(id: string): ToolCategory | undefined {
	return toolCategories.find((category) =>
		category.tools.some((tool) => tool.id === id),
	);
}
