import type { TOC } from '@ember/component/template-only';
import { SwitchRow, type SectionSignature } from '../rows';

const A11ySection: TOC<SectionSignature> = <template>
	<SwitchRow
		@draft={{@draft}}
		@id="a11y.focusRing"
		@title="Focus ring"
		@onValue="always"
		@offValue="default"
	/>
	<SwitchRow
		@draft={{@draft}}
		@id="a11y.largerTargets"
		@title="Larger targets"
	/>
	<SwitchRow
		@draft={{@draft}}
		@id="a11y.underlineLinks"
		@title="Underline links"
	/>
	<SwitchRow @draft={{@draft}} @id="a11y.sounds" @title="Sounds" />
</template>;

export default A11ySection;
