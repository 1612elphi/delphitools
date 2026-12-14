import { getSetting } from 'delphitools-v2/lib/settings/store';

let holders = 0;
let lock: WakeLockSentinel | null = null;
let requesting = false;

// the browser releases the lock whenever the tab is hidden
async function acquire(): Promise<void> {
	if (!holders || lock || requesting || document.hidden) return;
	if (!getSetting('system.keepAwake') || !('wakeLock' in navigator))
		return;
	requesting = true;
	try {
		const next = await navigator.wakeLock.request('screen');
		if (!holders) {
			void next.release();
			return;
		}
		lock = next;
		next.addEventListener('release', () => {
			if (lock === next) lock = null;
		});
	} catch {
		// denied, or the page lost visibility during the request
	} finally {
		requesting = false;
	}
}

const onVisibility = () => void acquire();

/** Holds a screen wake lock while system.keepAwake is on; call the returned function when the job ends. */
export function keepAwake(): () => void {
	if (typeof document === 'undefined') return () => {};
	if (holders++ === 0)
		document.addEventListener('visibilitychange', onVisibility);
	void acquire();
	let released = false;
	return () => {
		if (released) return;
		released = true;
		if (--holders) return;
		document.removeEventListener('visibilitychange', onVisibility);
		void lock?.release();
		lock = null;
	};
}
