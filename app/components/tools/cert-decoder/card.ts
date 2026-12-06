import { validity, type Timing } from './view';
import { chainLinks, role, type Block, type Role } from './x509';

export const ACCEPT =
	'.pem,.crt,.cer,.der,.csr,application/x-x509-ca-cert,application/pkix-cert';

export const ROLE_WORDS: Record<Role, string> = {
	leaf: 'Leaf',
	intermediate: 'Intermediate',
	root: 'Root',
	request: 'Request',
};

/** One block as the tool shows it; `link` is whether its issuer names the next certificate. */
export interface Card {
	block: Block;
	name: string;
	role?: Role;
	error?: string;
	validity?: Timing;
	link?: boolean;
}

export function cards(blocks: Block[], now: Date): Card[] {
	const certificates = blocks.flatMap((b) =>
		b.cert?.kind === 'certificate' ? [b.cert] : [],
	);
	const links = chainLinks(certificates);
	let index = -1;
	return blocks.map((block) => {
		const { cert, error } = block;
		if (!cert) return { block, name: '', error };
		if (cert.kind === 'certificate') index += 1;
		return {
			block,
			name: cert.commonName ?? cert.subject,
			role: role(cert, Math.max(0, index)),
			validity: validity(cert, now),
			link:
				cert.kind === 'certificate'
					? links[index]
					: undefined,
		};
	});
}
