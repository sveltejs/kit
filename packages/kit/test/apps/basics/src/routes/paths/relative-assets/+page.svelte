<script>
	import { pushState } from '$app/navigation';
</script>

<a href="/paths/relative-assets/nested/deep">Go deep</a>
<button onclick={() => pushState('/paths/relative-assets/nested/deep', {})}>Push deep</button>
