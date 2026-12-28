<script lang="ts">
	import { helper } from '#lib/helper.ts';
	import /* comment */ { helper2 } from './helper2.ts';
</script>

{helper()}{helper2()}

<pre>import.meta.glob('./helper*.ts')</pre>

<pre>import './helper.ts'</pre>
