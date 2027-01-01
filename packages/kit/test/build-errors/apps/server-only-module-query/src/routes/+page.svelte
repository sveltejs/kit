<script>
	import source from '#lib/test.server.js?raw&x=a/b';
	import { should_explode } from '#lib/test.server.js#x/y';
</script>

<p>{source} {should_explode}</p>
