<h1>form target</h1>

<form action="/routing/form-get" target="results">
	<input type="hidden" name="q" value="form" />
	<button>form target</button>
</form>

<form action="/routing/form-get">
	<input type="hidden" name="q" value="button" />
	<button formtarget="results">button formtarget</button>
</form>

<form action="/routing/form-get" target="_self">
	<input type="hidden" name="q" value="self" />
	<button>_self</button>
</form>

<iframe name="results" title="results"></iframe>
