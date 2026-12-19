import { Redis } from '@upstash/redis';
import {
	KV_REST_API_URL,
	KV_REST_API_TOKEN,
	VERCEL_TOKEN,
	VERCEL_PROJECT_ID,
	VERCEL_TEAM_ID
} from '$app/env/private';

export interface AnalyticsResult {
	visitors: number | null;
	pageviews: number | null;
	fetchedAt: string | null;
	configured: boolean;
	error?: string;
}

export interface DailyPoint {
	/** ISO date (yyyy-mm-dd) */
	date: string;
	visitors: number;
	pageviews: number;
}

export interface AnalyticsSeries {
	/** Points oldest → newest */
	points: DailyPoint[];
	configured: boolean;
	error?: string;
}

const CACHE_KEY = 'mhp3csc:analytics';
const SERIES_CACHE_KEY = 'mhp3csc:analytics:series';
const CACHE_TTL = 300; // seconds
const UPSTREAM_TIMEOUT_MS = 8000;
const MAX_SERIES_POINTS = 31;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Hobby plans only expose the latest 31 days of analytics data. */
const WINDOW_DAYS = 31;

let kv: Redis | null | undefined;
function getKv(): Redis | null {
	if (kv !== undefined) return kv;
	const url = KV_REST_API_URL;
	const token = KV_REST_API_TOKEN;
	if (!url || !token) {
		kv = null;
		return kv;
	}
	try {
		kv = new Redis({ url, token });
	} catch {
		kv = null;
	}
	return kv;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseMaybeJson(value: unknown): unknown {
	if (typeof value !== 'string') return value;
	try {
		return JSON.parse(value);
	} catch {
		return value;
	}
}

function countOrNull(value: unknown): number | null {
	const n =
		typeof value === 'number'
			? value
			: typeof value === 'string' && value.trim() !== ''
				? Number(value)
				: Number.NaN;
	if (!Number.isFinite(n) || n < 0) return null;
	return Math.floor(n);
}

function sanitizePoints(raw: unknown): DailyPoint[] {
	if (!Array.isArray(raw)) return [];
	const points: DailyPoint[] = [];
	for (const row of raw) {
		if (!isRecord(row)) continue;
		const source =
			typeof row.date === 'string'
				? row.date
				: typeof row.timestamp === 'string'
					? row.timestamp
					: '';
		const date = source.slice(0, 10);
		if (!DATE_RE.test(date)) continue;
		points.push({
			date,
			visitors: countOrNull(row.visitors) ?? 0,
			pageviews: countOrNull(row.pageviews) ?? 0
		});
	}
	points.sort((a, b) => a.date.localeCompare(b.date));
	return points.slice(-MAX_SERIES_POINTS);
}

/**
 * Fetches visitors and page views from the Vercel Web Analytics API over the
 * last 31 days (the maximum window available on the hobby plan).
 * Results are cached in Upstash Redis to stay within API rate limits.
 */
export async function getAnalytics(): Promise<AnalyticsResult> {
	const client = getKv();

	if (client) {
		try {
			const cached = parseMaybeJson(await client.hgetall<Record<string, unknown>>(CACHE_KEY));
			if (isRecord(cached)) {
				const visitors = countOrNull(cached.visitors);
				const pageviews = countOrNull(cached.pageviews);
				if (visitors !== null && pageviews !== null) {
					return {
						visitors,
						pageviews,
						fetchedAt: typeof cached.fetchedAt === 'string' ? cached.fetchedAt : null,
						configured: true
					};
				}
			}
		} catch (e) {
			console.error('Failed to read analytics cache:', e);
		}
	}

	const token = VERCEL_TOKEN;
	const projectId = VERCEL_PROJECT_ID;
	if (!token || !projectId) {
		return {
			visitors: null,
			pageviews: null,
			fetchedAt: null,
			configured: false,
			error: 'Analytics unavailable'
		};
	}

	const teamId = VERCEL_TEAM_ID;
	const since = new Date(Date.now() - WINDOW_DAYS * 86_400_000).toISOString();
	const until = new Date().toISOString();
	const params = new URLSearchParams({ projectId, since, until });
	if (teamId) params.set('teamId', teamId);

	try {
		const res = await fetch(
			`https://api.vercel.com/v1/query/web-analytics/visits/count?${params}`,
			{
				headers: { Authorization: `Bearer ${token}` },
				signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS)
			}
		);
		if (!res.ok) {
			const body = await res.text().catch(() => '');
			console.error(`Vercel analytics API responded with ${res.status}: ${body.slice(0, 200)}`);
			return {
				visitors: null,
				pageviews: null,
				fetchedAt: null,
				configured: true,
				error: 'Analytics unavailable'
			};
		}
		const json = parseMaybeJson(await res.json());
		const data = isRecord(json) && isRecord(json.data) ? json.data : {};
		const visitors = countOrNull(data.visitors);
		const pageviews = countOrNull(data.pageviews);
		const fetchedAt = new Date().toISOString();

		if (client && visitors !== null && pageviews !== null) {
			try {
				await client.hset(CACHE_KEY, {
					visitors: String(visitors),
					pageviews: String(pageviews),
					fetchedAt
				});
				await client.expire(CACHE_KEY, CACHE_TTL);
			} catch (e) {
				console.error('Failed to cache analytics:', e);
			}
		}

		return { visitors, pageviews, fetchedAt, configured: true };
	} catch (e) {
		console.error('Vercel analytics request failed:', e);
		return {
			visitors: null,
			pageviews: null,
			fetchedAt: null,
			configured: true,
			error: 'Analytics unavailable'
		};
	}
}

/**
 * Fetches the daily visitors/page views series from the Vercel Web Analytics
 * API over the last 30 days (oldest → newest). The result is cached in Redis so
 * cache-busting query strings can't hammer the upstream Vercel API.
 */
export async function getAnalyticsSeries(): Promise<AnalyticsSeries> {
	const client = getKv();

	if (client) {
		try {
			const cached = parseMaybeJson(await client.get<unknown>(SERIES_CACHE_KEY));
			if (isRecord(cached) && Array.isArray(cached.points)) {
				return { points: sanitizePoints(cached.points), configured: true };
			}
		} catch (e) {
			console.error('Failed to read analytics series cache:', e);
		}
	}

	const token = VERCEL_TOKEN;
	const projectId = VERCEL_PROJECT_ID;
	if (!token || !projectId) {
		return {
			points: [],
			configured: false,
			error: 'Analytics unavailable'
		};
	}

	const days = 30;
	const teamId = VERCEL_TEAM_ID;
	const since = new Date(Date.now() - days * 86_400_000).toISOString();
	const until = new Date().toISOString();
	const params = new URLSearchParams({ projectId, since, until, by: 'day' });
	if (teamId) params.set('teamId', teamId);

	try {
		const res = await fetch(
			`https://api.vercel.com/v1/query/web-analytics/visits/aggregate?${params}`,
			{
				headers: { Authorization: `Bearer ${token}` },
				signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS)
			}
		);
		if (!res.ok) {
			const body = await res.text().catch(() => '');
			console.error(`Vercel analytics API responded with ${res.status}: ${body.slice(0, 200)}`);
			return {
				points: [],
				configured: true,
				error: 'Analytics unavailable'
			};
		}
		const json = parseMaybeJson(await res.json());
		const points = sanitizePoints(isRecord(json) ? json.data : undefined);

		if (client && points.length > 0) {
			try {
				await client.set(SERIES_CACHE_KEY, { points });
				await client.expire(SERIES_CACHE_KEY, CACHE_TTL);
			} catch (e) {
				console.error('Failed to cache analytics series:', e);
			}
		}

		return { points, configured: true };
	} catch (e) {
		console.error('Vercel analytics series request failed:', e);
		return {
			points: [],
			configured: true,
			error: 'Analytics unavailable'
		};
	}
}

/** Formats a number with thousands separators (en-US style). */
export function formatCount(value: number | null): string {
	if (value === null || !Number.isFinite(value)) return '—';
	return value.toLocaleString('en-US');
}
