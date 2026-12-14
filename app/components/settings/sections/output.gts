import { SegmentRow, SelectRow, SwitchRow } from '../rows';
import type { TOC } from '@ember/component/template-only';
import type { SectionSignature } from '../rows';

const SUBTITLES = {
	// ∑CG: output.imageFormat subtitle
	//   spec: ≤ 60 chars, sentence case, no period, says it is the format image tools export by default
	//   sample: "The format image tools export to"
	imageFormat: '∑CG',
	// ∑CG: output.imageQuality subtitle
	//   spec: ≤ 60 chars, sentence case, no period, says it is the compression quality for lossy exports
	//   sample: "Quality for lossy image exports"
	imageQuality: '∑CG',
	// ∑CG: output.fileNames subtitle
	//   spec: ≤ 60 chars, sentence case, no period, says exports keep the original name or add a suffix
	//   sample: "Keep the original name or add a suffix"
	fileNames: '∑CG',
	// ∑CG: output.saveOrShare subtitle
	//   spec: ≤ 60 chars, sentence case, no period, says exports download, open the share sheet, or ask
	//   sample: "Download, share, or ask each time"
	saveOrShare: '∑CG',
	// ∑CG: output.copyFeedback subtitle
	//   spec: ≤ 60 chars, sentence case, no period, says a confirmation shows after copying
	//   sample: "Confirms each copy to the clipboard"
	copyFeedback: '∑CG',
	// ∑CG: output.autoCopy subtitle
	//   spec: ≤ 60 chars, sentence case, no period, says results go to the clipboard as they are made
	//   sample: "Copies results as soon as they are made"
	autoCopy: '∑CG',
	// ∑CG: output.paperSize subtitle
	//   spec: ≤ 60 chars, sentence case, no period, says it is the paper print and PDF tools start with
	//   sample: "Paper that print and PDF tools start on"
	paperSize: '∑CG',
	// ∑CG: output.units subtitle
	//   spec: ≤ 60 chars, sentence case, no period, says it is the unit for paper and print sizes
	//   sample: "Units for paper and print sizes"
	units: '∑CG',
	// ∑CG: output.numberFormat subtitle
	//   spec: ≤ 60 chars, sentence case, no period, says which decimal separator numbers use
	//   sample: "Decimal point or comma in numbers"
	numberFormat: '∑CG',
	// ∑CG: output.dateFormat subtitle
	//   spec: ≤ 60 chars, sentence case, no period, says dates follow the system or ISO 8601
	//   sample: "System dates or ISO 8601"
	dateFormat: '∑CG',
	// ∑CG: output.clock subtitle
	//   spec: ≤ 60 chars, sentence case, no period, says times use a 12 or 24 hour clock
	//   sample: "12 or 24 hour times"
	clock: '∑CG',
	// ∑CG: output.weekStart subtitle
	//   spec: ≤ 60 chars, sentence case, no period, says which day calendars start the week on
	//   sample: "The first day of the week in calendars"
	weekStart: '∑CG',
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
