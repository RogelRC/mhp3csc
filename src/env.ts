import { defineEnvVars } from '@sveltejs/kit/env';

const optional = (value: string | undefined) => value ?? '';

export const variables = defineEnvVars({
	KV_REST_API_URL: {
		description:
			'Upstash Redis REST URL (optional; top sets and analytics caching are disabled without it).',
		schema: optional
	},
	KV_REST_API_TOKEN: {
		description: 'Upstash Redis REST token.',
		schema: optional
	},
	VERCEL_TOKEN: {
		description: 'Vercel API token used to read Web Analytics (optional).',
		schema: optional
	},
	VERCEL_PROJECT_ID: {
		description: 'Vercel project ID used to read Web Analytics (optional).',
		schema: optional
	},
	VERCEL_TEAM_ID: {
		description: 'Vercel team ID used to read Web Analytics (optional).',
		schema: optional
	}
});
