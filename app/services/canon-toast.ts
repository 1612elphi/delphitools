import CanonToastService from 'delphicanon/services/canon-toast';
import { copyFeedback } from 'delphitools-v2/lib/output-prefs';

// every app caller shows this toast to confirm a copy
export default class AppToastService extends CanonToastService {
	show(detail?: string) {
		if (copyFeedback()) super.show(detail);
	}
}
