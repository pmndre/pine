// An Android App Bundle to Google Play, through the Google Play Developer API: an edit is opened,
// the bundle uploaded into it, put on its track with the release's notes, and the edit committed.
// A release (`latest`) goes to the production track, or the track PLAY_TRACK names; a preview
// (`next`) to the internal track. A bundle whose versionCode Play has already is a success: a
// rebuild of a release from its tag runs this again.
//   node scripts/play.ts --aab app-release.aab --version 0.74.0 --channel latest --notes "feat: ..."
// The service account's JSON key is --key <file>, or its content in PLAY_SERVICE_ACCOUNT (the
// workflow's secret). Node's own modules only; the key is never printed, and the token it signs
// goes to Google's token address alone, whatever the key file names. Play takes the first bundle
// of an app only by hand in Play Console (that is where Play App Signing is set up); this is for
// every bundle after it. test/play.test.ts runs this against a stand-in that answers in the
// API's shapes (developers.google.com/android-publisher, "edits").
import crypto from "node:crypto";
import fs from "node:fs";
import { parseArgs } from "node:util";
import { playVersionCode } from "./version-code.ts";

export type Channel = "latest" | "next";
export type ServiceAccount = { clientEmail: string; privateKey: string };

/** The app's package name (android/app/build.gradle's applicationId). */
export const PACKAGE = "dev.pmndre.pine";
export const RELEASE_TRACK = "production";
export const PREVIEW_TRACK = "internal";

const TOKEN = "https://oauth2.googleapis.com/token";
const API = "https://androidpublisher.googleapis.com";
const SCOPE = "https://www.googleapis.com/auth/androidpublisher";
const LANGUAGE = "en-US";
// Play takes at most 500 characters of "What's new" for each language.
const NOTES_LIMIT = 500;

const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");

/** What the service account's JSON key holds that this needs, checked before anything is signed. */
export function serviceAccount(json: string): ServiceAccount {
	let key: { type?: unknown; client_email?: unknown; private_key?: unknown };
	try {
		key = JSON.parse(json);
	} catch {
		// Not the key in the message: it is a secret even when it is malformed.
		throw new Error("The service account key is not JSON: give the key file Google Cloud gave for the service account (Keys > Add key > JSON), as it was downloaded.");
	}
	const ok = key.type === "service_account" && typeof key.client_email === "string" && typeof key.private_key === "string";
	if (ok) {
		try {
			crypto.createPrivateKey(key.private_key as string);
			return { clientEmail: key.client_email as string, privateKey: key.private_key as string };
		} catch {}
	}
	throw new Error("The service account key has no service account's email and private key: give the JSON key file of a service account, as it was downloaded.");
}

/** The assertion Google's token address exchanges for an access token: an RS256 JWT signed with the service account's key. */
export function assertion(account: ServiceAccount, now: number, audience = TOKEN): string {
	const iat = Math.floor(now / 1000);
	const data = `${part({ alg: "RS256", typ: "JWT" })}.${part({ iss: account.clientEmail, scope: SCOPE, aud: audience, iat, exp: iat + 3600 })}`;
	return `${data}.${crypto.sign("sha256", Buffer.from(data), account.privateKey).toString("base64url")}`;
}

export type Options = {
	account: ServiceAccount;
	aab: Buffer;
	/** The release's or the preview's version, X.Y.Z or X.Y.Z-next.N: the bundle was built with its Play versionCode. */
	version: string;
	channel: Channel;
	/** Play's "What's new" for this release. */
	notes: string;
	packageName?: string;
	/** The track of a release; production by default. A preview always goes to the internal track. */
	track?: string;
	/** Where the API and the token address answer: Google's, or a stand-in in a test. */
	api?: string;
	tokenUrl?: string;
	now?: () => number;
	log?: (line: string) => void;
};

type ApiErrorBody = { error?: { code?: number; message?: string; status?: string } };

// What to do about an error answer, where there is something to say.
function advice(status: number, message: string, packageName: string): string {
	if (status === 401) return "Check the service account key: it must be a key of the service account, not deleted in Google Cloud.";
	if (/draft app/i.test(message)) return "";
	if (status === 403 && /not enabled|has not been used/i.test(message)) return "Turn on the Google Play Android Developer API in the Google Cloud project of the service account (APIs & Services > Library), then run this again.";
	if (status === 403) return "Invite the service account's email in Play Console (Users and permissions) with the permissions to release to testing tracks and to production for the app, then run this again.";
	if (status === 404) return `Play Console has no app ${packageName} that this service account can see: create the app, upload its first bundle by hand, and invite the service account, then run this again.`;
	if (status === 429) return "Google Play limits how often it is called: run this again later.";
	if (status >= 500) return "Google Play failed on its side: run this again later.";
	return "";
}

export class ApiError extends Error {
	status: number;
	said: string;
	constructor(status: number, call: string, text: string, packageName: string) {
		let said = "";
		try {
			said = (JSON.parse(text) as ApiErrorBody).error?.message ?? "";
		} catch {}
		said ||= text.slice(0, 300);
		super([`Google Play answered ${status} to ${call}: ${said}`, advice(status, said, packageName)].filter(Boolean).join(" "));
		this.status = status;
		this.said = said;
	}
}

export async function publish(options: Options): Promise<void> {
	const api = options.api ?? API;
	const tokenUrl = options.tokenUrl ?? TOKEN;
	const now = options.now ?? Date.now;
	const log = options.log ?? ((line: string) => console.log(line));
	const packageName = options.packageName ?? PACKAGE;
	const versionCode = playVersionCode(options.version);
	const track = options.channel === "latest" ? options.track || RELEASE_TRACK : PREVIEW_TRACK;

	const form = new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: assertion(options.account, now(), tokenUrl) });
	const granted = await fetch(tokenUrl, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: form });
	const grant = (await granted.json().catch(() => ({}))) as { access_token?: string; error_description?: string; error?: string };
	if (!granted.ok || !grant.access_token) {
		throw new Error(`Google refused the service account's key (${granted.status}: ${grant.error_description ?? grant.error ?? "no token"}): check that the key and its service account still exist in Google Cloud.`);
	}
	const authorization = `Bearer ${grant.access_token}`;

	const app = `/androidpublisher/v3/applications/${encodeURIComponent(packageName)}`;
	async function call(method: string, path: string, body?: object | Buffer, base = api): Promise<any> {
		const binary = Buffer.isBuffer(body);
		const response = await fetch(base + path, {
			method,
			headers: { authorization, ...(body ? { "content-type": binary ? "application/octet-stream" : "application/json" } : {}) },
			body: binary ? new Uint8Array(body) : body ? JSON.stringify(body) : undefined,
		});
		const text = await response.text();
		if (!response.ok) throw new ApiError(response.status, `${method} ${path.split("?")[0]}`, text, packageName);
		return text ? JSON.parse(text) : undefined;
	}

	async function attempt(status: "completed" | "draft"): Promise<"done" | "had"> {
		const edit = await call("POST", `${app}/edits`);
		const editPath = `${app}/edits/${encodeURIComponent(edit.id)}`;
		try {
			const { bundles = [] } = (await call("GET", `${editPath}/bundles`)) as { bundles?: { versionCode: number }[] };
			if (bundles.some((b) => Number(b.versionCode) === versionCode)) {
				await call("DELETE", editPath);
				return "had";
			}
			const uploaded = (await call("POST", `/upload${editPath}/bundles?uploadType=media`, options.aab)) as { versionCode?: number };
			if (Number(uploaded.versionCode) !== versionCode) {
				throw new Error(`The bundle has the versionCode ${uploaded.versionCode}, not ${versionCode}, the Play versionCode of ${options.version}: build it with PINE_VERSION_CODE="$(node scripts/version-code.ts --play ${options.version})".`);
			}
			const text = options.notes.slice(0, NOTES_LIMIT);
			await call("PUT", `${editPath}/tracks/${encodeURIComponent(track)}`, {
				track,
				releases: [{ name: options.version, versionCodes: [String(versionCode)], status, ...(text ? { releaseNotes: [{ language: LANGUAGE, text }] } : {}) }],
			});
			try {
				await call("POST", `${editPath}:commit`);
			} catch (e) {
				// With "Managed publishing" on, or a change that needs it, Play takes the edit only
				// when it is not sent for review by itself; the owner sends it in Play Console.
				if (!(e instanceof ApiError) || !/changesNotSentForReview/.test(e.said)) throw e;
				await call("POST", `${editPath}:commit?changesNotSentForReview=true`);
				log(`Play keeps the release until it is sent for review: Play Console > Publishing overview > Send changes for review.`);
			}
			return "done";
		} catch (e) {
			await call("DELETE", editPath).catch(() => {});
			throw e;
		}
	}

	const named = `${options.version} (versionCode ${versionCode})`;
	let result: "done" | "had";
	let draft = false;
	try {
		result = await attempt("completed");
	} catch (e) {
		// An app that was never published takes only draft releases; publishing the first one is
		// done in Play Console, after its store listing and its declarations are complete.
		if (!(e instanceof ApiError) || !/draft app/i.test(e.said)) throw e;
		result = await attempt("draft");
		draft = true;
	}
	if (result === "had") log(`Play has ${named} already: nothing was uploaded.`);
	else if (draft) log(`${packageName} is not published yet, so ${named} is a draft on the ${track} track: roll it out in Play Console once the app's setup is complete.`);
	else log(`${named} is on the ${track} track of Google Play.`);
}

const USAGE = `Usage: node scripts/play.ts --aab <file> --version <X.Y.Z or X.Y.Z-next.N> --channel <latest|next> --notes <What's new>
  [--key <service account JSON>] [--track <track of a release>] [--package <name>]
The key's content may be in PLAY_SERVICE_ACCOUNT instead of --key, the track in PLAY_TRACK
(default ${RELEASE_TRACK}; a preview always goes to ${PREVIEW_TRACK}), the package is ${PACKAGE} by default.`;

async function main() {
	const { values } = parseArgs({
		options: {
			aab: { type: "string" },
			key: { type: "string" },
			version: { type: "string" },
			channel: { type: "string" },
			notes: { type: "string" },
			track: { type: "string" },
			package: { type: "string" },
			// Where the API and the token address answer, for a stand-in; Google's by default.
			api: { type: "string" },
			"token-url": { type: "string" },
		},
	});
	const json = values.key ? fs.readFileSync(values.key, "utf8") : process.env.PLAY_SERVICE_ACCOUNT;
	const { aab, version, channel, notes } = values;
	const missing = Object.entries({ "--aab": aab, "--key or PLAY_SERVICE_ACCOUNT": json, "--version": version, "--channel": channel, "--notes": notes }).filter(([, v]) => !v).map(([k]) => k);
	if (missing.length > 0) throw new Error(`Missing ${missing.join(", ")}.\n${USAGE}`);
	if (channel !== "latest" && channel !== "next") throw new Error(`--channel is latest (a release from main) or next (a preview), not "${channel}".`);
	const track = values.track || process.env.PLAY_TRACK || undefined;
	if (track !== undefined && !/^[a-z0-9:_-]+$/i.test(track)) throw new Error(`--track names a track of Play Console (production, beta, alpha, internal or a closed track's id), not "${track}".`);
	await publish({
		account: serviceAccount(json!),
		aab: fs.readFileSync(aab!),
		version: version!,
		channel,
		notes: notes!,
		track,
		packageName: values.package,
		api: values.api,
		tokenUrl: values["token-url"],
	});
}

if (import.meta.main) {
	main().catch((e: Error) => {
		console.error(e.message);
		process.exit(1);
	});
}
