/** onboarding bypasses persistence opt-in */

import { getSnapshot } from './doc-store';
import { editorUi } from './editor-ui';
import { closeModal } from './modal';
import { lsGet, lsSet } from 'delphitools-v2/lib/local-storage';

const SEEN_KEY = 'substrata:onboarding-seen';

// without storage the card shows once per visit
let seenThisVisit = false;

export function isOnboardingSeen(): boolean {
	return seenThisVisit || !!lsGet(SEEN_KEY);
}

function markOnboardingSeen(): void {
	seenThisVisit = true;
	lsSet(SEEN_KEY, '1');
}

/** a blank start gets the New card */
export function finishOnboarding(): void {
	markOnboardingSeen();
	const doc = getSnapshot();
	closeModal();
	if (!doc || doc.layers.length === 0) editorUi.newOpen = true;
}
