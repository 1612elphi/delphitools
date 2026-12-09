import { pageTitle } from 'ember-page-title';
import { LinkTo } from '@ember/routing';

<template>
	{{pageTitle "Android privacy"}}

	<div class="dt-privacy-android">
		<h1>delphitools for Android privacy policy</h1>
		<p>
			Like its web version, delphitools for Android does not
			collect any user data in any way.
		</p>
		<LinkTo @route="index" class="dt-btn">Back</LinkTo>
	</div>
</template>
