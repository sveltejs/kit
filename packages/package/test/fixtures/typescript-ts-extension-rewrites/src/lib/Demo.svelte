<script lang="ts">
	import { helper } from '#lib/helper.ts';
	import { helper2 } from './helper2.ts';
</script>

{helper()}{helper2()}
{#await import(`./helper2.ts`) then module}{module.helper2()}{/await}

<pre>import.meta.glob('./helper*.ts')</pre>
