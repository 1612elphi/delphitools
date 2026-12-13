export function cssColour(value: string): string {
	return /^[a-zA-Z0-9#(),.%\s/-]*$/.test(value) &&
		!/url\s*\(/i.test(value)
		? value
		: '';
}
