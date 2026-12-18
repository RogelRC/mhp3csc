<script lang="ts">
	import { getLocale, setLocale, type Locale } from '#lib/i18n/i18n.svelte';

	const uid = $props.id();
	const options: { value: Locale; label: string; name: string }[] = [
		{ value: 'en', label: 'EN', name: 'English' },
		{ value: 'es', label: 'ES', name: 'Español' },
		{ value: 'id', label: 'ID', name: 'Bahasa Indonesia' },
		{ value: 'pt-br', label: 'PT', name: 'Português (Brasil)' },
		{ value: 'fil', label: 'FIL', name: 'Filipino' }
	];
</script>

<div
	class="flex overflow-hidden rounded border border-zinc-700"
	role="group"
	aria-label="Language / Idioma"
>
	{#each options as o (o.value)}
		<button
			type="button"
			onclick={() => setLocale(o.value)}
			aria-pressed={getLocale() === o.value}
			{...{ title: o.name }}
			class="flex items-center gap-1.5 px-2 py-1 text-xs font-semibold transition-colors
				{getLocale() === o.value
				? 'bg-amber-500/20 text-amber-300'
				: 'text-zinc-400 opacity-80 hover:bg-zinc-800 hover:opacity-100'}"
		>
			{#if o.value === 'en'}
				<!-- Union Jack -->
				<svg viewBox="0 0 60 30" class="h-3.5 w-6 rounded-[2px]" aria-hidden="true">
					<defs>
						<clipPath id="{uid}-flag-en-s"><path d="M0,0 v30 h60 v-30 z" /></clipPath>
						<clipPath id="{uid}-flag-en-t">
							<path d="M30,15 h30 v15 z v15 h-30 z h-30 v-15 z v-15 h30 z" />
						</clipPath>
					</defs>
					<g clip-path="url(#{uid}-flag-en-s)">
						<path d="M0,0 v30 h60 v-30 z" fill="#012169" />
						<path d="M0,0 L60,30 M60,0 L0,30" stroke="#fff" stroke-width="6" />
						<path
							d="M0,0 L60,30 M60,0 L0,30"
							clip-path="url(#{uid}-flag-en-t)"
							stroke="#C8102E"
							stroke-width="4"
						/>
						<path d="M30,0 v30 M0,15 h60" stroke="#fff" stroke-width="10" />
						<path d="M30,0 v30 M0,15 h60" stroke="#C8102E" stroke-width="6" />
					</g>
				</svg>
			{:else if o.value === 'es'}
				<!-- Spain -->
				<svg viewBox="0 0 60 30" class="h-3.5 w-6 rounded-[2px]" aria-hidden="true">
					<rect width="60" height="30" fill="#F1BF00" />
					<rect width="60" height="7.5" fill="#AA151B" />
					<rect y="22.5" width="60" height="7.5" fill="#AA151B" />
				</svg>
			{:else if o.value === 'id'}
				<!-- Indonesia -->
				<svg viewBox="0 0 60 30" class="h-3.5 w-6 rounded-[2px]" aria-hidden="true">
					<rect width="60" height="15" fill="#CE1126" />
					<rect y="15" width="60" height="15" fill="#FFF" />
				</svg>
			{:else if o.value === 'pt-br'}
				<!-- Brazil -->
				<svg viewBox="0 0 60 30" class="h-3.5 w-6 rounded-[2px]" aria-hidden="true">
					<rect width="60" height="30" fill="#009C3B" />
					<polygon points="30,0 60,15 30,30 0,15" fill="#FFDF00" />
					<circle cx="30" cy="15" r="5" fill="#002776" />
				</svg>
			{:else}
				<!-- Philippines -->
				<svg viewBox="0 0 60 30" class="h-3.5 w-6 rounded-[2px]" aria-hidden="true">
					<rect width="60" height="15" fill="#0038A8" />
					<rect y="15" width="60" height="15" fill="#CE1126" />
					<polygon points="0,0 26,15 0,30" fill="#FFF" />
					<circle cx="8.5" cy="15" r="3" fill="#FCD116" />
					<circle cx="2.5" cy="2.5" r="1.2" fill="#FCD116" />
					<circle cx="2.5" cy="27.5" r="1.2" fill="#FCD116" />
					<circle cx="19.5" cy="15" r="1.2" fill="#FCD116" />
				</svg>
			{/if}
			{o.label}
		</button>
	{/each}
</div>
