<script>
	import { resolve } from '$app/paths';
</script>

<nav>
	<a href={resolve('/')}>home</a>
	<a href={resolve('/about')}>about</a>
</nav>

<slot />

<style>
	nav {
		background-color: lightblue;
	}
</style>
