import { pageTitle } from 'ember-page-title';
import { LinkTo } from '@ember/routing';

<template>
	{{pageTitle "Privacy"}}

	<div class="dt-privacy-page">
		<h1 class="dt-privacy-title">delphitools privacy policy</h1>
		<p class="dt-privacy-words">
			<span>NO</span>
			<span>DATA</span>
			<span>COLLECTED.</span>
		</p>
		<LinkTo @route="index" class="dt-btn">Back</LinkTo>
	</div>
</template>
