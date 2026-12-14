import type { TOC } from '@ember/component/template-only';
import { htmlSafe } from '@ember/template';
import CanonBar from 'delphicanon/components/canon-bar';
import CanonButton from 'delphicanon/components/canon-button';
import {
	contrastFigure,
	contrastLevels,
	type Rgb,
} from 'delphicanon/lib/colour';
import { springEasing } from 'delphicanon/lib/motion';
import { IconSvg } from 'delphitools-v2/components/icon';
import {
	apcaMarks,
	apcaMax,
	apcaUses,
	lcFigure,
	meets,
	notches,
	pair,
	rules,
	share,
} from 'delphitools-v2/components/tools/contrast-checker/contrast';

const scaleStyle = htmlSafe(`--contrast-scale-spring: ${springEasing(0.85)}`);

const at = (ratio: number) =>
	htmlSafe(`inset-inline-start: ${(share(ratio) * 100).toFixed(3)}%`);

const scaleLabels = [1, ...notches, 21].map((ratio) => ({
	text: contrastFigure(ratio),
	style: ratio === 21 ? htmlSafe('inset-inline-end: 0') : at(ratio),
	edge: ratio === 1 || ratio === 21,
}));
const notchStyles = notches.map(at);

const fill = (ratio: number) =>
	ratio < contrastLevels.aaLarge
		? 'var(--canon-destructive)'
		: 'var(--canon-primary)';

const lampRows = rules.map((rule) => ({
	name: rule.name,
	lamps: [
		{ level: 'AA', threshold: rule.aa },
		{ level: 'AAA', threshold: rule.aaa },
	],
}));

const passes = (ratio: number, threshold: number) => ratio >= threshold;
const figure = (ratio: number) => `${contrastFigure(ratio)}:1`;

export const Scale: TOC<{ Args: { ratio: number } }> = <template>
	<div class="contrast-scale" style={{scaleStyle}}>
		<meter
			class="contrast-hidden"
			aria-label="Ratio"
			aria-valuetext={{figure @ratio}}
			min="1"
			max="21"
			value={{@ratio}}
		></meter>
		<div class="contrast-scale-track" aria-hidden="true">
			<CanonBar
				@share={{share @ratio}}
				@fill={{fill @ratio}}
			/>
			{{#each notchStyles as |notch|}}
				<span
					class="contrast-scale-notch"
					style={{notch}}
				></span>
			{{/each}}
			{{#each scaleLabels as |label|}}
				<span
					class="contrast-scale-label
						{{if
							label.edge
							'contrast-scale-label--edge'
						}}"
					style={{label.style}}
				>{{label.text}}</span>
			{{/each}}
		</div>
	</div>
</template>;

export const Lamps: TOC<{ Args: { ratio: number } }> = <template>
	<div class="contrast-lamps" role="table" aria-label="WCAG">
		<div class="contrast-lamps-row" role="row">
			<span
				class="contrast-lamps-head"
				role="columnheader"
			></span>
			<span
				class="contrast-lamps-head"
				role="columnheader"
			>AA</span>
			<span
				class="contrast-lamps-head"
				role="columnheader"
			>AAA</span>
		</div>
		{{#each lampRows as |row|}}
			<div class="contrast-lamps-row" role="row">
				<span
					class="contrast-lamps-name"
					role="rowheader"
				>{{row.name}}</span>
				{{#each row.lamps as |lamp|}}
					{{#if lamp.threshold}}
						<span
							class="contrast-lamp
								{{if
									(passes
										@ratio
										lamp.threshold
									)
									'contrast-lamp--lit'
								}}"
							role="cell"
						>
							<span
								class="contrast-lamp-dot"
								aria-hidden="true"
							></span>
							<span
								class="contrast-lamp-threshold"
							>{{figure
									lamp.threshold
								}}</span>
							<span
								class="contrast-hidden"
							>{{if
									(passes
										@ratio
										lamp.threshold
									)
									"Pass"
									"Fail"
								}}</span>
						</span>
					{{else}}
						<span
							class="contrast-lamp"
							role="cell"
						>
							<span
								class="contrast-lamp-threshold"
							>—</span>
						</span>
					{{/if}}
				{{/each}}
			</div>
		{{/each}}
	</div>
</template>;

const Flip = <template><IconSvg @name="arrow-left-right" /></template>;

const lcShare = (lc: number) => Math.min(Math.abs(lc) / apcaMax, 1);

const lcAt = (lc: number) =>
	htmlSafe(`inset-inline-start: ${(lcShare(lc) * 100).toFixed(3)}%`);

const apcaLabels = apcaMarks.map((lc) => ({ text: lc, style: lcAt(lc) }));

const bands = [...apcaMarks, apcaMax].map((lc, i, all) => {
	const width = lc - (all[i - 1] ?? 0);
	const mix = 8 + i * 9;
	return htmlSafe(
		`flex: ${width}; background: color-mix(in srgb, var(--canon-primary) ${mix}%, var(--canon-card))`,
	);
});

const useRows = apcaUses.map((use) => ({
	...use,
	threshold: use.below ? `Lc <${use.lc}` : `Lc ${use.lc}+`,
}));

const absolute = (lc: number) => Math.abs(lc);
const lcText = (lc: number) => `Lc ${lcFigure(lc)}`;

export const ApcaReadout: TOC<{
	Args: {
		lc: number;
		ratio: number;
		foreground: Rgb;
		background: Rgb;
		onSwap: () => void;
	};
}> = <template>
	<div class="contrast-apca">
		<div class="contrast-apca-head">
			<span
				class="contrast-apca-sample"
				style={{pair @foreground @background}}
				aria-hidden="true"
			>Aa</span>
			<div class="contrast-apca-figures">
				<span class="contrast-apca-caption">APCA</span>
				<span class="contrast-apca-lc">{{lcText
						@lc
					}}</span>
				<span class="contrast-apca-caption">WCAG 2
					{{figure @ratio}}</span>
			</div>
			<CanonButton
				class="contrast-apca-swap"
				@kind="cell"
				@icon={{Flip}}
				@label="Swap"
				@onClick={{@onSwap}}
			/>
		</div>
		<div class="contrast-apca-scale" style={{scaleStyle}}>
			<meter
				class="contrast-hidden"
				aria-label="Lc"
				aria-valuetext={{lcText @lc}}
				min="0"
				max={{apcaMax}}
				value={{absolute @lc}}
			></meter>
			<div class="contrast-apca-track" aria-hidden="true">
				<div class="contrast-apca-bands">
					{{#each bands as |band|}}
						<span style={{band}}></span>
					{{/each}}
				</div>
				<span
					class="contrast-apca-pointer"
					style={{lcAt @lc}}
				></span>
				{{#each apcaLabels as |label|}}
					<span
						class="contrast-scale-label"
						style={{label.style}}
					>{{label.text}}</span>
				{{/each}}
			</div>
		</div>
		<div class="contrast-apca-uses" role="table" aria-label="APCA">
			{{#each useRows as |use|}}
				<div
					class="contrast-apca-use
						{{if
							(meets use @lc)
							'contrast-lamp--lit'
						}}"
					role="row"
				>
					<span
						class="contrast-lamp-dot"
						aria-hidden="true"
					></span>
					<span
						class="contrast-apca-use-name"
						role="rowheader"
					>{{use.name}}</span>
					<span
						class="contrast-lamp-threshold"
						role="cell"
					>{{use.threshold}}</span>
					<span
						class="contrast-apca-verdict"
						role="cell"
					>{{#if
							(meets use @lc)
						}}pass{{else}}<span
								aria-hidden="true"
							>—</span><span
								class="contrast-hidden"
							>Fail</span>{{/if}}</span>
				</div>
			{{/each}}
		</div>
	</div>
</template>;
