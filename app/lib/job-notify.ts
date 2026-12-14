import { getSetting } from 'delphitools-v2/lib/settings/store';

const supported = () =>
	typeof window !== 'undefined' && 'Notification' in window;

/** Browsers ignore the prompt outside a user gesture: call from a click handler. */
export async function requestJobNotifications(): Promise<boolean> {
	if (!supported()) return false;
	if (Notification.permission === 'granted') return true;
	if (Notification.permission === 'denied') return false;
	return (await Notification.requestPermission()) === 'granted';
}

// ∑CG: notification body when a long job ends while the tab is hidden
//   spec: ≤ 60 chars; the title above it is the page title (tool name); says the job ended and the result waits in the tab; covers success and failure; no exclamation
//   sample: "Finished. Switch back to see the result."
const DONE_BODY = '∑CG';

export function notifyJobDone(title = document.title): void {
	if (!supported() || !document.hidden) return;
	if (!getSetting('system.jobNotifications')) return;
	if (Notification.permission !== 'granted') return;
	const note = new Notification(title, {
		body: DONE_BODY,
		icon: '/delphi-lowlod.png',
		tag: 'dt-job',
	});
	note.onclick = () => {
		window.focus();
		note.close();
	};
}
