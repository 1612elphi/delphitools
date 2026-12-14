import type { TOC } from '@ember/component/template-only';
import { SwitchRow, type SectionSignature } from '../rows';

const SUBTITLES = {
	// ∑CG: a11y.focusRing subtitle
	//   spec: ≤ 60 chars, sentence case, no period, says the focus outline shows for mouse clicks too
	//   sample: "Shows the focus outline on every click"
	focusRing: '∑CG',
	// ∑CG: a11y.largerTargets subtitle
	//   spec: ≤ 60 chars, sentence case, no period, says buttons and controls get bigger hit areas
	//   sample: "Bigger buttons and controls"
	largerTargets: '∑CG',
	// ∑CG: a11y.underlineLinks subtitle
	//   spec: ≤ 60 chars, sentence case, no period, says links are always underlined
	//   sample: "Underlines every link"
	underlineLinks: '∑CG',
	// ∑CG: a11y.sounds subtitle
	//   spec: ≤ 60 chars, sentence case, no period, says short sounds play when jobs end and on copy
	//   sample: "Short sounds when jobs finish"
	sounds: '∑CG',
};

const A11ySection: TOC<SectionSignature> = <template>
	<SwitchRow
		@draft={{@draft}}
		@id="a11y.focusRing"
		@title="Focus ring"
		@subtitle={{SUBTITLES.focusRing}}
		@onValue="always"
		@offValue="default"
	/>
	<SwitchRow
		@draft={{@draft}}
		@id="a11y.largerTargets"
		@title="Larger targets"
		@subtitle={{SUBTITLES.largerTargets}}
	/>
	<SwitchRow
		@draft={{@draft}}
		@id="a11y.underlineLinks"
		@title="Underline links"
		@subtitle={{SUBTITLES.underlineLinks}}
	/>
	<SwitchRow
		@draft={{@draft}}
		@id="a11y.sounds"
		@title="Sounds"
		@subtitle={{SUBTITLES.sounds}}
	/>
</template>;

export default A11ySection;
