import { json } from '@sveltejs/kit';
import { getTopSets } from '#lib/server/topSets';

export async function GET() {
	try {
		const topSets = await getTopSets();
		return json(topSets, {
			headers: { 'cache-control': 'no-store' }
		});
	} catch (e) {
		console.error('Failed to load top sets:', e);
		return json([], {
			status: 500,
			headers: { 'cache-control': 'no-store' }
		});
	}
}
