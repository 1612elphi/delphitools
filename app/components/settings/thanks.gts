import type { TOC } from '@ember/component/template-only';
import { DONORS } from 'delphitools-v2/components/about-delphitools';
import type { SubViewSignature } from './rows';

const Thanks: TOC<SubViewSignature> = <template>
	{{#each DONORS as |donor|}}
		<a
			class="dt-set-go"
			href={{donor.url}}
			target="_blank"
			rel="noopener noreferrer"
		>
			<span class="dt-set-go-title">{{donor.name}}</span>
			<span class="dt-set-go-detail">{{donor.org}}</span>
		</a>
	{{/each}}
</template>;

export default Thanks;
