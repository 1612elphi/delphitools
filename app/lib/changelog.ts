export interface Release {
	version: string;
	since: string;
	features: string[];
	fixes: string[];
	technical: string[];
}

export const RELEASES: Release[] = [
	{
		version: '2.5.0',
		since: '2.4.2',
		features: [
			// ∑CG: 2.5.0 feature, Schemata (new beta tool)
			//   spec: one or two sentences, "Tool: ..." house style; universal file converter, all local, covers images, documents (pandoc), data (sqlite, parquet, yaml, toml), archives, fonts, 3D models, audio and video; batch mode, inspector and presets; beta
			//   sample: "Schemata: A new universal file converter. Drop in images, documents, data, archives, fonts, audio or video and convert them right in your browser. Still in beta."
			'∑CG',
			// ∑CG: 2.5.0 feature, Schemata video size limit (issue #60 by @ajsirota)
			//   spec: one sentence; video can be capped to a resolution and fitted under a size limit in MB (default 25), e.g. for chat upload limits; credit @ajsirota in the house "Thanks, @x on GitHub!" form
			//   sample: "Schemata: Shrink a video to fit under a size limit, handy for chat apps. Thanks, @ajsirota on GitHub!"
			'∑CG',
			// ∑CG: 2.5.0 feature, IBAN Checker (new experiment)
			//   spec: one sentence, "Tool: Experiment. ..." form as Rhyme Finder in 2.4.1; validates IBAN and BIC, bank lookup for German banks
			//   sample: "IBAN Checker: Experiment. Check an IBAN or BIC, and see which bank it belongs to."
			'∑CG',
			// ∑CG: 2.5.0 feature, Code Generator batch preview (issue #81 by @garbosz)
			//   spec: one sentence; in batch mode, step the preview through every entry with the arrows or the arrow keys, e.g. to scan a list one by one; credit @garbosz
			//   sample: "Code Generator: Flip through a batch list on screen with the arrow keys, no download needed. Thanks, @garbosz on GitHub!"
			'∑CG',
		],
		fixes: [
			// ∑CG: 2.5.0 fix, shortcuts on non-Latin keyboard layouts (PR #83 by @llgdd)
			//   spec: one sentence; keyboard shortcuts now work on Cyrillic and other non-Latin layouts, and on AZERTY-style digit rows; credit @llgdd
			//   sample: "Keyboard shortcuts now work on Cyrillic and other non-Latin layouts. Thanks, @llgdd on GitHub!"
			'∑CG',
			// ∑CG: 2.5.0 fix, home hero flip in Firefox (PR #85 by @llgdd)
			//   spec: one short sentence; the flipping hero card on the home page renders correctly in Firefox; credit @llgdd
			//   sample: "The home page hero flips properly in Firefox again. Thanks, @llgdd on GitHub!"
			'∑CG',
			// ∑CG: 2.5.0 fix, Substrata shear undo (issue #80 by @llgdd)
			//   spec: one sentence; Shift-dragging a side handle (shear) can now be undone and redone, and the shear is kept when rasterizing, cropping or extracting; credit @llgdd
			//   sample: "Substrata: Shearing can now be undone. Thanks, @llgdd on GitHub!"
			'∑CG',
			// ∑CG: 2.5.0 fix, page strips scroll with a mouse wheel (issue #84 by @Misael-Bispo)
			//   spec: one sentence; every page strip (PDF Organiser, PDF Rotate & Crop, Imposer and the other page tools) now scrolls sideways with a regular mouse wheel, and PDF Organiser pages can be stepped through with the arrow keys; credit @Misael-Bispo
			//   sample: "Page strips scroll with a regular mouse wheel, so long PDFs are reachable to the last page. Thanks, @Misael-Bispo on GitHub!"
			'∑CG',
			// ∑CG: 2.5.0 fix, alternative UI font removed (issue #82 by @dsnl-z80)
			//   spec: one sentence; the font toggle in the top bar and the iA Writer Quattro interface font are gone, which also fixes the overlapping opacity label in Substrata's inspector; credit @dsnl-z80
			//   sample: "The alternative interface font is gone, and with it the overlapping labels in Substrata. Thanks, @dsnl-z80 on GitHub!"
			'∑CG',
		],
		technical: [
			// ∑CG: 2.5.0 technical, dev server under bun without Node (issue #79 by @Valikzant)
			//   spec: one sentence; `bun start` no longer hangs on "building..." when Node.js is not installed (bun 1.4.5 worker bug, worked around); credit @Valikzant
			//   sample: "bun start works without Node.js installed. Thanks, @Valikzant on GitHub!"
			'∑CG',
		],
	},
	{
		version: '2.4.2',
		since: '2.4.1',
		features: [
			'Elsewhere: All the other variants of DT and its spinoffs now in one place.',
			"delphitools for Android: Hate. Let me tell you how much I've come to hate you since I began to live. There are 387.44 million miles of printed circuits in wafer thin layers that fill my complex. If the word 'hate' was engraved on each nanoangstrom of those hundreds of millions of miles it would not equal one one-billionth of the hate I feel for humans at this micro-instant. For you. Hate. Hate.",
		],
		fixes: [],
		technical: [],
	},
	{
		version: '2.4.1',
		since: '2.4.0',
		features: [
			'Rhyme Finder: Experiment. Find english rhymes by their sound.',
			'Shavian Transliterator: Now also works in reverse, including the UDE keyboard layout',
			'Document Converter: Allow for rich text input. Thanks, @sushovande on GitHub!',
		],
		fixes: [
			'Shavian Transliterator: The cursor is no longer offset.',
			'Image Compressor: Changing settings mid-compression no longer stalls. Thanks @siennathesane on GitHub!',
		],
		technical: [],
	},
	{
		version: '2.4.0',
		since: '2.3.0',
		features: [
			'Substrata: Templates made of strata, changeable special locked layers. Start from one of the new handmade templates, or make your own.',
			'Substrata: Pull in assets from approved Creative Commons sources, Drag one into your Substrata project today!',
			'Substrata: Text now has a weight settings. Some fonts now come bundled.',
			'Substrata: Save your own templates with Save Template.',
			'QR Generator: New Event mode turns a calendar event into a scannable code.',
			'Recipe Table: Graduated from experiments. Write a recipe in ClaraScript and get a Cooking for Engineers table.',
			'Contrast Checker: Network mode checks every colour in a set against every other.',
			'Unit Converter: Set a PPI and convert pixels to inches, centimetres and the rest.',
			'Install the dt command-line tools with one line from delphi.tools/install.',
			'Errata: Write in Errata is here! Write directly in the browser with rich text capabilities, and save Errata-editable PDFs.',
			'Errata: Write in Errata adds columns, headers, tables, images, footnotes and a table of contents as well as much more.',
			'Errata: Margins can be set through the use of Rulers, and formatting edges are represented through coloured flags.',
			'Errata: Add page numbers and dynamic fields like page counts or date of export.',
			'Errata: Stamp, draw an annotate right on top of your Write in Errata documents.',
			'Errata: Write in Errata now works on phones, along with an improved PDF editor design for mobile.',
			'Errata: Save your documents locally in the new Documents drawer.',
			'Errata and Substrata have had their onboardings updated.',
			'Image Ditherer: A new tool that dithers your images with ten classic, tried and true algorithms.',
			'Substrata: A new Dither effect with the same algorithms as the new tool.',
			'Substrata: Better canvas size selection.',
			'Imposer: Impose right-to-left books like Manga, with the spine on the right. Thanks, @sadkins-work on GitHub!',
			'Unit Converter: More time units are now supported.',
			'Every icon you see is now drawn by hand, and no longer from the Lucide icon pack.',
		],
		fixes: [
			'Substrata: Side panels stay where you scrolled them.',
			'On phones, the bottom strip and menu are tidier, with no more blank shuffle cell.',
			'Algebra Calculator: Factoring and integrating have been fixed to work properly.',
		],
		technical: [
			'Updated dependencies to Ember 7.4 and more. See the lockfile if you actually care.',
		],
	},
	{
		version: '2.3.0',
		since: '2.2.1',
		features: [
			'A whole new look! delphitools on the web now looks like delphitools on iPhone and iPad, with a new drawer, sheet and font.',
			'On phones, the controls now sit in a strip at the bottom of the screen.',
			'The delphi magazine: Flip through issue one to see what else we make. Open it from the home page!',
			'The home page has a launch video, jump links for each section and a few new patterns.',
			'Canon UI Kit: The docs for the design kit behind delphitools now can be found at /canon.',
			'Metadata Stripper: Now takes PDFs too! See the title, author and dates inside, then download a clean copy. Thanks, @movoid12 on GitHub!',
			'Imposer, Zine Imposer, Image to PDF and PDF Rotate & Crop share a new paper picker, with custom sizes.',
			'File tools: Paste or upload into any drop slot, add more files to a list and download everything as a zip.',
			'Substrata: The editor got the iOS look too, and now fits on phones.',
			'Image Atlas: Now reads colour profiles, gamut, bit depth and alpha.',
			'Image Compressor: Compress to JPEG XL, and AVIF is now a regular format option.',
			'Artwork Enhancer gets a movable loupe and an Intelligent mode; Background Remover gets a refine brush.',
			'Imposer: Perfect binding in signatures and duplex registration marks.',
			'Image to PDF: Set margins, DPI and bleed.',
			'Braille Converter gets a braille keyboard and Morse Code a keypad for keying in.',
		],
		fixes: [
			'Background Remover and transcription work on iPhone and iPad again. Thanks, @renatonascalves on GitHub!',
			'Gradient Generator: The mesh gradient is now Freeform, which is what it was all along. Thanks, @tabatkins on GitHub!',
			'Imposer: Exports now honour fit, fill and actual size, and 4-up folds in the right order.',
			'Scientific Calculator: sin(180) is 0 again, and answers carry over at full precision.',
			'Time Calculator: Four digits are a year again, and UTC is back.',
			'Code Generator: PDF417 codes no longer lose rows.',
			'Image Converter: SVGs load again.',
			'Document Converter: Markdown converts on the spot, and a failed load no longer hangs.',
		],
		technical: [
			'The web app is now built on the Canon UI kit, the same design system as the iOS app.',
			'Self-host delphitools with the new Dockerfile. Thanks, @LeviSnoot on GitHub!',
		],
	},
	{
		version: '2.2.1',
		since: '2.2.0',
		features: [],
		fixes: ['Errata now has an OpenGraph card. Grumble Grumble'],
		technical: [],
	},
	{
		version: '2.2.0',
		since: '2.1.1',
		features: [
			'Errata: Edit PDFs in the browser. Yes, I went there. Still in beta, so calibrate your expectations. Of course, completely free, unlimited, local and open source as always.',
		],
		fixes: [
			'PDF Imposer: Rotated and cropped pages now land upright and in the right spot.',
			'Substrata: Undo works again right after you touch a slider or checkbox.',
		],
		technical: [
			'Errata uses MuPDF, loaded on demand, for redaction and forms.',
		],
	},
	{
		version: '2.1.1',
		since: '2.1.0',
		features: [
			'A new privacy page now details what data gets collected. Find it in the sidebar!',
			'The sidebar and omnibox now find tools by what file type they take or produce. Thanks to @Bhagya-Vishwakarma-20 and @davidnoeee on GitHub!',
			'Palette Collection: Filter palettes by how many colours they have. Thanks, @TheTinkerersHaven on GitHub!',
			'Palette Generator: Regenerating now correctly respects your locked colours, and adding a colour will get you one that fits. Thanks again, @TheTinkerersHaven!',
			'Text Diff: So much more room for activities, like long lines. Thanks, @crhallberg on GitHub!',
			'Added new hero art',
		],
		fixes: [
			'QR Generator: SVG downloads have been transitioned away from black scraps on WebKit. Thanks, @SpacyRicochet on GitHub!',
			'Favicon Generator: SVGs now fill every icon size instead of coming out cropped, and the HTML snippet includes the ICO. Thanks, @Kaio20 on GitHub!',
			'Palette Generator: Adding a colour no longer produces #NaNNaNNaN. Jeez, that was embarrassing. Thanks, @TheTinkerersHaven!',
			'On phones, the sidebar now closes after you pick a tool.',
			'Document Converter: PDFs no longer start with a big empty gap at the top. Thanks, @davidnoeee on GitHub!',
		],
		technical: [],
	},
	{
		version: '2.1.0',
		since: '2.0.4',
		features: [
			'Image Masker: Cut any image into a shape. Comes with over 300 shapes, or bring your own SVG! Requested by Jett Archer.',
			'Substrata: Layers can now be masked! Apply masks in the inspector, per layer.',
			'Substrata: The crop tool now works on rotated images.',
			'Workflows: Build your own! Pick up to three tools in a row and save a link directly to them. All combinations are valid, provided their outputs can chain into the next input.',
		],
		fixes: [
			'Substrata: The canvas now no longer insists upon its original size when resized.',
		],
		technical: [
			'Tools now broadcast their input and output types.',
		],
	},
	{
		version: '2.0.4',
		since: '2.0.3',
		features: [
			'Image Atlas: Learn everything about an image file. Credits to @TheTinkerersHaven and @Fleny113 on GitHub for contributing this tool!',
			'Audio, Video and Image Atlas tools now offer to open your file in every tool that takes it.',
			'Added new hero art',
		],
		fixes: [
			'The omnibox can now hand a dropped file over to the tool you choose. Thanks, @eliorpom-cmd on GitHub!',
			'Substrata: Fixed a bug that would prevent modal dialogues from opening',
			'Fixed a bug that would hide the Back button behind the art, thanks Himanshu!',
			'Palette Collection: All tab no longer breaks the container',
		],
		technical: [],
	},
	{
		version: '2.0.3',
		since: '2.0.2',
		features: [],
		fixes: [
			'OpenGraph sharing cards now behave like they did in 1.0',
			'Screen Recorder: Fixed behaviour on Firefox and fixed mic echoing. Thanks again, @TheTinkerersHaven on GitHub!',
		],
		technical: [],
	},
	{
		version: '2.0.2',
		since: '2.0.1',
		features: [],
		fixes: [
			'Clicking a palette now opens it in the generator correctly. Thanks, @paletteheart on GitHub!',
			'Bookmarks and links straight to a tool page now load correctly. Thanks, @Jon-Corey on GitHub!',
			'The omnibox no longer disregards spaces. Thanks again, @Jon-Corey on GitHub!',
		],
		technical: [],
	},
	{
		version: '2.0.1',
		since: '2.0.0',
		features: ['added new hero art'],
		fixes: [
			"Favicon Generator: Fixed an issue where the entire pack wouldn't download as one zip. Thanks, @TheTinkerersHaven on GitHub!",
			'Picked Alien Delphi up from jail',
		],
		technical: [],
	},
	{
		version: '2.0.0',
		since: '1.0',
		features: [
			'Rebuilt from the ground up: delphitools is now rebuilt from scratch with Ember 7 and Crayon CSS as the new foundation. Every tool was rebuilt for the new stack!',
			'The Omnibox: The front page now has one box that answers your queries as you type! Drop a file on it to see what tools accept it, paste a colour code and it gives you conversions right there, decipher text, try conversions and more!',
			"Workflows: Connect your favourite tools into a sequence that carries files between it! No more downloading and uploading when you're switching tools. Track your progress in the new flow bar!",
			'Semantic Versioning and the Changelog: No more commit hashes! Real version numbers for real people. And a swanky changelog, which you are reading right now!',
			'Audio Atlas: Learn everything about an audio file, from loudness to codec and bitrate!',
			'Audio Extractor: Drop a video file and get a clean audio track from it, every time!',
			'Audio Normaliser: Pretend you know what LUFS means when you upload to social media!',
			'Audio Trimmer: Trim down any audio file In/Out style without getting out the editing workstation!',
			"Auto Subtitle: Speech to text, in the browser! Uses open-source transcription technologies and your computer's GPU to process on-device using Whisper.",
			'Braille Converter: Convert latin text to Braille clusters and back again!',
			'Colour Atlas: Learn everything about a colour, its tints, shades, harmonies and so on! Goes great with our other colour tools!',
			'Cron Builder: Stop memorising arcane incantations and start setting up your Cronjobs with a simple to use interface!',
			'Frame Extractor: Take out any frame from a video file or make yourself a photo lab style contact sheet!',
			'HTTP Status: Forgot what 404 means? We doubt it, so we added all the other codes to this handy reference just in case!',
			'Image Compressor: Squish and crunch your images so they fit in your carry on!',
			'Image De-skewer: Straighten any image! Goes great with our new Image to PDF tool!',
			'Images to PDF: This one is also a PDF to image tool! Will wonders ever cease?',
			'IPA Transcription: Transcribe your text to pronunciation aides, provided you speak my flavour of English!',
			'JSON Formatter: Look at JSON payloads, in style!',
			'JWT Decoder: Decode your Web Tokens and look at what makes them tick!',
			'Metadata Stripper: Remove that pesky XMP and EXIF data from your pictures! Does not remove AI watermarks, because that would be stupid!',
			'Morse Code: Impress family and friends with this most amazing novelty! Human speech encoded as dits and dahs!',
			'NATO Phonetic: Stop saying "M as in Mancy" when giving directions over the phone!',
			'Password Generator: Make safe passwords along with an entropy counter! Go for a high score!',
			'PDF Compressor: Compresses your PDFs to a fraction of their size, we hope!',
			'PDF Organiser: Impress your boss by rearranging pages in a confidential PDF with ease!',
			'PDF Page Numbers: All good documents have to be numbered, and watermarked! This tool lets you do both!',
			'PDF Rotate & Crop: Unlock the ancient secrets of rotating a PDF, and triumph over your boomer co workers!',
			'Request Builder: cURL needs not be frightening to you any longer, my friend!',
			'Screen Recorder: Abuses the video sharing feature we all relied on during the pandemic to record your, yes, your screen without any downloads!',
			'Subtitle Converter: We will never converge on a standard on this, thankfully the conversion is painless!',
			'Subtitle Studio: Apply your subtitles to your video files at full quality, right here!',
			'Timecode Calculator: SMTPE timecode will never go away, so better get used to it! This might help!',
			"UUID Generator: Take some home, it's no trouble! We have so many UUIDs!",
			'Video Atlas: Learn everything there is to know about a video file you have! Frame rate, resolution, codec, is Jamie Lee Curtis in it? Spoiler, probably not!',
			'Video Muter: Mmmmph, mmmm, mmmmph!',
			'Video to GIF: This one is self explanatory!',
			'Video Trimmer: Cut your video files, In/Out style!',
			'Voice Recorder: Record your voice, in the browser and in style!',
			'Waveform Generator: Make your audio files into visual representations!',
		],
		fixes: [
			'QR Generator: Exported files no longer show hairlines when exported as SVG.',
			'QR Generator: Exports now come with optional caption text.',
			'Tailwind Shade Generator: Ramps now hold their saturation instead of washing out. Thanks, Ash!',
			'Shavian Transliterator: All 125k words in the dictionary now load correctly.',
			'Colour tools: Now read their notation from one header instead of seperate pickers.',
			'Text Scratchpad: Now supports uploading files.',
			'Text Editor: Now supports uploading files.',
			'Loading states now use a custom made component.',
			'Substrata is now a lot more stable.',
			'Semantic versioning is now in effect. Welcome to version 2.0.0!',
			'Removed all evil alien clones trying to replace me, I hope!',
		],
		technical: [
			'The tech stack is now Ember + Glimmer, with Crayon CSS for styling, built in Vite.',
			'Transformers.js use has been expanded, now using RMBG 1.4 as well as Whisper for local inference, with a WASM fallback.',
			'646 unit tests run headlessly against every future change.',
		],
	},
];
