import { brands, type BrandId } from './brands';

export interface System {
	brand: BrandId;
	code: string;
}

// one size stands for its systems: full frame bodies differ by up to 0.4 mm
export interface Sensor {
	id: string;
	name: string;
	// mm
	width: number;
	height: number;
	systems: System[];
}

const system = (brand: BrandId, code: string): System => ({ brand, code });

export const sensors: Sensor[] = [
	{
		id: 'medium',
		name: 'Medium Format',
		width: 43.8,
		height: 32.9,
		systems: [system('hasselblad', 'X'), system('fujifilm', 'GFX')],
	},
	{
		id: 'full',
		name: 'Full Frame',
		width: 36,
		height: 24,
		systems: [
			system('nikon', 'FX'),
			system('sony', 'FE'),
			system('canon', 'RF'),
			system('leica', 'M'),
			system('panasonic', 'L'),
		],
	},
	{
		id: 'aps-h',
		name: 'APS-H',
		width: 27.9,
		height: 18.6,
		systems: [system('canon', 'EF')],
	},
	{
		id: 'aps-c',
		name: 'APS-C',
		width: 23.5,
		height: 15.6,
		systems: [
			system('nikon', 'DX'),
			system('fujifilm', 'X'),
			system('sony', 'E'),
		],
	},
	{
		id: 'aps-c-canon',
		name: 'Canon-style APS-C',
		width: 22.3,
		height: 14.9,
		systems: [system('canon', 'RF-S')],
	},
	{
		id: 'mft',
		name: 'Micro Four Thirds',
		width: 17.3,
		height: 13,
		systems: [system('om', 'MFT'), system('panasonic', 'MFT')],
	},
	{
		id: 'one-inch',
		name: '1"',
		width: 13.2,
		height: 8.8,
		systems: [system('nikon', 'CX'), system('sony', 'RX')],
	},
	{
		id: 'phone',
		name: '1/1.28"',
		width: 9.8,
		height: 7.3,
		systems: [system('apple', 'Main')],
	},
];

// the finder's full field, mm
export const FIELD = { width: 44, height: 33 };

const FULL_FRAME_DIAGONAL = Math.hypot(36, 24);

export const systemName = ({ brand, code }: System) =>
	`${brands[brand].name} ${code}`;

export const cropFactor = ({ width, height }: Sensor) =>
	FULL_FRAME_DIAGONAL / Math.hypot(width, height);

export const cropText = (sensor: Sensor) => `${cropFactor(sensor).toFixed(2)}×`;

// one place under 10, two under 1
const short = (value: number) =>
	Number(value.toFixed(value >= 10 ? 0 : value >= 1 ? 1 : 2));

export function equivalents(
	sensor: Sensor,
	focal: number,
	aperture: number,
	iso: number,
) {
	// the factor as shown, so the readouts agree with it
	const crop = Number(cropFactor(sensor).toFixed(2));
	return {
		focal: Math.round(focal * crop),
		aperture: short(aperture * crop),
		iso: Math.round((iso * crop ** 2) / 10) * 10,
		// horizontal, degrees
		angle: short(
			(2 * Math.atan(sensor.width / (2 * focal)) * 180) /
				Math.PI,
		),
	};
}
