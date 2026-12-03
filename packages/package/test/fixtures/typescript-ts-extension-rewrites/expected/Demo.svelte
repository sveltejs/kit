<script lang="ts">import { helper } from './helper.js';
	import { helper2 } from './helper2.js';
</script>

{helper()}{helper2()}
{#await import(`./helper2.js`) then module}{module.helper2()}{/await}

<pre>import.meta.glob('./helper*.ts')</pre>
