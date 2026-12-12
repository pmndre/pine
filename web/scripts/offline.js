// Only the launch document gets a fallback. Leave pairing, the frame, SSH and meeting traffic alone.
// The installed worker contains the entire offline screen. No Cache Storage or session data.
self.addEventListener("fetch", (event) => {
	const request = event.request;
	if (request.mode !== "navigate" || request.method !== "GET" || request.destination !== "document") return;
	if (request.url !== self.registration.scope) return;
	event.respondWith(fetch(request).catch(() => new Response(`<!doctype html>
<html lang="en">
<head>
	<meta charset="utf-8">
	<meta name="viewport" content="width=device-width, initial-scale=1">
	<title>Pine is offline</title>
	<style>
		body { margin: 0; display: grid; place-items: center; min-height: 100vh; min-height: 100dvh; background: #1b1e28; color: #e4e6ee; font: 16px/1.5 system-ui, sans-serif; }
		main { padding: 24px; max-width: 24rem; }
		h1 { margin: 0; font-size: 1.5rem; }
		p { margin: 8px 0 24px; }
		a { display: inline-block; padding: 12px 20px; border-radius: 8px; background: #e4e6ee; color: #1b1e28; font-weight: 600; text-decoration: none; }
	</style>
</head>
<body>
	<main>
		<h1>Pine is offline</h1>
		<p>Check your connection and try opening Pine again.</p>
		<a href="./">Try again</a>
	</main>
</body>
</html>`, {
		headers: {
			"Content-Type": "text/html; charset=utf-8",
			"Cache-Control": "no-store",
			"Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
		},
	})));
});
