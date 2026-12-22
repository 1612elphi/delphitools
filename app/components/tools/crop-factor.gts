import Component from '@glimmer/component';
import { tracked } from '@glimmer/tracking';
import { fn } from '@ember/helper';
import { on } from '@ember/modifier';
import CanonCanvas from 'delphicanon/components/canon-canvas';
import CanonHeading from 'delphicanon/components/canon-heading';
import CanonNumberField from 'delphicanon/components/canon-number-field';
import CanonRow from 'delphicanon/components/canon-row';
import CanonRows from 'delphicanon/components/canon-rows';
import CanonSegmented from 'delphicanon/components/canon-segmented';
import CanonSlider from 'delphicanon/components/canon-slider';
import CanonSplit from 'delphicanon/components/canon-split';
import { brands, type Brand } from './crop-factor/brands';
import Finder from './crop-factor/finder';
import { launchState } from './crop-factor/flags';
import Lens from './crop-factor/lens';
import {
	lenses,
	TELECONVERTERS,
	ZOOM_ID,
	ZOOM_MAX,
	ZOOM_MIN,
	zoomFocal,
	zoomPosition,
} from './crop-factor/lens-geometry';
import {
	cropText,
	sensors,
	systemName,
	type Sensor,
} from './crop-factor/optics';
import './crop-factor/crop-factor.css';

const lensTitles = lenses.map(({ title }) => title);
const tcTitles = TELECONVERTERS.map((value) => `${value.toFixed(1)}×`);
interface SensorRow {
	sensor: Sensor;
	systems: { brand: Brand; code: string }[];
	label: string;
	crop: string;
}

const sensorRows = sensors.map((sensor): SensorRow => ({
	sensor,
	systems: sensor.systems.map(({ brand, code }) => ({
		brand: brands[brand],
		code,
	})),
	label: `${cropText(sensor)} ${sensor.name}: ${sensor.systems.map(systemName).join(', ')}`,
	crop: cropText(sensor),
}));

const focalReadout = (position: number) => `${zoomFocal(position)} mm`;
const eq = (a: unknown, b: unknown) => a === b;

export default class CropFactor extends Component {
	#start = launchState(window.location.search);

	@tracked sensor = this.#start.sensor;
	@tracked lens = this.#start.lens;
	@tracked zoomedTo = this.#start.focal;
	@tracked stop = this.#start.stop;
	@tracked tc = this.#start.tc;

	get isZoom() {
		return this.lens === ZOOM_ID;
	}

	get lensIndex() {
		return lenses.findIndex(({ id }) => id === this.lens);
	}

	get lensFocal() {
		return lenses[this.lensIndex]?.focal ?? this.zoomedTo;
	}

	get lensTc() {
		return this.isZoom ? this.tc : 1;
	}

	get focal() {
		return Math.round(this.lensFocal * this.lensTc);
	}

	get position() {
		return zoomPosition(this.zoomedTo);
	}

	get tcIndex() {
		return TELECONVERTERS.indexOf(this.tc);
	}

	pickLens = (index: number) => (this.lens = lenses[index]!.id);
	pickStop = (stop: number) => (this.stop = stop);
	pickFocal = (focal: number) => (this.zoomedTo = focal);
	pickPosition = (position: number) =>
		(this.zoomedTo = zoomFocal(position));
	pickTc = (tc: number) => (this.tc = tc);
	pickTcIndex = (index: number) => (this.tc = TELECONVERTERS[index]!);
	pickSensor = (sensor: Sensor) => (this.sensor = sensor);

	<template>
		<CanonSplit
			class="crop-factor"
			@halves={{true}}
			@collapsesTo={{260}}
		>
			<:sidebar>
				<CanonCanvas @aspect={{1}}>
					<Finder
						@sensor={{this.sensor}}
						@focal={{this.focal}}
						@stop={{this.stop}}
					/>
				</CanonCanvas>
			</:sidebar>
			<:main>
				<CanonRows @framed={{true}}>
					<CanonHeading @text="Lens" />
					<CanonSegmented
						class="cf-lenses"
						aria-label="Lens"
						@items={{lensTitles}}
						@selected={{this.lensIndex}}
						@onChange={{this.pickLens}}
					/>
					<Lens
						@lens={{this.lens}}
						@focal={{this.lensFocal}}
						@stop={{this.stop}}
						@tc={{this.lensTc}}
						@onStop={{this.pickStop}}
						@onFocal={{this.pickFocal}}
						@onTc={{this.pickTc}}
					/>
					{{#if this.isZoom}}
						<CanonRow
							@title="Focal length"
							@form="flush"
							as |titleId|
						>
							<CanonNumberField
								class="cf-focal"
								@value={{this.zoomedTo}}
								@min={{ZOOM_MIN}}
								@max={{ZOOM_MAX}}
								@unit="mm"
								@labelledBy={{titleId}}
								@onChange={{this.pickFocal}}
							/>
						</CanonRow>
						<CanonSlider
							class="cf-zoom"
							@value={{this.position}}
							@readout={{focalReadout}}
							@label="Zoom"
							@onChange={{this.pickPosition}}
						/>
						<CanonRow
							@title="Teleconverter"
							@form="flush"
							as |titleId|
						>
							<CanonSegmented
								class="cf-tc"
								aria-labelledby={{titleId}}
								@items={{tcTitles}}
								@selected={{this.tcIndex}}
								@onChange={{this.pickTcIndex}}
							/>
						</CanonRow>
					{{/if}}
				</CanonRows>
				<CanonRows @framed={{true}}>
					<CanonHeading @text="Sensor" />
					<div class="cf-sensors">
						{{#each sensorRows as |row|}}
							<button
								type="button"
								class="cf-sensor
									{{if
										(eq
											row.sensor
											this.sensor
										)
										'is-selected'
									}}"
								aria-label={{row.label}}
								aria-pressed={{if
									(eq
										row.sensor
										this.sensor
									)
									"true"
									"false"
								}}
								{{on
									"click"
									(fn
										this.pickSensor
										row.sensor
									)
								}}
							>
								<span
									class="cf-format"
								>
									<span
										class="cf-crop"
									>{{row.crop}}</span>
									{{row.sensor.name}}
								</span>
								<span
									class="cf-systems"
								>
									{{#each
										row.systems
										as |system|
									}}
										<span
											class="cf-system"
										>
											<svg
												aria-hidden="true"
												viewBox={{system.brand.logo.viewBox}}
												width={{system.brand.logo.width}}
												height={{system.brand.logo.height}}
											><path
													d={{system.brand.logo.path}}
													fill="currentColor"
												/></svg>
											{{system.code}}
										</span>
									{{/each}}
								</span>
							</button>
						{{/each}}
					</div>
				</CanonRows>
			</:main>
		</CanonSplit>
	</template>
}
