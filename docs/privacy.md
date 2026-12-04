# Privacy policy of the Pine app

This policy covers Pine, the mobile app for iPhone, iPad, and Android, whether it's installed from
TestFlight, from a release APK or IPA, or built from source. Pine is open source:
<https://github.com/pmndre/pine>.

## What Pine collects

Nothing. Pine sends no data to its maintainer or to anyone else. There's no analytics, no crash
reporting, no advertising, no tracking, and no account. It doesn't use the advertising identifier,
and its App Store Connect privacy details are listed as "Data Not Collected".

## What stays on your device

To work, the app stores a few things locally on your device, and nowhere else:

- the SSH key generated for this device (stored in the iOS Keychain on iPhone and iPad, tied to
  this device only and excluded from backups; encrypted with the Android Keystore on Android);
- the machines you've added (user, host, and port), the host key you trusted for each, and which
  one is currently active;
- the computers you've paired by QR code: the name each reported, its key fingerprint, and the
  meeting service that connects the two devices;
- app settings, such as your theme.

Deleting the app deletes all of it.

## Where your data goes

Only to the machines you add yourself. The app connects over SSH to each machine you configure and
talks directly to the pine daemon running there. Your conversations, files, and settings live on
that machine, and the app only reads and writes them there. Pine's maintainer doesn't run those
machines and can't see any of your data.

A computer paired by QR code is reached peer to peer over a direct, end-to-end encrypted
connection. To establish that link, the app and the computer exchange a few small signaling
messages through the meeting service named in the pairing link: either Pine's hosted service
(`https://pine.drcmda.workers.dev`, running on Cloudflare, which doesn't store any of those
messages) or a deployment you run yourself. That service never sees your keys, tokens, or anything
you do inside pine. As with any peer-to-peer connection, the STUN servers listed by that service
see your device's network address.

When an agent on your machine talks to a model provider, visits a web page, or calls another
service, that's your own pine instance acting under your configuration, and that third party's
privacy policy applies.

Apple and GitHub, which distribute the app, may keep their own download and install records under
their respective policies. If you're using TestFlight, crash reports or feedback only reach the
maintainer when you choose to send them.

## Children

Pine isn't directed at children, and it doesn't collect data from anyone.

## Changes

Updates to this policy are committed directly to this file in pine's repository, where the full
history is public.

## Contact

Open an issue at <https://github.com/pmndre/pine/issues>.
