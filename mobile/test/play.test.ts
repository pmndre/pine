// The upload to Google Play, against a stand-in for Google's token address and the Play Developer
// API's edits on a loopback port, answering in the API's shapes. No test reaches Google.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import http from "node:http";
import type { AddressInfo } from "node:net";
import test from "node:test";
import { assertion, PREVIEW_TRACK, publish, RELEASE_TRACK, serviceAccount } from "../scripts/play.ts";

const pair = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
const privateKey = pair.privateKey.export({ type: "pkcs8", format: "pem" }) as string;
const keyJson = JSON.stringify({ type: "service_account", project_id: "pine", client_email: "pine-release@pine.iam.gserviceaccount.com", private_key: privateKey, token_uri: "https://elsewhere.example/token" });
const account = serviceAccount(keyJson);
const decode = (part: string) => JSON.parse(Buffer.from(part, "base64url").toString("utf8"));

test("the assertion names the service account, Play's scope and the token address, signed RS256 with its key", () => {
	const jwt = assertion(account, 1_700_000_000_000);
	const [header, payload, signature] = jwt.split(".");
	assert.deepEqual(decode(header), { alg: "RS256", typ: "JWT" });
	const claims = decode(payload);
	assert.equal(claims.iss, account.clientEmail);
	assert.equal(claims.scope, "https://www.googleapis.com/auth/androidpublisher");
	assert.equal(claims.aud, "https://oauth2.googleapis.com/token", "Google's own, not the token_uri of the key file");
	assert.equal(claims.exp - claims.iat, 3600);
	assert.ok(crypto.verify("sha256", Buffer.from(`${header}.${payload}`), pair.publicKey, Buffer.from(signature, "base64url")));
});

test("a key that is no service account's JSON key is refused without repeating it", () => {
	for (const bad of ["not json", "{}", JSON.stringify({ type: "service_account", client_email: "a@b", private_key: "-----BEGIN PRIVATE KEY-----\nsecret\n-----END PRIVATE KEY-----" })]) {
		assert.throws(
			() => serviceAccount(bad),
			(e: Error) => /service account/.test(e.message) && !e.message.includes("secret"),
		);
	}
});

// The stand-in: the token address, and one app whose committed bundles and tracks it keeps.
// `draftApp` answers as Play does for an app that was never published; `managed` as Play does when
// changes are to be sent for review by hand; `fail` makes one call answer an error.
type Fake = {
	bundles: number[];
	tracks: Map<string, any>;
	draftApp: boolean;
	managed: boolean;
	uploadedCode?: number;
	fail: Map<string, { status: number; message: string }>;
	calls: string[];
	tokenAsked: number;
};

async function standIn(t: test.TestContext, setup: Partial<Fake> = {}) {
	const fake: Fake = { bundles: [], tracks: new Map(), draftApp: false, managed: false, fail: new Map(), calls: [], tokenAsked: 0, ...setup };
	const edits = new Map<string, { bundles: number[]; tracks: Map<string, any> }>();
	let next = 1;
	const server = http.createServer(async (req, res) => {
		const url = new URL(req.url ?? "/", "http://stand-in");
		const chunks: Buffer[] = [];
		for await (const chunk of req) chunks.push(chunk as Buffer);
		const raw = Buffer.concat(chunks);
		const send = (status: number, value?: object) => {
			res.writeHead(status, value ? { "content-type": "application/json" } : {});
			res.end(value ? JSON.stringify(value) : undefined);
		};
		const error = (status: number, message: string) => send(status, { error: { code: status, message, status: "INVALID_ARGUMENT" } });
		if (url.pathname === "/token") {
			fake.tokenAsked++;
			const form = new URLSearchParams(raw.toString());
			const [header, payload, signature] = (form.get("assertion") ?? "").split(".");
			const signed = signature && crypto.verify("sha256", Buffer.from(`${header}.${payload}`), pair.publicKey, Buffer.from(signature, "base64url"));
			if (form.get("grant_type") !== "urn:ietf:params:oauth:grant-type:jwt-bearer" || !signed) return send(400, { error: "invalid_grant", error_description: "Invalid JWT Signature." });
			return send(200, { access_token: "ya29.stand-in", expires_in: 3599, token_type: "Bearer" });
		}
		const call = `${req.method} ${url.pathname.replace(/\/edits\/[^/:]+/, "/edits/{id}")}${url.search.includes("changesNotSentForReview") ? "?changesNotSentForReview" : ""}`;
		fake.calls.push(call);
		if (req.headers.authorization !== "Bearer ya29.stand-in") return error(401, "Request is missing required authentication credential.");
		const failure = fake.fail.get(call);
		if (failure) return error(failure.status, failure.message);
		const m = /^(?:\/upload)?\/androidpublisher\/v3\/applications\/([^/]+)\/edits(?:\/([^/:]+))?(?::commit)?(?:\/(bundles|tracks)(?:\/([^/]+))?)?$/.exec(url.pathname);
		if (!m || m[1] !== "dev.pmndre.pine") return error(404, "Package not found: " + m?.[1]);
		const [, , id, kind, track] = m;
		if (!id && req.method === "POST") {
			const edit = String(next++);
			edits.set(edit, { bundles: [...fake.bundles], tracks: new Map(fake.tracks) });
			return send(200, { id: edit, expiryTimeSeconds: "1700003600" });
		}
		const edit = edits.get(id ?? "");
		if (!edit) return error(404, "This Edit has been deleted.");
		if (req.method === "DELETE" && !kind) {
			edits.delete(id);
			return send(204);
		}
		if (url.pathname.endsWith(":commit")) {
			if (fake.draftApp && [...edit.tracks.values()].some((tr) => tr.releases.some((r: any) => r.status !== "draft"))) return error(400, "Only releases with status draft may be created on draft app.");
			if (fake.managed && !url.search.includes("changesNotSentForReview=true")) return error(400, "Changes cannot be sent for review automatically. Please set the query parameter changesNotSentForReview to true.");
			fake.bundles = edit.bundles;
			fake.tracks = edit.tracks;
			edits.delete(id);
			return send(200, { id });
		}
		if (kind === "bundles" && req.method === "GET") return send(200, { kind: "androidpublisher#bundlesListResponse", bundles: edit.bundles.map((versionCode) => ({ versionCode, sha256: "x" })) });
		if (kind === "bundles" && req.method === "POST") {
			assert.equal(req.headers["content-type"], "application/octet-stream");
			assert.equal(url.searchParams.get("uploadType"), "media");
			const versionCode = fake.uploadedCode ?? Number(raw.toString().split(":")[1]);
			if (edit.bundles.includes(versionCode)) return error(403, "APK specifies a version code that has already been used.");
			edit.bundles.push(versionCode);
			return send(200, { versionCode, sha256: crypto.createHash("sha256").update(raw).digest("hex") });
		}
		if (kind === "tracks" && req.method === "PUT") {
			const body = JSON.parse(raw.toString());
			assert.equal(body.track, track);
			edit.tracks.set(track, body);
			return send(200, body);
		}
		return error(400, `the stand-in does not know ${call}`);
	});
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	t.after(() => new Promise<void>((resolve) => server.close(() => resolve())));
	const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
	const lines: string[] = [];
	const run = (version: string, channel: "latest" | "next", more: { track?: string; notes?: string; code?: number } = {}) =>
		publish({
			account,
			// A stand-in bundle that says which versionCode it was built with, as a real one says in its manifest.
			aab: Buffer.from(`aab:${more.code ?? Number(version.replace(/^(\d+)\.(\d+)\.(\d+)(?:-next\.(\d+))?$/, (_, a, b, c, n) => String((+a * 1e6 + +b * 1e3 + +c) * 1000 + (n ? +n : 999))))}`),
			version,
			channel,
			notes: more.notes ?? "feat: what changed",
			track: more.track,
			api: base,
			tokenUrl: `${base}/token`,
			log: (line) => lines.push(line),
		});
	return { fake, run, lines, base };
}

const FLOW = [
	"POST /androidpublisher/v3/applications/dev.pmndre.pine/edits",
	"GET /androidpublisher/v3/applications/dev.pmndre.pine/edits/{id}/bundles",
	"POST /upload/androidpublisher/v3/applications/dev.pmndre.pine/edits/{id}/bundles",
];

test("a release is uploaded to the production track, completed, with its notes, and the edit committed", async (t) => {
	const { fake, run, lines } = await standIn(t);
	await run("0.74.0", "latest", { notes: "feat: the phone app is on Google Play" });
	assert.deepEqual(fake.calls, [...FLOW, "PUT /androidpublisher/v3/applications/dev.pmndre.pine/edits/{id}/tracks/production", "POST /androidpublisher/v3/applications/dev.pmndre.pine/edits/{id}:commit"]);
	assert.deepEqual(fake.bundles, [74000999]);
	assert.deepEqual(fake.tracks.get(RELEASE_TRACK), {
		track: "production",
		releases: [{ name: "0.74.0", versionCodes: ["74000999"], status: "completed", releaseNotes: [{ language: "en-US", text: "feat: the phone app is on Google Play" }] }],
	});
	assert.match(lines.at(-1)!, /0\.74\.0 \(versionCode 74000999\) is on the production track/);
});

test("a preview goes to the internal track whatever track a release would take, and a release to the track it is given", async (t) => {
	const { fake, run } = await standIn(t);
	await run("0.74.0-next.3", "next", { track: "beta" });
	assert.equal(fake.tracks.get(PREVIEW_TRACK).releases[0].versionCodes[0], "74000003");
	await run("0.74.0", "latest", { track: "beta" });
	assert.equal(fake.tracks.get("beta").releases[0].versionCodes[0], "74000999");
	assert.equal(fake.tracks.has(RELEASE_TRACK), false);
});

test("Play's notes are cut to the 500 characters it takes", async (t) => {
	const { fake, run } = await standIn(t);
	await run("0.74.0", "latest", { notes: "x".repeat(800) });
	assert.equal(fake.tracks.get(RELEASE_TRACK).releases[0].releaseNotes[0].text.length, 500);
});

test("a versionCode Play has already is a success that uploads nothing and leaves no edit open", async (t) => {
	const { fake, run, lines } = await standIn(t, { bundles: [74000999] });
	await run("0.74.0", "latest");
	assert.deepEqual(fake.calls, [FLOW[0], FLOW[1], "DELETE /androidpublisher/v3/applications/dev.pmndre.pine/edits/{id}"]);
	assert.match(lines.at(-1)!, /already: nothing was uploaded/);
});

test("a bundle built with another versionCode than its version's is refused, and its edit deleted", async (t) => {
	const { fake, run } = await standIn(t, { uploadedCode: 74000 });
	await assert.rejects(run("0.74.0", "latest"), /versionCode 74000, not 74000999.*--play 0\.74\.0/);
	assert.equal(fake.calls.at(-1), "DELETE /androidpublisher/v3/applications/dev.pmndre.pine/edits/{id}");
	assert.deepEqual(fake.bundles, []);
});

test("an app that was never published gets the release as a draft, and is told so", async (t) => {
	const { fake, run, lines } = await standIn(t, { draftApp: true });
	await run("0.74.0", "latest");
	assert.equal(fake.tracks.get(RELEASE_TRACK).releases[0].status, "draft");
	assert.deepEqual(fake.bundles, [74000999]);
	assert.match(lines.at(-1)!, /not published yet.*draft on the production track/);
});

test("where changes are sent for review by hand, the edit is committed without sending it, and the owner is told", async (t) => {
	const { fake, run, lines } = await standIn(t, { managed: true });
	await run("0.74.0", "latest");
	assert.equal(fake.calls.at(-1), "POST /androidpublisher/v3/applications/dev.pmndre.pine/edits/{id}:commit?changesNotSentForReview");
	assert.deepEqual(fake.bundles, [74000999]);
	assert.ok(lines.some((l) => /Send changes for review/.test(l)));
});

test("an error says what Play said and what to do, and leaves no edit open", async (t) => {
	const { fake, run } = await standIn(t, {
		fail: new Map([["PUT /androidpublisher/v3/applications/dev.pmndre.pine/edits/{id}/tracks/production", { status: 403, message: "The caller does not have permission" }]]),
	});
	await assert.rejects(run("0.74.0", "latest"), /answered 403 to PUT .*does not have permission.*Users and permissions/);
	assert.equal(fake.calls.at(-1), "DELETE /androidpublisher/v3/applications/dev.pmndre.pine/edits/{id}");
});

test("a key Google refuses stops before the API is called", async (t) => {
	const { fake, base } = await standIn(t);
	const other = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey.export({ type: "pkcs8", format: "pem" }) as string;
	await assert.rejects(
		publish({ account: { clientEmail: account.clientEmail, privateKey: other }, aab: Buffer.from("aab:74000999"), version: "0.74.0", channel: "latest", notes: "", api: base, tokenUrl: `${base}/token` }),
		/refused the service account's key \(400: Invalid JWT Signature\.\)/,
	);
	assert.equal(fake.tokenAsked, 1);
	assert.deepEqual(fake.calls, []);
});
