import type { TOC } from '@ember/component/template-only';
import { concat } from '@ember/helper';
import CanonButton from 'delphicanon/components/canon-button';
import CanonHeading from 'delphicanon/components/canon-heading';
import CanonPopover from 'delphicanon/components/canon-popover';
import CanonRows from 'delphicanon/components/canon-rows';
import { IconSvg } from 'delphitools-v2/components/icon';
import './info-button.css';

export interface InfoButtonSignature {
	Args: {
		/** What the text explains; names the button "About <title>" and heads the panel. */
		title: string;
		text: string;
	};
	Element: HTMLDivElement;
}

const InfoIcon = <template><IconSvg @name="info" /></template>;

/** An (i) cell beside a name that opens a short explanation. */
const InfoButton: TOC<InfoButtonSignature> = <template>
	<CanonPopover class="dt-info" @placement="bottom-end" ...attributes>
		<:trigger as |p|>
			<CanonButton
				class="dt-info-open"
				@kind="cell"
				@label={{concat "About " @title}}
				@icon={{InfoIcon}}
				{{p.trigger}}
			/>
		</:trigger>
		<:content>
			<CanonRows
				role="dialog"
				aria-label={{@title}}
				@framed={{true}}
			>
				<CanonHeading @text={{@title}} />
				<p class="dt-info-text">{{@text}}</p>
			</CanonRows>
		</:content>
	</CanonPopover>
</template>;

export default InfoButton;
