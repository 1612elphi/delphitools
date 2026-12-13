import { module, test } from 'qunit';
import fc from 'fast-check';
import { holds } from '../../helpers/property';
import {
	blankPage,
	pageSize,
	type ErrataPage,
} from 'delphitools-v2/lib/errata/doc-model';
import { sourceRectToDisplayed } from 'delphitools-v2/lib/errata/fields';
import { dismissTop, pushDismiss } from 'delphitools-v2/lib/errata/ui';

type Op =
	{ kind: 'push' } | { kind: 'undo'; pick: number } | { kind: 'escape' };

const op: fc.Arbitrary<Op> = fc.oneof(
	fc.constant<Op>({ kind: 'push' }),
	fc.record({ kind: fc.constant('undo' as const), pick: fc.nat() }),
	fc.constant<Op>({ kind: 'escape' }),
);

module('Property | fix errata', function () {
	test('a779db7f escape dismisses the newest open layer only', function (assert) {
		holds(
			assert,
			fc.property(fc.array(op, { maxLength: 40 }), (ops) => {
				while (dismissTop());
				const open: number[] = [];
				const undo = new Map<number, () => void>();
				const ran: number[] = [];
				let next = 0;
				for (const step of ops) {
					if (step.kind === 'push') {
						const id = next++;
						undo.set(
							id,
							pushDismiss(() =>
								ran.push(id),
							),
						);
						open.push(id);
					} else if (step.kind === 'undo') {
						if (!undo.size) continue;
						// stale closes are no-ops
						const id = step.pick % next;
						undo.get(id)!();
						const at = open.indexOf(id);
						if (at !== -1)
							open.splice(at, 1);
					} else {
						const before = ran.length;
						const expected = open.pop();
						const handled = dismissTop();
						if (
							handled !==
							(expected !== undefined)
						)
							return false;
						const fired = ran.slice(before);
						if (
							expected === undefined
								? fired.length !==
									0
								: fired.length !==
										1 ||
									fired[0] !==
										expected
						)
							return false;
					}
				}
				while (dismissTop());
				return true;
			}),
		);
	});

	test('1146e22e a widget on a flipped page is mirrored, same size', function (assert) {
		const length = fc.integer({ min: 20, max: 2000 });
		const unit = fc.double({ min: 0, max: 1, noNaN: true });
		const close = (a: number, b: number) => Math.abs(a - b) < 1e-6;
		holds(
			assert,
			fc.property(
				fc.tuple(length, length),
				fc.constantFrom(0, 90, 180, 270),
				fc.boolean(),
				fc.boolean(),
				fc.tuple(unit, unit, unit, unit),
				(
					[width, height],
					rotation,
					flipX,
					flipY,
					[a, b, c, d],
				) => {
					const plain: ErrataPage = {
						...blankPage(width, height),
						rotation,
					};
					const rect: [
						number,
						number,
						number,
						number,
					] = [
						Math.min(a, c) * width,
						Math.min(b, d) * height,
						Math.max(a, c) * width,
						Math.max(b, d) * height,
					];
					const was = sourceRectToDisplayed(
						plain,
						rect,
					);
					const now = sourceRectToDisplayed(
						{ ...plain, flipX, flipY },
						rect,
					);
					if (!was || !now) return false;
					const size = pageSize(plain);
					const turned = rotation % 180 !== 0;
					const mirrorX = turned ? flipY : flipX;
					const mirrorY = turned ? flipX : flipY;
					return (
						close(now.width, was.width) &&
						close(now.height, was.height) &&
						close(
							now.x,
							mirrorX
								? size.width -
										was.x -
										was.width
								: was.x,
						) &&
						close(
							now.y,
							mirrorY
								? size.height -
										was.y -
										was.height
								: was.y,
						)
					);
				},
			),
		);
	});
});
