import { getSetting } from 'delphitools-v2/lib/settings/store';

export type JobOutcome = 'done' | 'failed' | 'cancelled';

const supported = () =>
	typeof window !== 'undefined' && 'Notification' in window;

/** Browsers ignore the prompt outside a user gesture: call from a click handler. */
export async function requestJobNotifications(): Promise<boolean> {
	if (!supported()) return false;
	if (Notification.permission === 'granted') return true;
	if (Notification.permission === 'denied') return false;
	return (await Notification.requestPermission()) === 'granted';
}

// ∑CG: notification body when a long job finishes while the tab is hidden
//   spec: ≤ 60 chars; the title above it is the page title (tool name); says the job finished and the result waits in the tab; success only; no exclamation
//   sample: "Finished. Switch back to see the result."
const DONE_BODY = '∑CG';

// ∑CG: notification body when a long job fails while the tab is hidden
//   spec: ≤ 60 chars; the title above it is the page title (tool name); says the job failed and the tab has the details; calm, no blame, no exclamation
//   sample: "Something went wrong. Switch back for details."
const FAILED_BODY = '∑CG';

// ∑CG: notification body when a long job is cancelled while the tab is hidden
//   spec: ≤ 60 chars; the title above it is the page title (tool name); says the job stopped before finishing and produced no result; no exclamation
//   sample: "Cancelled before it finished."
const CANCELLED_BODY = '∑CG';

const BODIES: Record<JobOutcome, string> = {
	done: DONE_BODY,
	failed: FAILED_BODY,
	cancelled: CANCELLED_BODY,
};

export function notifyJobEnd(
	outcome: JobOutcome,
	title = document.title,
): void {
	if (!supported() || !document.hidden) return;
	if (!getSetting('system.jobNotifications')) return;
	if (Notification.permission !== 'granted') return;
	const note = new Notification(title, {
		body: BODIES[outcome],
		data: { outcome },
		icon: '/delphi-lowlod.png',
		tag: 'dt-job',
	});
	note.onclick = () => {
		window.focus();
		note.close();
	};
}
