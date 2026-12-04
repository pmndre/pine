# The phone app

**Pine** for Android phones and tablets, iPhones, and iPads brings the desktop app's interface to a
mobile screen ([desktop.md](desktop.md)). You get the same agents, conversations, approvals,
questions, code pane, browser panel, and settings, fitted to a phone in light or dark mode. It
connects to pine on another machine, either a computer running the Pine app (paired by QR code or
found on the same network) or any machine reachable over SSH, such as your Mac, a desktop at home,
or a server.

No pine runs on the phone itself. The app talks to the other machine's control API over SSH, or
over a direct connection that carries SSH when paired with a computer.

## Getting it

Download pine releases from <https://github.com/pmndre/pine/releases/latest>. Every release
includes the Android APK and links to TestFlight for an iPhone or iPad. On iOS, you can also grab
it from the App Store as Pine Remote (<https://apps.apple.com/app/id6841558109>). The unsigned IPA
for sideloading is still built by hand, so it appears on a release page only when one was uploaded.

| What | For |
|---|---|
| `Pine-<version>.apk` | Android 8 or later, phone or tablet |
| Pine Remote in the App Store | An iPhone or an iPad with iOS 17 or later: nothing but the device (see "On an iPhone, from the App Store") |
| The TestFlight link | An iPhone or an iPad with iOS 17 or later: nothing but the device (see "On an iPhone, from TestFlight") |
| `Pine-<version>.ipa` | An iPhone or an iPad with iOS 17 or later, sideloaded with your own Apple ID (see "On an iPhone, sideloaded") |

### On Android

Open the APK on your phone and grant install permission to the browser or Files app when Android
asks. Newer versions install right over the old one, keeping your machines and key intact. There's
no Play Store version.

### On an iPhone, from the App Store

Search the App Store for Pine Remote or open <https://apps.apple.com/app/id6841558109> on your
iPhone or iPad, then tap Get. It's free and identical to the TestFlight build, signed by pine's
maintainer. Because App Store updates wait on Apple's review, this version can sit a few releases
behind TestFlight, which gets every release.

### On an iPhone, from TestFlight

TestFlight is Apple's app for trying releases before they hit the App Store. Pine is listed there,
signed by pine's maintainer, for anyone with the public link. To install pine on an iPhone or iPad
this way, all you need is the device itself: no computer, no cable, no certificate to trust, no
Developer Mode, and no 7-day renewal.

1. On your iPhone or iPad, open the TestFlight link from the latest release page.
2. If prompted, install TestFlight from the App Store, then return to the link.
3. Tap Accept, then Install.

Future releases arrive as TestFlight updates with release notes under "What to Test", usually
within a day of appearing on GitHub once Apple finishes its review. Each TestFlight build expires
90 days after upload, though a newer release replaces it before then. Updating won't erase your
machines or your key.

### On an iPhone, sideloaded

If you'd rather sign the app yourself, you can install pine on an iPhone by signing the IPA with
your own Apple ID (a free account works fine) using a sideloading tool on a computer.

- AltStore (altstore.io): install AltServer on your Mac or PC, install AltStore onto the iPhone
  from it, then open the IPA in AltStore (My Apps, +).
- Sideloadly (sideloadly.io): connect the iPhone to your Mac or PC, drop the IPA into Sideloadly,
  sign in with your Apple ID, and press Start.

Before launching the app the first time, trust your developer certificate in Settings > General >
VPN & Device Management and turn on Developer Mode under Settings > Privacy & Security.

Apps signed with a free Apple ID stop opening after 7 days (paid developer accounts last a year).
AltStore renews automatically whenever your iPhone and AltServer's computer share Wi-Fi, or when
you tap Refresh All. With Sideloadly, reinstall before the 7 days are up. Renewing or installing a
newer IPA under the same Apple ID keeps your machines and key.

## The phone's key

On first launch, the phone app generates an Ed25519 SSH key for the device. The private key never
leaves the device and isn't included in backups. Android encrypts it with an Android Keystore key,
while iOS stores it in the device-only Keychain. Settings > Environments shows the public key under
"This device's key", with Copy and Share buttons.

Pairing exchanges this key automatically. For a server or computer over SSH, add the public key to
`~/.ssh/authorized_keys` for the user you sign in as:

```bash
echo 'ssh-ed25519 AAAA... pine' >> ~/.ssh/authorized_keys
```

The app won't use passwords or imported keys; it authenticates only with this generated key.

On an iPhone, the key belongs to the Apple ID that signed the app, so reinstalling under a
different Apple ID (or bundle ID) generates a new one. Switching between TestFlight and a sideloaded
install does the same in either direction because pine's maintainer signs the TestFlight app while
your own Apple ID signs the sideloaded one, and they can't read each other's Keychain items.
Updates within TestFlight or the App Store keep the key, and both builds share it since they're
signed alike. Whenever your key changes, add the new key to your servers' `authorized_keys` and
remove the old line. Paired computers will then say "This phone is no longer known", so pair again
and remove the old entry under Settings > Browser access in the Pine app.

## Pairing with a computer that runs the Pine app

When you run the Pine app on your computer, your phone doesn't need SSH setup, an IP address, or a
manual key. Once paired, it reaches that computer directly, peer to peer, from anywhere, with the
meeting service handling only the initial handshake. Pairing is the first screen you'll see in the
app, and SSH sits right behind "Or connect to a server over SSH".

1. In the Pine app, switch on Settings > Browser access once, then click Add a device
   ([desktop.md](desktop.md#pairing-a-device)).
2. Scan the QR code with your phone's camera. If the link doesn't open the app ("How the link
   reaches the app"), press Copy link, send it to your phone, and paste it into `Pairing link`.
3. The app asks "Pair with this computer?" and names the meeting service if it isn't Pine's own.
   Nothing gets used until you tap Pair.
4. Both screens show the same four digits. Press Allow on the computer only if they match. Tapping
   Cancel on the phone keeps nothing.
5. The computer joins your machines list under its name and connects right away.

| What | How |
|---|---|
| `Pairing link` | The first screen's field for the link from Copy link (`https://pine-main.drcmda.workers.dev/#pair=...` or your own service) or a `pine:` address. Anything else is refused |
| The phone's name | "Pine on Pixel 9", "Pine on iPhone", "Pine on iPad". At most 60 characters |
| The computer's identity | The link carries the computer's host key fingerprint, checked before the phone's key is offered. Another key is refused, now and later: forget it and pair again |
| The meeting service | Pine's own (`https://pine-main.drcmda.workers.dev`) or your own deployment ([web.md](web.md#deploying-it)), kept with the computer for every reconnection. `https` only |
| Twenty machines | At most 20 machines, paired and `user@host` together |

### A computer on this network

While the pairing screen is open, the app lists nearby computers on the same network running the
Pine app with both Browser access and "Visible on this network" turned on
([desktop.md](desktop.md#without-scanning-a-code)).

| What | How |
|---|---|
| `On this network` | Each one as "Pine" and the first six characters of its key's fingerprint (never its name), with "Through <host>" for another meeting service |
| A tap | Asks without a code. Both show four digits: press Allow only if they match and the question is on your own computer, since any computer can call itself "Pine". The announcement (a fingerprint, an `https` meeting service, a random word that changes every five minutes) is not trusted: the app checks the key through the meeting service |
| `Local Network` | iOS asks once. If refused, the list says "Pine cannot search this network": turn on Settings > Pine > Local Network. Android asks nothing |
| No computer is listed | Pine must be open with Browser access and Visible on this network on, on the same Wi-Fi. Guest and office Wi-Fi often keep devices apart. Three requests without a yes in ten minutes hide the computer for an hour: pair with the code |

### How the link reaches the app

The app doesn't bundle a scanner or ask for camera access. Your phone's camera reads the code, and
the system decides where the link opens.

| What | How |
|---|---|
| `App Links` | On Android, the app opens `https://pine-main.drcmda.workers.dev/` links only if the service serves `/.well-known/assetlinks.json` naming pine's release key. The official service serves none, so a scanned link opens the browser, which pairs by itself (or use `Pairing link`). Other services and checkout builds always open the browser |
| `Open in the Pine app` | On an iPhone or iPad a scanned link opens Safari, where the web client asks "Open in the Pine app" or "Continue in this browser" ([web.md](web.md#a-computer-paired-by-qr-code-a-browser-with-no-ssh-to-set-up)). If the app does not open, it is not installed. The code works once |
| `pine:` | The app's iOS address: `pine://pair?service=<service>&id=<fingerprint>&code=<code>`. Read like a pasted link. Nothing happens until you press Pair |

### A paired computer

| What | How |
|---|---|
| Coming back | A locked phone or the app in the background drops the connection, and work goes on at the computer. Back in front, the app reconnects with no QR code |
| A lost connection | Retried after 1 second, doubling up to 30 seconds, while that computer is shown. Stops at "no longer known" or another key |
| `Forget` | In Settings > Environments, removes the computer from this phone only. The computer lets the phone in until you press Remove in the Pine app (Settings > Browser access) |
| Removed at the computer | The phone is cut off at once and told it "is no longer known". Pair again |
| A relay server | Set only in the Pine app ([desktop.md](desktop.md#a-relay-server-of-your-own-for-a-phone-that-cannot-connect-from-mobile-data)), not on the phone |

### When a paired computer does not answer

The first screen explains what went wrong using the same messages as a browser
([web.md](web.md#when-a-paired-computer-does-not-answer)). On a phone, "This phone is no longer
known" can also mean your device generated a new key ("The phone's key"), and "No direct connection
could be made" usually points to mobile data blocking direct peers, so try switching to Wi-Fi.

## Adding a machine

Open Settings > Environments (or tap "Or connect to a server over SSH" on the first screen), type
`user@host` or `user@host:port` under "Add a machine", and tap Add. You must include the username;
other formats aren't accepted.

| Needs | |
|---|---|
| The phone's key | In `~/.ssh/authorized_keys` there |
| A pine home there | `pine init` first |
| A pine with `pine service` | Older ones are not reached: `pine update` |
| A way from the phone to the machine | "Making a machine reachable". On an iPhone, allow Pine on the local network (Settings > Privacy & Security > Local Network), or machines on your Wi-Fi are not reached |
| A model | Else **Onboarding** opens ([desktop.md](desktop.md#onboarding-getting-started)), looking on that machine |

The app runs `pine service` over SSH to attach to a running pine or start a fresh one. You can
switch machines at the bottom of the sidebar, and Forget deletes a machine along with its saved
host key. If a machine can't be reached, the first screen tells you why.

## The machine's host key

On your first connection, the app displays the machine's SHA256 host key fingerprint. Check it on
the machine itself:

```bash
ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub
```

If it matches, tap **Trust this key** to pin that exact key to that host and port. If it doesn't,
stop, because something else is answering in the machine's place. Tapping Try again won't trust a
key automatically.

If a known server's host key ever changes, the app refuses to connect. After reinstalling a machine
or regenerating its SSH keys, forget the entry and add it again. Paired computers skip this step
since their key comes from the pairing link.

## Making a machine reachable

To reach your home computer or a server while you're out, your phone needs a route to that
machine's SSH port:

| Where you are | How |
|---|---|
| Same Wi-Fi | Its local address (`you@192.168.1.20`, `you@mac.local`). On a Mac, turn on System Settings > General > Sharing > Remote Login |
| Anywhere, with a VPN | Tailscale, ZeroTier or WireGuard on both, and the machine's name there (`you@my-mac`). Nothing is opened to the internet |
| A server with public SSH | Its address |

Tailscale SSH (signing in without a key) isn't supported, so use Tailscale purely as the network
with the phone's key. A browser reaches a tailnet machine through Tailscale Funnel instead
([web.md](web.md#a-machine-on-a-tailnet)). Either way, pine's control API stays closed to the
network.

## What the phone does not do

The phone app doesn't run a daemon, so it skips desktop-only features: no "This Mac", daemon
restart, `pine` command, integrated terminal or Run button, dictation, folder picker, or in-app
updates (on Android, install the new APK directly). It also won't send notifications while closed,
so use Telegram if you want alerts ([source-types.md](source-types.md)). For SSH, it doesn't read
`~/.ssh/config` names or support `ssh-agent`, jump hosts, or passwords.

On Android, the back button closes any open dialog, sheet, or menu before leaving the app. On an
iPhone, close a sheet using its own button.

## What the app is careful about

The page follows the desktop app's security rules ([desktop.md](desktop.md), "What the app is
careful about"), with a few details specific to the phone:

| | |
|---|---|
| The page has no token | The token and the direct connection stay in the app's native part, which makes every call through SSH, encrypted end to end. Nothing listens on the phone for another app to use. The meeting service sees neither key nor token |
| `ACCESS_NETWORK_STATE` | Android's second permission besides the network: it reads which networks the phone has, to find a way to a paired computer, and is granted at install. No camera, microphone or other permission |
| The page stays the app | It loads nothing from the web, navigates nowhere, opens no window. Links open in your browser (`http`, `https`). Photos come through the system's file chooser. The native part serves pictures, video and sound |

## Privacy

The app doesn't collect any data about you. It sends nothing to pine's maintainer, to Apple beyond
what iOS itself sends for any app, or to anybody else: no analytics, no crash reports, no account,
and no advertising identifier. Everything it saves stays on your phone (your added machines, their
host keys, and the phone's SSH key), and everything it shows comes straight from your machine's
pine over SSH. The App Store and TestFlight versions are the same app. Read the full privacy policy
in [privacy.md](../privacy.md).

For building, testing, and releasing the mobile apps, see [docs/dev/mobile.md](../dev/mobile.md).
