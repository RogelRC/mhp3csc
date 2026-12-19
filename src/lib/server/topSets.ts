import { Redis } from '@upstash/redis';
import { KV_REST_API_URL, KV_REST_API_TOKEN } from '$app/env/private';
import { createHash } from 'node:crypto';
import skillTreesJson from '../../mhp3_json/skill_trees.json';
import type { SearchSettings } from '../types';

export interface StoredTopSetTarget {
	name: string;
	tree: string;
	points: number;
}

export type StoredSettings = Omit<SearchSettings, 'gender'>;

export interface StoredTopSet {
	key: string;
	label: string;
	count: number;
	targets: StoredTopSetTarget[];
	includeNoCharm: boolean;
	possibleMode: string;
	settings: StoredSettings;
	showCharms: boolean;
}

export interface RecordSearchInput {
	targets: StoredTopSetTarget[];
	includeNoCharm: boolean;
	possibleMode: string;
	settings: StoredSettings;
	showCharms: boolean;
}

const RANK_KEY = 'mhp3csc:topsets:rank';
const SET_PREFIX = 'mhp3csc:set:';
const RATE_PREFIX = 'mhp3csc:rl:search-log:';
const MAX_TOP = 10;
const MAX_TARGETS = 8;
const POSSIBLE_MODES = new Set(['', 'oneSkill', 'twoSkills', 'slotted']);
const SEARCH_RATE_LIMIT = 30; // requests per minute per IP
const RATE_WINDOW_SECONDS = 60;

// Only allow targets that map to real skills in the game data. This prevents
// arbitrary strings from being written to Redis and keeps leaderboard keys
// bounded to genuine searches.
const VALID_TARGETS = new Set<string>();
for (const tree of skillTreesJson as Array<{
	name: string;
	skills: Array<{ name: string; points: number }>;
}>) {
	for (const skill of tree.skills) {
		if (Number.isFinite(skill.points)) {
			VALID_TARGETS.add(`${tree.name}\u0000${skill.name}\u0000${skill.points}`);
		}
	}
}

let kv: Redis | null | undefined;
function getKv(): Redis | null {
	if (kv !== undefined) return kv;
	// $app/env/private reads from .env in dev (via Vite) and process.env in prod.
	const url = KV_REST_API_URL;
	const token = KV_REST_API_TOKEN;
	if (!url || !token) {
		console.error('Upstash Redis not configured: missing KV_REST_API_URL/KV_REST_API_TOKEN');
		kv = null;
		return kv;
	}
	try {
		kv = new Redis({ url, token });
	} catch (e) {
		console.error('Upstash Redis not configured:', e);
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

function sanitizeTarget(value: unknown): StoredTopSetTarget | null {
	if (!isRecord(value)) return null;
	const { name, tree, points } = value;
	if (typeof name !== 'string' || typeof tree !== 'string' || typeof points !== 'number') {
		return null;
	}
	if (!Number.isFinite(points) || !Number.isInteger(points)) return null;
	if (!VALID_TARGETS.has(`${tree}\u0000${name}\u0000${points}`)) return null;
	return { name, tree, points };
}

function sanitizeTargets(value: unknown): StoredTopSetTarget[] | null {
	const parsed = parseMaybeJson(value);
	if (!Array.isArray(parsed) || parsed.length === 0 || parsed.length > MAX_TARGETS) return null;

	const targets: StoredTopSetTarget[] = [];
	const seenTrees = new Set<string>();
	for (const item of parsed) {
		const target = sanitizeTarget(item);
		if (!target || seenTrees.has(target.tree)) return null;
		seenTrees.add(target.tree);
		targets.push(target);
	}
	return targets;
}

function parseStoredTargets(value: unknown): StoredTopSetTarget[] {
	const parsed = parseMaybeJson(value);
	if (!Array.isArray(parsed)) return [];

	const targets: StoredTopSetTarget[] = [];
	const seenTrees = new Set<string>();
	for (const item of parsed) {
		if (targets.length >= MAX_TARGETS) break;
		const target = sanitizeTarget(item);
		if (!target || seenTrees.has(target.tree)) continue;
		seenTrees.add(target.tree);
		targets.push(target);
	}
	return targets;
}

function optionalIntInRange(value: unknown, min: number, max: number): number | null | undefined {
	if (value === null || value === undefined) return null;
	if (typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max) {
		return value;
	}
	return undefined;
}

function sanitizeSettings(value: unknown): StoredSettings | null {
	if (!isRecord(value)) return null;

	const { weaponSlots, hunterType, maxRarity, maxHr, maxVillageStars, allowPiercings } = value;
	if (
		typeof weaponSlots !== 'number' ||
		!Number.isInteger(weaponSlots) ||
		weaponSlots < 0 ||
		weaponSlots > 3
	) {
		return null;
	}
	if (hunterType !== 'Blademaster' && hunterType !== 'Gunner') return null;

	const rarity = optionalIntInRange(maxRarity, 1, 7);
	const hr = optionalIntInRange(maxHr, 1, 6);
	const stars = optionalIntInRange(maxVillageStars, 1, 6);
	if (rarity === undefined || hr === undefined || stars === undefined) return null;
	if (typeof allowPiercings !== 'boolean') return null;

	return {
		weaponSlots,
		hunterType,
		maxRarity: rarity,
		maxHr: hr,
		maxVillageStars: stars,
		allowPiercings
	};
}

/**
 * Tolerant variant used when reading old leaderboard entries. Unknown or
 * malformed fields are dropped and replaced with safe defaults.
 */
function parseStoredSettings(value: unknown): StoredSettings {
	const parsed = parseMaybeJson(value);
	const obj = isRecord(parsed) ? parsed : {};

	const weaponSlots =
		typeof obj.weaponSlots === 'number' &&
		Number.isInteger(obj.weaponSlots) &&
		obj.weaponSlots >= 0 &&
		obj.weaponSlots <= 3
			? obj.weaponSlots
			: 3;
	const hunterType = obj.hunterType === 'Gunner' ? 'Gunner' : 'Blademaster';
	const rarity = optionalIntInRange(obj.maxRarity, 1, 7);
	const hr = optionalIntInRange(obj.maxHr, 1, 6);
	const stars = optionalIntInRange(obj.maxVillageStars, 1, 6);

	return {
		weaponSlots,
		hunterType,
		maxRarity: rarity ?? null,
		maxHr: hr ?? null,
		maxVillageStars: stars ?? null,
		allowPiercings: typeof obj.allowPiercings === 'boolean' ? obj.allowPiercings : true
	};
}

function parseBoolean(value: unknown, fallback: boolean): boolean {
	if (typeof value === 'boolean') return value;
	if (value === 'true') return true;
	if (value === 'false') return false;
	return fallback;
}

function buildLabel(targets: StoredTopSetTarget[], settings: StoredSettings): string {
	const targetPart = targets.map((t) => t.name).join(', ') || 'No skills';
	const weaponSlots = settings.weaponSlots;
	const weaponPart = !weaponSlots
		? 'no slots'
		: `${weaponSlots} slot${weaponSlots === 1 ? '' : 's'}`;
	return `${targetPart} · ${weaponPart} · ${settings.hunterType}`;
}

/**
 * Validates untrusted request data for /api/search-log. Returns null when the
 * payload doesn't match the expected schema.
 */
export function sanitizeSearchInput(raw: unknown): RecordSearchInput | null {
	if (!isRecord(raw)) return null;

	const targets = sanitizeTargets(raw.targets);
	const settings = sanitizeSettings(raw.settings);
	if (!targets || !settings) return null;
	if (typeof raw.includeNoCharm !== 'boolean' || typeof raw.showCharms !== 'boolean') return null;
	if (typeof raw.possibleMode !== 'string' || !POSSIBLE_MODES.has(raw.possibleMode)) return null;

	return {
		targets,
		includeNoCharm: raw.includeNoCharm,
		possibleMode: raw.possibleMode,
		settings,
		showCharms: raw.showCharms
	};
}

function keyFor(input: RecordSearchInput): string {
	// A search is only distinct by its target skills, weapon slots, and hunter type.
	// Everything else (charms, showCharms, possibleMode, gender, etc.) is ignored.
	// Order-independent: the same skills in any order count as one set.
	const serialized = JSON.stringify({
		targets: [...input.targets].sort((a, b) => a.tree.localeCompare(b.tree) || a.points - b.points),
		weaponSlots: input.settings.weaponSlots,
		hunterType: input.settings.hunterType
	});
	return createHash('sha256').update(serialized).digest('hex').slice(0, 16);
}

/** Records one successful search and returns the set's updated count. */
export async function recordSearch(input: RecordSearchInput): Promise<number> {
	const client = getKv();
	if (!client) return 0;
	const key = keyFor(input);
	// Atomic increment; count lives in the sorted set so ordering stays correct.
	const count = await client.zincrby(RANK_KEY, 1, key);
	await client.hset(SET_PREFIX + key, {
		label: buildLabel(input.targets, input.settings),
		targets: JSON.stringify(input.targets),
		includeNoCharm: String(input.includeNoCharm),
		possibleMode: input.possibleMode,
		settings: JSON.stringify(input.settings),
		showCharms: String(input.showCharms)
	});
	return count;
}

const memoryHits = new Map<string, { bucket: number; count: number }>();

function memoryRateLimit(id: string, bucket: number, limit: number): boolean {
	for (const [key, value] of memoryHits) {
		if (value.bucket !== bucket) memoryHits.delete(key);
	}
	if (memoryHits.size >= 5000) {
		const oldest = memoryHits.keys().next().value;
		if (oldest !== undefined) memoryHits.delete(oldest);
	}
	const current = memoryHits.get(id);
	if (!current || current.bucket !== bucket) {
		memoryHits.set(id, { bucket, count: 1 });
		return true;
	}
	current.count += 1;
	return current.count <= limit;
}

/**
 * Best-effort rate limit for the write endpoint. Uses Upstash Redis when
 * configured and falls back to an in-memory window per server instance.
 */
export async function checkSearchRateLimit(ip: string): Promise<boolean> {
	const bucket = Math.floor(Date.now() / 1000 / RATE_WINDOW_SECONDS);
	const id = createHash('sha256').update(String(ip)).digest('hex').slice(0, 16);

	const client = getKv();
	if (!client) return memoryRateLimit(id, bucket, SEARCH_RATE_LIMIT);

	try {
		const key = `${RATE_PREFIX}${id}:${bucket}`;
		const count = await client.incr(key);
		if (count === 1) await client.expire(key, RATE_WINDOW_SECONDS + 10);
		return count <= SEARCH_RATE_LIMIT;
	} catch (e) {
		console.error('Search rate limit failed:', e);
		return memoryRateLimit(id, bucket, SEARCH_RATE_LIMIT);
	}
}

function parseEntry(
	key: string,
	score: number,
	data: Record<string, unknown> | null
): StoredTopSet | null {
	if (!data) return null;

	const targets = parseStoredTargets(data.targets);
	if (targets.length === 0) return null;
	const settings = parseStoredSettings(data.settings);
	const possibleMode =
		typeof data.possibleMode === 'string' && POSSIBLE_MODES.has(data.possibleMode)
			? data.possibleMode
			: '';

	return {
		key,
		count: Number.isFinite(score) && score >= 0 ? Math.floor(score) : 0,
		label: buildLabel(targets, settings),
		targets,
		includeNoCharm: parseBoolean(data.includeNoCharm, false),
		possibleMode,
		settings,
		showCharms: parseBoolean(data.showCharms, false)
	};
}

/** Returns the top sets, sorted by search count descending. */
export async function getTopSets(): Promise<StoredTopSet[]> {
	const client = getKv();
	if (!client) return [];
	// zrange with withScores returns a flat [member, score, member, score, …] array.
	const ranked = await client.zrange<(string | number)[]>(RANK_KEY, 0, MAX_TOP - 1, {
		rev: true,
		withScores: true
	});
	const out: StoredTopSet[] = [];
	for (let i = 0; i + 1 < ranked.length; i += 2) {
		const member = String(ranked[i]);
		if (!/^[0-9a-f]{16}$/.test(member)) continue;
		const score = Number(ranked[i + 1]);
		const data = await client.hgetall(SET_PREFIX + member);
		const entry = parseEntry(member, score, data);
		if (entry) out.push(entry);
	}
	return out;
}
