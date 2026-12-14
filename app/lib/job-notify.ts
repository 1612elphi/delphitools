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

const DONE_BODY = 'Finished! Return at your convenience.';

const FAILED_BODY = 'Something went wrong. Please return for details.';

const CANCELLED_BODY = 'Job was cancelled.';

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
