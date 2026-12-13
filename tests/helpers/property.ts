import fc from 'fast-check';

// fixed seed: reproducible
const SEED = 0x64656c70;

export function holds<Ts>(
	assert: Assert,
	property: fc.IProperty<Ts>,
	numRuns = 300,
): void {
	fc.assert(property, { seed: SEED, numRuns });
	assert.ok(true);
}

export async function holdsAsync<Ts>(
	assert: Assert,
	property: fc.IAsyncProperty<Ts>,
	numRuns = 100,
): Promise<void> {
	await fc.assert(property, { seed: SEED, numRuns });
	assert.ok(true);
}
