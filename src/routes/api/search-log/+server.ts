import { json } from '@sveltejs/kit';
import { checkSearchRateLimit, recordSearch, sanitizeSearchInput } from '#lib/server/topSets';

const MAX_BODY_BYTES = 16 * 1024;
const textDecoder = new TextDecoder();

type BodyResult = { ok: true; text: string } | { ok: false; status: 400 | 413; message: string };

function plain(body: string, status: number, headers?: Record<string, string>): Response {
	return new Response(body, {
		status,
		headers: {
			'content-type': 'text/plain; charset=utf-8',
			'cache-control': 'no-store',
			...(headers ?? {})
		}
	});
}

function isJsonContentType(value: string | null): boolean {
	if (!value) return false;
	return value.split(';', 1)[0].trim().toLowerCase() === 'application/json';
}

async function readBodyWithLimit(request: Request, maxBytes: number): Promise<BodyResult> {
	const contentLength = request.headers.get('content-length');
	if (contentLength !== null) {
		const length = Number(contentLength);
		if (!Number.isFinite(length) || length < 0 || length > maxBytes) {
			return { ok: false, status: 413, message: 'payload too large' };
		}
	}

	if (!request.body) return { ok: true, text: '' };

	const reader = request.body.getReader();
	const chunks: Uint8Array[] = [];
	let total = 0;

	try {
		while (true) {
			const { done, value } = await reader.read();
			if (done) break;
			if (!value) continue;
			total += value.byteLength;
			if (total > maxBytes) {
				await reader.cancel().catch(() => {});
				return { ok: false, status: 413, message: 'payload too large' };
			}
			chunks.push(value);
		}
	} catch {
		return { ok: false, status: 400, message: 'invalid body' };
	} finally {
		reader.releaseLock();
	}

	const bytes = new Uint8Array(total);
	let offset = 0;
	for (const chunk of chunks) {
		bytes.set(chunk, offset);
		offset += chunk.byteLength;
	}
	return { ok: true, text: textDecoder.decode(bytes) };
}

export async function POST({ request, getClientAddress }) {
	if (!isJsonContentType(request.headers.get('content-type'))) {
		return plain('unsupported media type', 415);
	}

	const origin = request.headers.get('origin');
	if (origin && origin !== new URL(request.url).origin) {
		return plain('forbidden', 403);
	}

	const contentLength = request.headers.get('content-length');
	if (contentLength !== null) {
		const length = Number(contentLength);
		if (!Number.isFinite(length) || length < 0 || length > MAX_BODY_BYTES) {
			return plain('payload too large', 413);
		}
	}

	let ip = 'unknown';
	try {
		ip = getClientAddress();
	} catch {
		/* client address unavailable */
	}
	if (!(await checkSearchRateLimit(ip))) {
		return plain('too many requests', 429, { 'retry-after': '60' });
	}

	const bodyResult = await readBodyWithLimit(request, MAX_BODY_BYTES);
	if (!bodyResult.ok) return plain(bodyResult.message, bodyResult.status);

	let body: unknown;
	try {
		body = JSON.parse(bodyResult.text);
	} catch {
		return plain('invalid json', 400);
	}

	const input = sanitizeSearchInput(body);
	if (!input) return plain('invalid payload', 400);

	try {
		const count = await recordSearch(input);
		return json({ count }, { headers: { 'cache-control': 'no-store' } });
	} catch (e) {
		console.error('Failed to record search:', e);
		return plain('error', 500);
	}
}
