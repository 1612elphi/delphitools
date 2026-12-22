import Component from '@glimmer/component';
import { tracked } from '@glimmer/tracking';
import { registerDestructor } from '@ember/destroyable';
import type Owner from '@ember/owner';
import { htmlSafe } from '@ember/template';
import { cropText, equivalents, FIELD, sensors, type Sensor } from './optics';

interface FinderSignature {
	Args: {
		sensor: Sensor;
		focal: number;
		stop: number;
	};
}

const ISO = 400;
// the photo fills the field at this focal length
const WIDEST = 16;
// each crop is the centre 1/n of the photo, up to 2048 px wide
const CROPS = [1, 2, 4, 8];

const frameStyle = ({ width, height }: Sensor) =>
	htmlSafe(
		`width: ${(width / FIELD.width) * 100}%; height: ${(height / FIELD.height) * 100}%`,
	);

const frames = sensors.map((sensor) => ({
	id: sensor.id,
	style: frameStyle(sensor),
}));

const clock = () =>
	new Date().toLocaleTimeString('en-GB', {
		hour: '2-digit',
		minute: '2-digit',
	});

export default class Finder extends Component<FinderSignature> {
	@tracked time = clock();

	constructor(owner: Owner, args: FinderSignature['Args']) {
		super(owner, args);
		const timer = window.setInterval(
			() => (this.time = clock()),
			5000,
		);
		registerDestructor(this, () => window.clearInterval(timer));
	}

	get zoom() {
		return this.args.focal / WIDEST;
	}

	get sceneStyle() {
		return htmlSafe(`transform: scale(${this.zoom})`);
	}

	get crops() {
		return CROPS.filter((n) => n === 1 || this.zoom > n / 2).map(
			(n) => ({
				src: `/crop-factor/scene-${n}.webp`,
				style: htmlSafe(`width: ${100 / n}%`),
			}),
		);
	}

	get selectedStyle() {
		return frameStyle(this.args.sensor);
	}

	get isWide() {
		return this.args.sensor.width > 38;
	}

	get isSmall() {
		return this.args.sensor.width < 14;
	}

	get name() {
		return this.args.sensor.name;
	}

	get crop() {
		return cropText(this.args.sensor);
	}

	get equivalent() {
		const { sensor, focal, stop } = this.args;
		return equivalents(sensor, focal, stop, ISO);
	}

	<template>
		<div class="cf-finder" role="group" aria-label="Viewfinder">
			<div class="cf-scene" style={{this.sceneStyle}}>
				{{#each this.crops key="src" as |crop|}}
					<img
						src={{crop.src}}
						style={{crop.style}}
						alt=""
						decoding="async"
					/>
				{{/each}}
			</div>
			<div class="cf-field">
				{{#each frames key="id" as |frame|}}
					<div
						class="cf-frame"
						style={{frame.style}}
					></div>
				{{/each}}
				<div
					class="cf-frame is-selected
						{{if this.isWide 'is-wide'}}
						{{if this.isSmall 'is-small'}}"
					style={{this.selectedStyle}}
				>
					<div class="cf-hud cf-hud-top">
						<span
							class="cf-hud-mode"
							aria-hidden="true"
						>A</span>
						<span
							aria-hidden="true"
						>AF-C</span>
						<span
							class="cf-hud-extra"
							aria-hidden="true"
						>RAW</span>
						<span
							class="cf-hud-lit"
						>{{this.name}}
							{{this.crop}}</span>
						<span
							aria-hidden="true"
						>{{this.time}}</span>
						<svg
							aria-hidden="true"
							width="22"
							height="11"
							viewBox="0 0 22 11"
							fill="currentColor"
						><path
								d="M.5 .5h18v10H.5z"
								fill="none"
								stroke="currentColor"
							/><path
								d="M19 3h2.5v5H19zM2.5 2.5h4v6h-4zM7.5 2.5h4v6h-4zM12.5 2.5h4v6h-4z"
							/></svg>
						<span
							class="cf-hud-extra"
							aria-hidden="true"
						>[999]</span>
					</div>
					<div class="cf-hud cf-hud-below">
						<span
							class="cf-hud-lit"
							aria-hidden="true"
						>1/250</span>
						<span
							class="cf-hud-lit cf-now-focal"
						>{{@focal}}mm</span>
						<span
							class="cf-hud-lit cf-now-aperture"
						>F{{@stop}}</span>
						<span
							class="cf-hud-lit cf-now-iso"
						>ISO {{ISO}}</span>
						<span
							class="cf-hud-lit"
						>{{this.equivalent.angle}}°</span>
						<span>FF</span>
						<span
							class="cf-eq-focal"
						>{{this.equivalent.focal}}mm</span>
						<span
							class="cf-eq-aperture"
						>F{{this.equivalent.aperture}}</span>
						<span class="cf-eq-iso">ISO
							{{this.equivalent.iso}}</span>
					</div>
					<div
						class="cf-hud cf-scale"
						aria-hidden="true"
					>
						<span>+2</span>
						<i class="is-major"></i><i></i>
						<i class="is-major"></i><i></i>
						<i class="is-zero"></i><i></i>
						<i class="is-major"></i><i></i>
						<i class="is-major"></i>
						<span>−2</span>
					</div>
				</div>
				<div class="cf-focus" aria-hidden="true"></div>
			</div>
			<p class="cf-credit"><a
					href="https://commons.wikimedia.org/wiki/File:Mont_de_S%C3%ABuc_ududa_dal_Dialer.jpg"
					target="_blank"
					rel="noopener noreferrer"
				>Wolfgang Moroder</a>
				·
				<a
					href="https://creativecommons.org/licenses/by-sa/3.0/"
					target="_blank"
					rel="noopener noreferrer"
				>CC BY-SA 3.0</a></p>
		</div>
	</template>
}
