<script>
	import image from '../../image.png';
</script>

<img id="src" src={image} alt="" />
<img id="srcset" srcset="{image} 1x, {image} 2x" alt="" />
<div id="style" style="background-image: url({image})"></div>
<a id="external" href="https://example.com{image}">external</a>
<p id="text">{image}</p>
