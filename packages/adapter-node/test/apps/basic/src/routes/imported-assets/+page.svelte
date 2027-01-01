<script>
	import { add } from './add.wasm';
	import multiply from './multiply.wasm?url';
	import image from './image.svg';
	import worker from './worker.js?worker&url';
	import photo from './photo.svg';

	let href = $state('');
</script>

<img src={image} alt="" />
<a href={worker}>worker</a>
<button onclick={() => (href = photo)}>photo</button>
<button onclick={() => (href = multiply)}>multiply</button>
<button onclick={async () => (href = (await import('../copied-module/database.json?url')).default)}>
	database
</button>
<a {href}>selected</a>
<p>1 + 2 = {add(1, 2)}</p>
