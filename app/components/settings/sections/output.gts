import { SegmentRow, SelectRow, SwitchRow } from '../rows';
import type { TOC } from '@ember/component/template-only';
import type { SectionSignature } from '../rows';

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
		@options={{FORMATS}}
	/>
	<SelectRow
		@draft={{@draft}}
		@id="output.imageQuality"
		@title="Image quality"
		@options={{QUALITY}}
	/>
	<SegmentRow
		@draft={{@draft}}
		@id="output.fileNames"
		@title="File names"
		@options={{FILE_NAMES}}
	/>
	<SegmentRow
		@draft={{@draft}}
		@id="output.saveOrShare"
		@title="Save or share"
		@options={{SAVE_OR_SHARE}}
	/>
	<SwitchRow
		@draft={{@draft}}
		@id="output.copyFeedback"
		@title="Copy feedback"
	/>
	<SwitchRow @draft={{@draft}} @id="output.autoCopy" @title="Auto-copy" />
	<SegmentRow
		@draft={{@draft}}
		@id="output.paperSize"
		@title="Paper size"
		@options={{PAPER}}
	/>
	<SelectRow
		@draft={{@draft}}
		@id="output.units"
		@title="Units"
		@options={{UNITS}}
	/>
	<SegmentRow
		@draft={{@draft}}
		@id="output.numberFormat"
		@title="Number format"
		@options={{NUMBERS}}
	/>
	<SegmentRow
		@draft={{@draft}}
		@id="output.dateFormat"
		@title="Date format"
		@options={{DATES}}
	/>
	<SegmentRow
		@draft={{@draft}}
		@id="output.clock"
		@title="Clock"
		@options={{CLOCKS}}
	/>
	<SegmentRow
		@draft={{@draft}}
		@id="output.weekStart"
		@title="Week start"
		@options={{WEEK_STARTS}}
	/>
</template>;

export default OutputSection;
