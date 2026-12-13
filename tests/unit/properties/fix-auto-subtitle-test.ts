import { module, test } from 'qunit';
import fc from 'fast-check';
import {
	progressAggregator,
	type ProgressEvent,
} from 'delphitools-v2/lib/transcribe';
import { holds } from '../../helpers/property';

module('Property | fix auto-subtitle', function () {
	test('396ffc58 interleaved file downloads report one percentage that never falls and ends at 100', function (assert) {
		holds(
			assert,
			fc.property(
				fc
					.array(
						fc.record({
							total: fc.integer({
								min: 1,
								max: 1e9,
							}),
							cuts: fc.array(
								fc.double({
									min: 0,
									max: 1,
									noNaN: true,
								}),
								{
									maxLength: 6,
								},
							),
						}),
						{ minLength: 1, maxLength: 4 },
					)
					.chain((files) =>
						fc
							.shuffledSubarray(
								files.flatMap(
									(
										{
											cuts,
										},
										f,
									) =>
										cuts.map(
											() =>
												f,
										),
								),
							)
							.map((order) => ({
								files,
								order,
							})),
					),
				({ files, order }) => {
					const seen: number[] = [];
					const report = progressAggregator((p) =>
						seen.push(p),
					);
					const event = (
						f: number,
						loaded: number,
					): ProgressEvent =>
						({
							status: 'progress',
							file: `model-${f}.onnx`,
							loaded,
							total: files[f]!.total,
							// transformers.js sends this too
							progress:
								(loaded /
									files[
										f
									]!
										.total) *
								100,
						}) as ProgressEvent;
					files.forEach((_, f) =>
						report(event(f, 0)),
					);
					const at = files.map(({ cuts }) =>
						[...cuts].sort((a, b) => a - b),
					);
					const next = files.map(() => 0);
					for (const f of order) {
						const cut = at[f]![next[f]!++]!;
						report(
							event(
								f,
								Math.floor(
									cut *
										files[
											f
										]!
											.total,
								),
							),
						);
					}
					files.forEach(({ total }, f) =>
						report(event(f, total)),
					);
					return (
						seen.every(
							(p, i) =>
								i === 0 ||
								p >=
									seen[
										i -
											1
									]!,
						) && seen.at(-1) === 100
					);
				},
			),
		);
	});
});
