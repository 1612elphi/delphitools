import { SegmentRow, SelectRow, SwitchRow } from '../rows';
import type { TOC } from '@ember/component/template-only';
import type { SectionSignature } from '../rows';

const SUBTITLES = {
	imageFormat: 'Set default image export format',
	imageQuality: 'Set default quality for lossy image exports',
	fileNames: 'Set naming schema for exported files',
	saveOrShare: 'Choose between download or sharing any given output',
	copyFeedback: 'Show a confirmation after copying',
	autoCopy: 'Copy results to the clipboard automatically',
	paperSize: 'Set default paper size for print and PDF tools',
	units: 'Set units for paper and print sizes',
	numberFormat: 'Set decimal separator for numbers',
	dateFormat: 'Set date format to system or ISO 8601',
	clock: 'Set time format to 12 or 24 hours',
	weekStart: 'Set first day of the week in calendars',
};

const FORMATS = [
	{ value: 'auto', label: 'Auto' },
	{ value: 'png', label: 'PNG' },
	{ value: 'jpeg', label: 'JPEG' },
	{ value: 'webp', label: 'WebP' },
	{ value: 'avif', label: 'AVIF' },
	{ value: 'jxl', label: 'JPEG XL' },
];

const QUALITY = [
	{ value: 'auto', label: 'Auto' },
	...[100, 95, 90, 85, 80, 75, 70, 60, 50, 40, 30, 20, 10].map((n) => ({
		value: n,
		label: String(n),
	})),
];

const FILE_NAMES = [
	{ value: 'suffix', label: 'Suffix' },
	{ value: 'original', label: 'Original' },
];

const SAVE_OR_SHARE = [
	{ value: 'save', label: 'Save' },
	{ value: 'share', label: 'Share' },
	{ value: 'ask', label: 'Ask' },
];

const PAPER = [
	{ value: 'a4', label: 'A4' },
	{ value: 'letter', label: 'Letter' },
];

const UNITS = [
	{ value: 'mm', label: 'mm' },
	{ value: 'in', label: 'in' },
	{ value: 'eighths', label: '⅛ in' },
	{ value: 'pt', label: 'pt' },
	{ value: 'px', label: 'px' },
];

const NUMBERS = [
	{ value: 'system', label: 'System' },
	{ value: 'point', label: 'Point' },
	{ value: 'comma', label: 'Comma' },
];

const DATES = [
	{ value: 'system', label: 'System' },
	{ value: 'iso', label: 'ISO' },
];

const CLOCKS = [
	{ value: 'system', label: 'System' },
	{ value: '12', label: '12' },
	{ value: '24', label: '24' },
];

const WEEK_STARTS = [
	{ value: 'system', label: 'System' },
	{ value: 'monday', label: 'Mon' },
	{ value: 'sunday', label: 'Sun' },
	{ value: 'saturday', label: 'Sat' },
];

const OutputSection: TOC<SectionSignature> = <template>
	<SelectRow
		@draft={{@draft}}
		@id="output.imageFormat"
		@title="Image format"
		@subtitle={{SUBTITLES.imageFormat}}
		@options={{FORMATS}}
	/>
	<SelectRow
		@draft={{@draft}}
		@id="output.imageQuality"
		@title="Image quality"
		@subtitle={{SUBTITLES.imageQuality}}
		@options={{QUALITY}}
	/>
	<SegmentRow
		@draft={{@draft}}
		@id="output.fileNames"
		@title="File names"
		@subtitle={{SUBTITLES.fileNames}}
		@options={{FILE_NAMES}}
	/>
	<SegmentRow
		@draft={{@draft}}
		@id="output.saveOrShare"
		@title="Save or share"
		@subtitle={{SUBTITLES.saveOrShare}}
		@options={{SAVE_OR_SHARE}}
	/>
	<SwitchRow
		@draft={{@draft}}
		@id="output.copyFeedback"
		@title="Copy feedback"
		@subtitle={{SUBTITLES.copyFeedback}}
	/>
	<SwitchRow
		@draft={{@draft}}
		@id="output.autoCopy"
		@title="Auto-copy"
		@subtitle={{SUBTITLES.autoCopy}}
	/>
	<SegmentRow
		@draft={{@draft}}
		@id="output.paperSize"
		@title="Paper size"
		@subtitle={{SUBTITLES.paperSize}}
		@options={{PAPER}}
	/>
	<SelectRow
		@draft={{@draft}}
		@id="output.units"
		@title="Units"
		@subtitle={{SUBTITLES.units}}
		@options={{UNITS}}
	/>
	<SegmentRow
		@draft={{@draft}}
		@id="output.numberFormat"
		@title="Number format"
		@subtitle={{SUBTITLES.numberFormat}}
		@options={{NUMBERS}}
	/>
	<SegmentRow
		@draft={{@draft}}
		@id="output.dateFormat"
		@title="Date format"
		@subtitle={{SUBTITLES.dateFormat}}
		@options={{DATES}}
	/>
	<SegmentRow
		@draft={{@draft}}
		@id="output.clock"
		@title="Clock"
		@subtitle={{SUBTITLES.clock}}
		@options={{CLOCKS}}
	/>
	<SegmentRow
		@draft={{@draft}}
		@id="output.weekStart"
		@title="Week start"
		@subtitle={{SUBTITLES.weekStart}}
		@options={{WEEK_STARTS}}
	/>
</template>;

export default OutputSection;
