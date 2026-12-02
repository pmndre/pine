# 0007: The Android app on Google Play

Status: accepted. Adds to ADR 0001; the APK on every GitHub release stays as it is.

## Context

ADR 0001 hands the Android app out as `Pine-<version>.apk`, attached to each GitHub release and
signed with pine's release key. An owner installs it by allowing their browser to install apps,
and gets no update until they download the next APK. On iOS the app is in the App Store (Pine
Remote), and every release reaches it by itself.

The maintainer's Google account has a personal Play developer account from before November 2023,
so the rule that a new personal account has to run a closed test with 12 testers for 14 days does
not apply to it.

## Decision

**Play beside the APK.** Every release from `main` is also built as an Android App Bundle and
uploaded to Google Play's production track; every preview from `next` to the internal track, the
maintainer's own phones, so that a preview is tried from Play before `next` is moved to `main`.
The APK on the GitHub release stays, for phones without Google Play.

**Play App Signing, with the release key as the upload key.** Play signs what it hands out with an
app signing key it keeps. The bundle Play is given is signed with pine's release key, the one the
APK is signed with, as its upload key: one key to keep, and the APK keeps updating over the APKs
before it. So an install from Play and an install of an APK are signed by different keys, and
neither updates over the other; an owner who moves from one to the other removes the app first.
The App Links statement names both keys (`ANDROID_CERT_SHA256` takes several fingerprints), so a
pairing link opens the app whichever installed it.

**A versionCode for every upload.** Play takes no versionCode twice, on any track, and a preview
goes there before its release. The bundle's versionCode is therefore the iOS build number of the
version (`playVersionCode`: `versionCode` × 1000, plus `N` for a preview and 999 for the release),
while the APK keeps `versionCode`. The two are never installed over each other (above), and
`playVersionCode` is always the larger, so a later move to one scheme stays possible.

**A service account key, in an environment of its own.** The upload goes through the Google Play
Developer API with the JSON key of a Google Cloud service account that Play Console lets release the
app. Like TestFlight's key, it is kept in an environment, `play`, restricted to `main` and `next`,
with a copy of the release keystore's four secrets: the environment `release`, which has them,
stays `main`'s alone. A small Node script with no dependency (`mobile/scripts/play.ts`) opens an
edit, uploads the bundle, sets its track and notes (the release's commit subject), and commits. A
bundle Play has already is no error, so a rebuild of a release from its tag runs it again.

**The first bundle by hand.** Play takes an app's first bundle only in Play Console, where Play App
Signing is set up. So the job also builds the bundle with the upload key alone, without the service
account, and keeps it with the run; the maintainer uploads that one.

## Consequences

- An owner with Google Play installs Pine Remote from Play and gets each release as an update,
  after Google's review.
- Two keys sign the Android app in the wild. Phones decide App Links from the statement, which
  names both; a change of either key is a change of `ANDROID_CERT_SHA256`.
- The release keystore's secrets are in two environments. Rotating the upload key means changing
  both, and telling Play Console (App integrity > Upload key).
- Play requires a target API level within a year of the latest Android release (36 since
  31 August 2026). A release that falls behind is refused by Play and not by the APK's job.
