import { beforeEach, describe, expect, test, vi } from 'vitest';
import { mount, settled, unmount } from 'svelte';
// @ts-ignore
import TrackReactivityLoss from './test/TrackReactivityLoss.svelte';
// @ts-ignore
import RestoredReaction from './test/RestoredReaction.svelte';
import { reset_updated, updated } from './client.svelte.js';

// Separate file from client.svelte.spec.js because that one mocks `DEV: false`
vi.mock('esm-env', () => ({
	BROWSER: true,
	DEV: true // `await_reactivity_loss` only happens in dev mode
}));

vi.hoisted(() => {
	vi.stubGlobal('__SVELTEKIT_APP_VERSION_CHECKS_ENABLED__', true);
	vi.stubGlobal('__SVELTEKIT_APP_VERSION_FILE__', '_app/version.json');
	vi.stubGlobal('__SVELTEKIT_APP_VERSION_POLL_INTERVAL__', 0);
});

describe('notify_version', () => {
	beforeEach(reset_updated);

	test('does not emit await_reactivity_loss after an await', async () => {
		const warn = vi.spyOn(console, 'warn');
		const target = document.createElement('div');
		const component = mount(TrackReactivityLoss, { target });

		try {
			await settled();

			const loss_warnings = warn.mock.calls.filter((args) =>
				String(args[0]).includes('await_reactivity_loss')
			);
			expect(loss_warnings).toEqual([]);
			expect(updated.current).toBe(true);
		} finally {
			await unmount(component);
			warn.mockRestore();
		}
	});

	test('does not throw in a restored reaction context', async () => {
		const target = document.createElement('div');
		const component = mount(RestoredReaction, { target });

		try {
			await settled();
			expect(updated.current).toBe(true);
		} finally {
			await unmount(component);
		}
	});
});
