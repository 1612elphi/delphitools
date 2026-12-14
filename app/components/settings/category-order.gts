import Component from '@glimmer/component';
import { fn } from '@ember/helper';
import CanonButton from 'delphicanon/components/canon-button';
import { IconSvg } from 'delphitools-v2/components/icon';
import { orderCategories } from 'delphitools-v2/lib/favourites';
import { homeCategories } from 'delphitools-v2/lib/tools';
import type { SubViewSignature } from './rows';

export default class CategoryOrder extends Component<SubViewSignature> {
	get categories() {
		const ordered = orderCategories(
			homeCategories,
			this.args.draft.get('drawer.categoryOrder'),
		);
		return ordered.map((c, index) => ({
			id: c.id,
			name: c.name,
			count:
				c.tools.length === 1
					? '1 tool'
					: `${c.tools.length} tools`,
			first: index === 0,
			last: index === ordered.length - 1,
		}));
	}

	move = (id: string, by: -1 | 1) => {
		const ids = this.categories.map((c) => c.id);
		const from = ids.indexOf(id);
		ids.splice(from, 1);
		ids.splice(from + by, 0, id);
		this.args.draft.set('drawer.categoryOrder', ids);
	};

	<template>
		<ol class="dt-set-order">
			{{#each this.categories key="id" as |category|}}
				<li class="dt-set-order-row">
					<span class="dt-set-order-name">
						<span
							class="dt-set-order-label"
						>{{category.name}}</span>
						<span
							class="dt-set-sub-count"
						>{{category.count}}</span>
					</span>
					<CanonButton
						@kind="cell"
						@icon={{component
							IconSvg
							name="arrow-up"
						}}
						@label="Move up"
						@disabled={{category.first}}
						@onClick={{fn
							this.move
							category.id
							-1
						}}
					/>
					<CanonButton
						@kind="cell"
						@icon={{component
							IconSvg
							name="arrow-down"
						}}
						@label="Move down"
						@disabled={{category.last}}
						@onClick={{fn
							this.move
							category.id
							1
						}}
					/>
				</li>
			{{/each}}
		</ol>
	</template>
}
