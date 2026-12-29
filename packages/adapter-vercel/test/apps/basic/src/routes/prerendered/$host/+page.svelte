<script>
	import { browser } from '$app/environment';
	import { page } from '$app/state';
</script>

<h1>{browser ? page.route.id : 'prerendered'}</h1>
