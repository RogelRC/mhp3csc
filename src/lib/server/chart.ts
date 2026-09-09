import type { DailyPoint } from './analytics';

const WIDTH = 720;
const HEIGHT = 260;
const PAD = { top: 24, right: 16, bottom: 30, left: 40 };

const COLORS = {
	visitors: '#1d4ed8',
	pageviews: '#0d9488',
	grid: '#e5e7eb',
	axis: '#9ca3af',
	label: '#374151'
};

function escapeXml(t: string): string {
	return t
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&apos;');
}

function formatDay(iso: string): string {
	const [, m, d] = iso.split('-');
	return `${d}/${m}`;
}

/**
 * Renders a two-series line chart (visitors + page views) over the given
 * daily points as a standalone SVG string.
 */
export function renderLineChart(points: DailyPoint[], title: string): string {
	const n = points.length;
	const plotW = WIDTH - PAD.left - PAD.right;
	const plotH = HEIGHT - PAD.top - PAD.bottom;

	if (n === 0) {
		return [
			`<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" role="img" aria-label="${escapeXml(title)}">`,
			`  <title>${escapeXml(title)}</title>`,
			`  <rect width="${WIDTH}" height="${HEIGHT}" fill="#ffffff"/>`,
			`  <text x="${WIDTH / 2}" y="${HEIGHT / 2}" text-anchor="middle" font-family="Verdana,sans-serif" font-size="13" fill="${COLORS.label}">No data available</text>`,
			'</svg>'
		].join('\n');
	}

	// "Nice" upper bound using a power-of-ten rounding so the axis is legible.
	const rawMax = Math.max(...points.map((p) => Math.max(p.visitors, p.pageviews)));
	const magnitude = Math.pow(10, Math.floor(Math.log10(rawMax || 1)));
	const nice = Math.ceil(rawMax / magnitude) * magnitude;
	const upper = Math.max(nice, 1);

	const xAt = (i: number): number => PAD.left + (plotW * i) / (n - 1);
	const yAt = (v: number): number => PAD.top + plotH - (plotH * v) / upper;

	const linePath = (key: 'visitors' | 'pageviews'): string =>
		points
			.map((p, i) => `${i === 0 ? 'M' : 'L'}${xAt(i).toFixed(1)},${yAt(p[key]).toFixed(1)}`)
			.join(' ');

	const areaPath = (key: 'visitors' | 'pageviews'): string => {
		const base = PAD.top + plotH;
		return `${linePath(key)} L${xAt(n - 1).toFixed(1)},${base} L${xAt(0).toFixed(1)},${base} Z`;
	};

	// Y-axis ticks (up to 5)
	const tickCount = 4;
	const ticks: number[] = [];
	for (let t = 0; t <= tickCount; t++) {
		ticks.push((upper * t) / tickCount);
	}

	// X-axis labels (first, middle, last)
	const labelIndexes = new Set([0, Math.floor((n - 1) / 2), n - 1]);

	const parts: string[] = [];
	parts.push(
		`<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" role="img" aria-label="${escapeXml(title)}">`
	);
	parts.push(`  <title>${escapeXml(title)}</title>`);
	parts.push(`  <rect width="${WIDTH}" height="${HEIGHT}" fill="#ffffff"/>`);

	// Title
	parts.push(
		`  <text x="${PAD.left}" y="16" font-family="Verdana,sans-serif" font-size="13" font-weight="bold" fill="${COLORS.label}">${escapeXml(title)}</text>`
	);

	// Y grid + labels
	for (const t of ticks) {
		const y = yAt(t).toFixed(1);
		parts.push(
			`  <line x1="${PAD.left}" y1="${y}" x2="${WIDTH - PAD.right}" y2="${y}" stroke="${COLORS.grid}" stroke-width="1"/>`
		);
		parts.push(
			`  <text x="${PAD.left - 6}" y="${(+y + 3).toFixed(1)}" text-anchor="end" font-family="Verdana,sans-serif" font-size="10" fill="${COLORS.axis}">${Math.round(t)}</text>`
		);
	}

	// X labels
	for (const i of labelIndexes) {
		parts.push(
			`  <text x="${xAt(i).toFixed(1)}" y="${HEIGHT - 10}" text-anchor="middle" font-family="Verdana,sans-serif" font-size="10" fill="${COLORS.axis}">${escapeXml(formatDay(points[i].date))}</text>`
		);
	}

	// Areas + lines
	for (const key of ['pageviews', 'visitors'] as const) {
		parts.push(`  <path d="${areaPath(key)}" fill="${COLORS[key]}" opacity="0.08"/>`);
	}
	for (const key of ['pageviews', 'visitors'] as const) {
		parts.push(
			`  <path d="${linePath(key)}" fill="none" stroke="${COLORS[key]}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`
		);
	}
	// Dots on each point
	for (let i = 0; i < n; i++) {
		for (const key of ['pageviews', 'visitors'] as const) {
			parts.push(
				`  <circle cx="${xAt(i).toFixed(1)}" cy="${yAt(points[i][key]).toFixed(1)}" r="2.2" fill="${COLORS[key]}"/>`
			);
		}
	}

	// Legend
	const legendItems: Array<[string, string]> = [
		['Page views', COLORS.pageviews],
		['Visitors', COLORS.visitors]
	];
	let lx = WIDTH - PAD.right;
	for (const [label, color] of legendItems) {
		const swatch =
			`  <rect x="${(lx - 10).toFixed(0)}" y="10" width="10" height="10" fill="${color}"/>` +
			`<text x="${(lx - 16).toFixed(0)}" y="19" text-anchor="end" font-family="Verdana,sans-serif" font-size="10" fill="${COLORS.label}">${escapeXml(label)}</text>`;
		parts.push(`  ${swatch}`);
		lx -= 16 + label.length * 6.2 + 10;
	}

	parts.push('</svg>');
	return parts.join('\n');
}
