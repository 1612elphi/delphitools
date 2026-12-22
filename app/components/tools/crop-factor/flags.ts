import {
	lenses,
	STOPS,
	TELECONVERTERS,
	ZOOM_MAX,
	ZOOM_MIN,
} from './lens-geometry';
import { sensors, type Sensor } from './optics';

export interface LaunchState {
	sensor: Sensor;
	lens: string;
	focal: number;
	stop: number;
	tc: number;
}

/** ?cfSensor=aps-c&cfLens=zoom&cfFocal=200&cfStop=4&cfTc=1.4 */
export function launchState(search: string): LaunchState {
	const query = new URLSearchParams(search);
	const listed = (key: string, values: number[]) =>
		values.find((value) => value === Number(query.get(key)));
	const focal = Math.round(Number(query.get('cfFocal')));
	return {
		sensor:
			sensors.find(
				({ id }) => id === query.get('cfSensor'),
			) ?? sensors.find(({ id }) => id === 'mft')!,
		lens:
			lenses.find(({ id }) => id === query.get('cfLens'))
				?.id ?? 'gon',
		focal: focal >= ZOOM_MIN && focal <= ZOOM_MAX ? focal : 35,
		stop: listed('cfStop', STOPS) ?? 2.8,
		tc: listed('cfTc', TELECONVERTERS) ?? 1,
	};
}
