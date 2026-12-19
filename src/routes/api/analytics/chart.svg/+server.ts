import { getAnalyticsSeries } from '#lib/server/analytics';
import { renderLineChart } from '#lib/server/chart';

export async function GET() {
	const series = await getAnalyticsSeries();
	const svg = renderLineChart(series.points, 'Visitors & page views · last 30 days');
	return new Response(svg, {
		headers: {
			'content-type': 'image/svg+xml; charset=utf-8',
			'cache-control': 'public, s-maxage=300, stale-while-revalidate=3600',
			'content-security-policy': "default-src 'none'; frame-ancestors 'none'",
			'x-content-type-options': 'nosniff'
		}
	});
}
