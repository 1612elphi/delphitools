import type { TOC } from '@ember/component/template-only';
import { SwitchRow, type SectionSignature } from '../rows';

const SUBTITLES = {
	focusRing: 'Always show a visible focus outline',
	largerTargets: 'Enlarge buttons and controls',
	underlineLinks: 'Underline every hyperlink',
	sounds: 'Play a short sound when a task or job is completed',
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
