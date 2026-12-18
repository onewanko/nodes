# Every rule, and where it works

All 343 rules of protocol 1.0-rc.5, for the network that `npm start` runs on one computer. `tests/online` runs it as on a server, with public addresses.

| State | Rules | What it means |
|---|---|---|
| Tested | 249 | It works, and a test fails when it stops working |
| Works | 57 | It is in the program and was read through, without a test of its own |
| Half | 3 | A part is missing. The table says which |
| Needs people | 13 | The program is ready, or there is nothing to program. It needs independent people |
| Not used | 21 | Optional, for a later version, or for a kind of app or world that isn't here |

**Guest checks** are the numbered tests of chapter 09. They are a separate test kit, not public yet. The other tests are in `tests/`, with the numbers of chapter 10. The asset library has its own repository with its own tests.

## 01 Vision

| Rule | What it says | State | Where, or what is missing |
|---|---|---|---|
| VIS-1 | No single server, website or company is needed for the network to work. | Tested | guest checks 32d: no list and no account service at all. `tests/browser` 11 |
| VIS-2 | The protocol is open. | Works | Anybody can write an app or world. Earlier versions of this app and these worlds worked with those of a second team. That test has to be done again |
| VIS-3 | A world belongs to its creator. | Works | Each world is its own program with its own folder and saves |
| VIS-4 | A player's identity belongs to the player. | Tested | `tests/accounts` 51 and 58: another operator and another mail provider, same account |
| VIS-5 | A player can always leave a world. | Tested | guest checks 1, 32k and 18d |
| VIS-6 | Entering a world is as easy as walking. | Tested | `tests/browser` 5 to 7 |
| VIS-7 | Making a world is possible for someone who isn't technical, including with the help of AI. | Works | `world/plain` and the guide in README.md |
| VIS-8 | Nothing is ever called "guaranteed safe". | Works | `app/web/panel.js`: "Not reviewed", "Visited by … on …", never "safe" |
| VIS-9 | The same world works on a computer and a phone where its creator says it does. | Tested | guest checks 32m and 26 to 28 |
| VIS-10 | These rules are only about the network: | Works | No node asks anything about the game inside a world |

## 02 Worlds

| Rule | What it says | State | Where, or what is missing |
|---|---|---|---|
| WLD-1 | Each world runs on a server its owner chooses. | Works | Each world is its own program with its own folder and saves |
| WLD-2 | What a world says counts only in that world. | Works | A world node writes only its own saves |
| WLD-3 | Each world controls any progress, items or money it saves. | Works | Each world is its own program with its own folder and saves |
| WLD-4 | The network carries no video. | Works | Only short messages go between app and world |
| WLD-5 | A server checks every message, cuts it to size, and limits how often messages come. | Tested | guest checks 22 to 25a. Rude, cases 2 to 4: strange and broken messages to every node |
| WLD-6 | A busy world can run several copies of itself side by side. | Not used |  |
| WLD-7 | A world has an `https://` address. | Tested | `tests/online`: settings for a server refuse anything but https. On one computer the exception is in use |
| WLD-8 | Each world has its own origin. | Tested | `tests/online`: two parts with one address are refused, and so is a world on the domain of the app |
| WLD-9 | A world also has a key of its own, so that it can move to another address without losing its bridges, reviews or players. | Not used |  |
| WLD-10 | Validate the original description before displaying anything (MSG-2). | Tested | guest checks 32m and 26 to 28 |
| WLD-11 | A server world lists each crossing version it accepts, including any older versions it still supports. | Tested | guest checks 3 and 32m |
| WLD-12 | A world lists every permission it may ask for. | Tested | guest checks 32n |
| WLD-13 | After an entry attempt times out, the app reports the failure. | Tested | guest checks 18, 28 and 32e |
| WLD-14 | A world can offer an offline mode, made from what is already on the player's device. | Not used |  |
| WLD-15 | Anyone can run a list of worlds. | Tested | `tests/browser` 1 and 11 |
| WLD-16 | A list holds descriptions, addresses and small cover pictures, never the worlds themselves. | Tested | `tests/list`, `tests/browser` 1 |
| WLD-17 | A player can enter a world that is on no list, by its address. | Tested | `tests/browser` 1 and 11 |
| WLD-18 | In version 1, a world is its address. | Works | Each world is its own program with its own folder and saves |
| WLD-19 | The owner of a world sets how many players fit in it. | Tested | guest checks 2, 21a and 21b |
| WLD-20 | A world says in its description how many players fit and how many are there now, for example `"players": | Works | `players` in `/bridge.json` |
| WLD-21 | An app treats one world origin as one destination, even if ten lists mention it. | Works | `app/web/lists.js`: one card for each world, every list by name |
| WLD-22 | A creator may request inclusion by naming a list in `bridge.json` and submitting the world's address. | Tested | `tests/list` |
| WLD-23 | Browsing a list contacts no listed world. | Tested | `tests/browser` 1 |

## 03 Bridges and passport

| Rule | What it says | State | Where, or what is missing |
|---|---|---|---|
| BRG-1 | A bridge shows where it leads before anyone crosses, and whether that world was reviewed. | Tested | guest checks 29 and 31 |
| BRG-2 | Only the player decides to cross. | Tested | guest checks 29 and 31 |
| BRG-3 | A world's owner can decide where bridges may be opened in their world, and which worlds they may lead to. | Not used |  |
| BRG-4 | A world can offer the same bridge to several players. | Not used |  |
| BRG-5 | For a described world the app checks device support before entry. | Tested | guest checks 32m and 26 to 28 |
| BRG-6 | Before the player decides to cross, the app sends the new world nothing at all. | Tested | guest checks 29 and 31, `tests/browser` 10b for a link into the app |
| BRG-7 | For an account entry, the new world sends a fresh random number that works once, for one connection, and runs out after 12 … | Tested | `tests/crossing` 33 |
| BRG-8 | The old world's connection stays open until the new one confirms arrival, if the connection survives. | Tested | guest checks 1, 4 to 10 and 20 |
| BRG-9 | A world can refuse a player. | Tested | guest checks 2, 3 and 32e |
| BRG-11 | In an account entry, the whole passport is covered by the signature. | Tested | `tests/crossing` 34 to 38 |
| BRG-12 | The app sends only the listed passport fields. | Works | The passport has only the listed fields, and worlds share nothing |
| BRG-13 | A world treats everything in a passport as a claim by a stranger. | Tested | `tests/crossing` 34 to 38 |
| BRG-14 | A player can offer an avatar as an object with `sha256` (ACC-1) and `url` (a public HTTPS file URL). | Not used |  |
| BRG-15 | A world can use its own characters instead, for example in a game with a fixed story. | Not used |  |
| BRG-16 | Avatars are GLB or VRM files with everything inside, and pass the checks in SEC-12. | Not used | This app and these worlds use no avatars |
| BRG-17 | Nothing from one world works in another by itself. | Works | The passport has only the listed fields, and worlds share nothing |
| BRG-18 | A world can sign an item, for example "this player won the tower on this date". | Not used |  |
| BRG-19 | The app always shows a way out, outside the world's control. | Tested | guest checks 32i and 32k |
| BRG-20 | When a player leaves, a connected game has up to 1.2 seconds to finish saving and send one last sentence (MSG-14). | Tested | guest checks 32i and 32k |
| BRG-21 | The app always offers a direct return to the first world entered in this session (home). | Tested | guest checks 1 and 19 |
| BRG-22 | When a world crashes, freezes or disconnects, the app first tries to reconnect for up to 30 seconds (APP-18). | Tested | guest checks 11 and 13 |
| BRG-23 | A game page receives only the player's name and kind of device, and at level 3 a ticket that its own server knows (MSG-47). | Tested | guest checks 32 and 32b |
| BRG-24 | Check the sending frame, origin and phase. | Tested | guest checks 32i and 32k |
| BRG-25 | The new world first only reserves a place. | Tested | guest checks 1, 4 to 10 and 20 |
| BRG-26 | The old world frees its slot on receipt of the owning connection's `leave` after the page farewell (MSG-14), or at its own … | Tested | guest checks 1, 4 to 10 and 20 |
| BRG-27 | A bridge shows the description that came with a list the player chose (WLD-16). | Works | `app/web/main.js`: what the list says, and what is different now |
| BRG-28 | When the world's own description differs from the preview in its address, permissions or other important details, the player … | Works | `app/web/main.js`: what the list says, and what is different now |
| BRG-29 | The app never turns an account visit into a guest visit without asking. | Tested | `tests/browser` 10 |
| BRG-30 | There is one exact way to write everything that is signed: | Tested | `tests/authority`: the examples of the protocol |
| BRG-31 | Every entry says whether it is a `guest` or an `account` entry. | Tested | `tests/authority`: the examples of the protocol |
| BRG-32 | When no answer comes, the app repeats the same crossing number for at most 30 seconds. | Tested | guest checks 1, 4 to 10 and 20 |
| BRG-33 | After that the app gives up this crossing. | Tested | guest checks 1, 4 to 10 and 20 |
| BRG-34 | A world frees the place of a player who arrived but whose app has gone silent, 30 seconds after the last message it got. | Tested | guest checks 1, 4 to 10 and 20 |

## 04 Accounts

| Rule | What it says | State | Where, or what is missing |
|---|---|---|---|
| IDN-1 | The private key never leaves the device through the protocol. | Tested | `tests/browser` 5b and 10c: the browser refuses to copy the key, and a key that can be copied is noticed |
| IDN-2 | Every signature used to enter a world covers its purpose, that world's address and a one-time number, so that it can't be … | Tested | `tests/crossing` 33 to 38 |
| IDN-3 | Each kind of signed text starts with its own name and version, such as `onewanko.enter.v1`. | Tested | `tests/crossing` 33 to 38 |
| IDN-4 | Guests without a key can enter a world that allows them. | Tested | `tests/browser` 7 |
| IDN-5 | Each world sees a different, permanent ID and a different key for the same player, so that worlds can't follow someone around … | Tested | `tests/accounts` 44 and 45 |
| IDN-6 | Each device makes its own key. | Tested | `tests/accounts` 46 to 59, `tests/browser` 6 |
| IDN-7 | A player can remove a lost or stolen device. | Tested | `tests/accounts` 46 to 59 |
| IDN-8 | A player can add one email address for recovery, and can change to another recovery service without losing the account. | Tested | `tests/accounts` 46 to 59 |
| IDN-9 | A player can start at once, without an email address. | Tested | `tests/browser` 2 |
| IDN-10 | Names are not unique and prove nothing. | Works | Names are plain text, cleaned, and prove nothing. `tests/browser` 5a: the account ID is never shown |
| IDN-11 | Names are cleaned of hidden characters that make one name look like another. | Works | Names are plain text, cleaned, and prove nothing |
| IDN-12 | A creator's signature proves only that they hold a key. | Works | Asset library: a maker's key is separate, and "signed" never means "safe" |
| IDN-13 | A creator's key is separate from the key they play with, and is stored more carefully. | Works | Asset library: a maker's key is separate, and "signed" never means "safe" |
| IDN-14 | A creator can link their key to a web domain or a public profile, so that people recognize them. | Not used |  |
| IDN-15 | A signature is shown to players only for what it proves. | Works | Asset library: a maker's key is separate, and "signed" never means "safe" |
| IDN-16 | Each signed text has a version, so a stronger kind of key can be added later. | Tested | `tests/crossing` 33 to 38 |
| IDN-17 | A player has one account ID, made at random, that never changes. | Tested | `tests/accounts` 44 and 45 |
| IDN-18 | One account service looks after each account and puts its changes in order. | Tested | `tests/accounts`: two changes on one version |
| IDN-20 | The player's device signs the passport. | Tested | `tests/crossing` 33 to 38 |
| IDN-21 | When every device is lost, the player recovers in one of three ways. | Tested | `tests/accounts` 46 to 59 |
| IDN-22 | Recovery contacts stay private. | Tested | `tests/accounts` 46 to 59 |
| IDN-23 | When a recovery starts, every contact address and device of the account is told, and again shortly before it ends. | Tested | `tests/accounts` 53, `tests/browser` 8. `tests/care`: a warning by real email is tried again until it arrives |
| IDN-24 | Throughout the wait, including pauses, the new device can play only as a guest with a separate temporary save. | Tested | `tests/accounts` 46 to 59 |
| IDN-25 | A player can keep a printed recovery key. | Tested | `tests/accounts` 59, `tests/browser` 9 |
| IDN-26 | Keys are made at random, never from a word or phrase that the player makes up. | Works | Keys are made at random. Only signatures leave the device |
| IDN-27 | After first setup (IDN-38 or IDN-43), changing the account needs a fresh approval with a passkey that was set up earlier, and … | Tested | `tests/accounts` 48 |
| IDN-28 | An organisation other than the one running the service holds an encrypted backup and can open it when needed. | Needs people | The holder and the three key holders work and are tested, but one person has all of them |
| IDN-29 | Demonstrate account use and recovery without the original operator, its website, servers or staff. | Tested | `tests/accounts` 51 |
| IDN-31 | Anything public about an account holds only what is needed to check signatures. | Works | The sources publish only who may run the service |
| IDN-33 | A confirmation lasts at most one hour. | Tested | `tests/crossing` 39 and 40 |
| IDN-34 | The first three transfer keys define the permanent service identity (ACC-2). | Tested | `tests/holders` |
| IDN-35 | A transfer is a public, signed announcement that names the new operator and the date, at least 14 days ahead. | Tested | `tests/authority` 61 and 62 |
| IDN-36 | An old version never undoes a newer one, and is simply ignored. | Tested | `tests/accounts`: two changes on one version |
| IDN-37 | Three independent people or organisations each hold one transfer key. | Needs people | The holder and the three key holders work and are tested, but one person has all of them |
| IDN-38 | An account with no passkey and no recovery address is called unprotected, and the app says so until that changes. | Tested | `tests/browser` 2 |
| IDN-39 | The world checks all of these, and refuses when one fails: | Tested | `tests/crossing` 33 to 38 |
| IDN-40 | Each recovery has its own number, and is tied to one new device key and to the account as it was at the start. | Tested | `tests/accounts` 46 to 59 |
| IDN-41 | Each permission names the account service, the fingerprint of the permission before it, its own number, the operator's key, a … | Tested | `tests/holders` |
| IDN-42 | Whoever reports a conflict has to show both decisions. | Tested | `tests/authority` 61 and 62 |
| IDN-43 | An account with a confirmed address but no passkey adds its first passkey through the steps of a recovery: | Tested | `tests/accounts` 56 |
| IDN-44 | The old key isn't rebuilt. | Tested | `tests/accounts` 46 to 59 |
| IDN-45 | A device that belonged to the account before the recovery can pause it, also without a passkey. | Tested | `tests/accounts` 46 to 59 |
| IDN-46 | An operator or key succession conflict requires all three holders of the last undisputed set governing that conflict to sign a … | Tested | `tests/authority` 61 and 62 |
| IDN-47 | A private pilot with disposable accounts may put the backup, three transfer roles and at least three distinct source endpoints … | Tested | `tests/online`: every part is fenced in its own folder, the keys come in four separate files, and the account website says that it is a test. This is the pilot of this rule |
| IDN-48 | Keep the three account transfer keys separate from the protocol council. | Needs people | The holder and the three key holders work and are tested, but one person has all of them |

## 05 and 11 Library

| Rule | What it says | State | Where, or what is missing |
|---|---|---|---|
| LIB-1 | 3D models are glTF 2.0 in one GLB file, in metres, with Y pointing up. | Tested | asset library tests |
| LIB-2 | An asset contains no code. | Tested | asset library tests |
| LIB-3 | For a model, the optional `collision` file describes a simple shape. | Works | Asset library |
| LIB-4 | Each 3D asset has at least two levels of detail, so that far-away things load fast. | Works | Asset library |
| LIB-5 | An asset's ID is the fingerprint of the exact bytes of its manifest. | Tested | asset library tests |
| LIB-6 | A published version never changes. | Tested | asset library tests |
| LIB-7 | A world names the exact version it uses. | Works | The example village of the asset library. The worlds here use no shared assets yet |
| LIB-8 | A library tells world owners when a newer version exists, and shows what changed. | Half | The library shows new versions. It sends no message to owners of worlds |
| LIB-9 | A reader checks every file against its fingerprint before using it. | Tested | asset library tests |
| LIB-10 | Every asset is signed by its creator. | Tested | asset library tests |
| LIB-11 | A library that approves an asset adds its own signature, with its own purpose line `onewanko.approve.v1`. | Tested | asset library tests |
| LIB-12 | Signatures are kept beside the manifest, not inside it, so that adding one doesn't change the ID. | Tested | asset library tests |
| LIB-13 | Anyone with a creator key can submit an asset. | Tested | asset library tests |
| LIB-14 | Check file sizes, formats, decoded resource limits and copies of known assets before review. | Tested | asset library tests |
| LIB-15 | A person approves an asset before it gets the library's stamp. | Works | Asset library: only a person who runs the library can approve |
| LIB-16 | The creator declares the right to share the files under CC0-1.0 or CC-BY-4.0. | Tested | asset library tests |
| LIB-17 | The creator says whether an asset was made with AI. | Works | Asset library |
| LIB-18 | The reader applies the same safety checks to every asset, approved or not. | Tested | asset library tests |
| LIB-19 | A player can set a stricter rule for content the app handles. | Not used |  |
| LIB-20 | A library can stop offering an asset. | Tested | asset library tests |
| LIB-21 | Each library delegates daily removal signing to a separate limited key (LIB-44). | Tested | asset library tests |
| LIB-22 | Assets removed because they are dangerous or illegal are no longer loaded, including from the cache or from copies. | Tested | asset library tests |
| LIB-23 | A reader reports a blocked or missing file without returning unverified bytes. | Tested | asset library tests |
| LIB-24 | Publish the public manifests and their signatures in a form anyone can copy. | Works | Asset library |
| LIB-25 | Anyone can run a full or partial copy. | Works | Asset library |
| LIB-26 | A world can list several libraries. | Tested | asset library tests |
| LIB-27 | A world owner can keep copies of the assets they use, as a backup. | Not used |  |
| LIB-28 | The player's app decides whose safety removals it follows. | Tested | asset library tests |
| LIB-29 | Use ACC-1 for keys, fingerprints, signatures, signed lines and times. | Tested | asset library tests |
| LIB-30 | The manifest is one JSON object of at most 65,536 bytes. | Tested | asset library tests |
| LIB-31 | A path is a label matching `[a-z0-9][a-z0-9_-]{0,62}\.(glbpngjpgmp3)` in full. | Tested | asset library tests |
| LIB-32 | The first interchange limits are 32 MiB of files together, 4,096 pixels per image side, 250,000 triangles and 2,000 nodes per … | Tested | asset library tests |
| LIB-33 | At a library accepting network submissions, send `POST /library/v1/submissions` over HTTPS with JSON fields `manifest`, … | Tested | asset library tests |
| LIB-34 | Check all bytes, signatures, rights declaration and limits. | Tested | asset library tests |
| LIB-35 | A creator can check `GET /library/v1/submissions/{id}`. | Tested | asset library tests |
| LIB-36 | Readers use configured HTTPS origins. | Tested | asset library tests |
| LIB-37 | Substitute a decimal page number for `n` and the exact unpadded base64url value for every other placeholder above. | Tested | asset library tests |
| LIB-38 | Check the requested ID against the manifest, then the creator signature using the key inside it. | Tested | asset library tests |
| LIB-39 | A snapshot contains `delegation`, `key`, `text` and `signature`. | Tested | asset library tests |
| LIB-40 | A snapshot is complete for its library. | Tested | asset library tests |
| LIB-41 | A withdrawal invalidates that library's approval for the ID. | Tested | asset library tests |
| LIB-42 | Distinguish a missing mirror from loss of a safety authority. | Tested | asset library tests |
| LIB-43 | Before resuming, verify a fresh complete list from the replacement key, keep all earlier safety blocks including file … | Tested | asset library tests |
| LIB-44 | Authorize one separate removal key for at most 30 days. | Tested | asset library tests |
| LIB-45 | Serve the full approved catalogue from `index/0.json`. | Tested | asset library tests |

## 06 Apps

| Rule | What it says | State | Where, or what is missing |
|---|---|---|---|
| APP-2 | A world doesn't refuse an app because of who made it. | Works | Anybody can write an app or world. Earlier versions of this app and these worlds worked with those of a second team. That test has to be done again |
| APP-3 | Opening a world or following a bridge never starts a program on the player's device outside the box. | Works | A web page in a locked frame. It starts no programs and tells worlds nothing about copies |
| APP-8 | An app never loads anything from a world behind a bridge before the player decides to cross. | Tested | guest checks 29 |
| APP-14 | An app that keeps copies of files never tells a world which ones it has. | Works | A web page in a locked frame. It starts no programs and tells worlds nothing about copies |
| APP-15 | A boxed world's code runs only inside the box described in 07 Security. | Works | A web page in a locked frame. It starts no programs and tells worlds nothing about copies |
| APP-18 | For a level 3 visit the app tries to reconnect for up to 30 seconds from detecting a break (MSG-18). | Tested | guest checks 13, 18a to 18i and 32e |
| APP-20 | When a confirmation expires, an operator stop is verified or the authority check goes stale (ACC-39 and ACC-40), stop account … | Tested | `tests/crossing` 40 and 46, `tests/browser` 10 |
| APP-24 | Every app has a connection-lost screen. | Tested | guest checks 13, 18a to 18i and 32e |
| APP-25 | That screen belongs to the app, not to a world. | Tested | guest checks 13, 18a to 18i and 32e |

## 07 Security

| Rule | What it says | State | Where, or what is missing |
|---|---|---|---|
| SEC-1 | A world can't read files, start programs, or see the app, other worlds or other websites. | Tested | guest checks 30, 32b, 32i, 32l and 32n |
| SEC-2 | A world can't open windows or cover the way out. | Tested | guest checks 30, 32b, 32i, 32l and 32n |
| SEC-3 | A streamed world can talk only to its own server and, through the app, to the libraries it lists. | Not used | For streamed worlds and relays |
| SEC-4 | In a streamed world the app limits memory, processor time, storage and downloads. | Not used | For streamed worlds and relays |
| SEC-5 | Keep the way out usable during a freeze. | Tested | guest checks 18d and 18e |
| SEC-6 | Installed apps load files from strangers in a separate process with as few rights as possible. | Not used | For installed apps. This one is a web page |
| SEC-7 | Installed apps get security updates quickly, and the updates are signed. | Not used | For installed apps. This one is a web page |
| SEC-8 | Camera, microphone, location, payments and reading the clipboard are off for every world. | Tested | guest checks 32n. This app always says no to microphone and camera |
| SEC-9 | An active game requests one declared feature at a time via MSG-65. | Tested | guest checks 32n. This app always says no to microphone and camera |
| SEC-10 | While the microphone or camera is on, the app shows it all the time with the world's name. | Works | Nothing to show or stop, because no world gets the microphone or camera |
| SEC-11 | Permission ends when the player leaves. | Works | Nothing to show or stop, because no world gets the microphone or camera |
| SEC-12 | Every model is checked before it is drawn. | Tested | asset library tests. No avatars here |
| SEC-13 | A model can't load anything from another address. | Tested | asset library tests. No avatars here |
| SEC-14 | Version one connects directly. | Works | The question before entering, and the account panel. "Check it yourself" lists everything that was sent, and `tests/browser` 5c compares that with the browser |
| SEC-15 | Connections go through a relay, so that a world doesn't see the player's internet address. | Not used | For streamed worlds and relays |
| SEC-16 | A relay can't read or change what passes through it. | Not used | For streamed worlds and relays |
| SEC-17 | The app sends no visit history. | Tested | The question before entering, and the account panel. The web server of the app doesn’t hear which world is opened. Rude, case 1 |
| SEC-18 | A review covers one exact version, by fingerprint. | Works | `app/web/panel.js`: "Not reviewed", "Visited by … on …", never "safe" |
| SEC-19 | The badge says who reviewed it and when. | Works | `app/web/panel.js`: "Not reviewed", "Visited by … on …", never "safe" |
| SEC-20 | A world on someone else's server can be changed at any time, and its server code can't be seen. | Works | `app/web/panel.js`: "Not reviewed", "Visited by … on …", never "safe" |
| SEC-21 | The app lets a player report a world, and never offer bridges to it again. | Tested | `tests/browser` 12, `tests/list` |
| SEC-22 | A world can ban a player from itself. | Tested | `tests/crossing` |
| SEC-23 | A list or library can remove a harmful world or creator, gives a reason, and offers a way to object. | Tested | `tests/list`, asset library tests |
| SEC-24 | Described worlds state their audience in `age`. | Works | The question before entering, and the account panel |
| SEC-25 | Whoever offers an app, an account service, a library or a list has a private way to report a security problem, and says how … | Tested | A private page at the account service (also for the app), the list and the asset library. asset library tests |
| SEC-26 | Someone who didn't build it examines an app's box and sign-in before many people use that app. | Needs people | Somebody who didn't build it has to look at it |
| SEC-27 | Before entering, the player sees which kind of world it is. | Works | The question before entering, and the account panel |
| SEC-28 | Limits also cover the size after unpacking, and everything a world has loaded together. | Half | Each asset has limits. Nothing counts everything that one world loads together |
| SEC-29 | Version one has no network-wide presence broadcasts, location sharing, cross-world friends or cross-world messaging. | Works | There is no friends list, no shared location and no list of visitors |
| SEC-30 | A world doesn't give its player IDs, or lists of who was there and when, to other worlds or to the public. | Works | There is no friends list, no shared location and no list of visitors |
| SEC-31 | Turning sharing off, blocking or removing a friend stops it at once, also for news that hasn't been delivered yet. | Works | There is no friends list, no shared location and no list of visitors |
| SEC-32 | The owner of a world decides whether players can chat or talk there, and is responsible for what happens in that world, as for … | Works | Worlds here have no chat |
| SEC-33 | Isolate games from app storage, signing, trusted controls, native bridges and each other. | Tested | guest checks 30, 32b, 32i, 32l and 32n. `tests/online`: the app and worlds may not share a domain |
| SEC-34 | A page cannot acquire a device permission through a child frame, another origin, a new document or a navigation. | Tested | guest checks 30, 32b, 32i, 32l and 32n |

## 08 Governance

| Rule | What it says | State | Where, or what is missing |
|---|---|---|---|
| GOV-1 | Every change is written down in public before it is final, with the reason and what it breaks. | Works | CHANGELOG.md and the licence of the protocol |
| GOV-2 | A released version has decimal major and minor components. | Tested | guest checks 24 and 32m |
| GOV-3 | Apps support the previous main version for at least 12 months after a new one. | Not used | Nothing has been released yet |
| GOV-4 | Ignore unknown optional fields where the format permits extensions. | Tested | guest checks 24 and 32m |
| GOV-5 | A rule becomes final only when two separate programs follow it and work together. | Needs people | Two teams did the guest part. Accounts and lists have only one program |
| GOV-6 | There is a public set of tests, so that anyone can check whether their app or world follows the rules. | Half | The tests exist, but are not public yet |
| GOV-7 | During private drafting the founder can approve changes alone with one dedicated offline key. | Needs people | For the founder and the council |
| GOV-8 | The first council has five independent people. | Needs people | For the founder and the council |
| GOV-9 | These rules, their examples and their tests have a free licence, `CC-BY-4.0`. | Works | CHANGELOG.md and the licence of the protocol |
| GOV-10 | The name and logo are handled separately from the rules. | Not used |  |
| GOV-11 | A library or list publishes its rules, who runs it, and how to object to a decision. | Tested | `tests/list`, asset library tests |
| GOV-12 | It publishes which worlds, assets and creators it removed, and why, apart from details that the law or safety requires it to … | Tested | `tests/list` |
| GOV-13 | Reviewers don't approve their own work. | Works | A person approves, and the workshop only makes |
| GOV-14 | Keep the library approval key offline or under joint control. | Needs people | The daily key is separate. The approval key is on this computer and has to go offline |
| GOV-15 | No fee is needed to enter the network, run a world, or write an app. | Works | Nothing costs money |
| GOV-16 | When a list shows a world because someone paid, it says so. | Tested | `tests/list` |
| GOV-17 | A world can have its own currency. | Not used | Nothing has been released yet |
| GOV-18 | A recovery service lets a player move to another one, without a fee or a reason. | Needs people | Moving is free and tested. The rest is a promise of whoever runs the service |
| GOV-19 | The holders of the transfer keys are named in public, don't work for the operator, and practise a transfer at least once a year. | Needs people | Moving is free and tested. The rest is a promise of whoever runs the service |
| GOV-20 | A council can endorse a particular edition of these rules. | Works | Nothing here updates itself |
| GOV-21 | Give each seat a separate offline signing key. | Needs people | `council/vote.mjs` makes such a key and signs offline (`tests/vote`). The people are still missing |
| GOV-22 | Before handover choose three independent recovery holders by the same nomination process. | Needs people | For the founder and the council |
| GOV-23 | Publish proposals and votes in a public record that independent operators can copy. | Needs people | `council/vote.mjs publish` makes the public page (`tests/vote`). Nothing to publish yet |
| GOV-24 | Use the text and signatures in ACC-1. | Tested | `tests/council`. The council itself has no people yet |
| GOV-25 | Obtain the initial founder fingerprint and handover record through independent trusted channels. | Tested | `tests/council`. The council itself has no people yet |
| GOV-26 | Report a missing device or an unrecognized vote immediately. | Tested | `tests/council`. The council itself has no people yet |
| GOV-27 | If voting is blocked or enough keys may be compromised to approve a release, two recovery holders can sign a freeze against … | Tested | `tests/council`. The council itself has no people yet |
| GOV-28 | If the recovery group also loses trust or its quorum, no signature-only reset exists. | Tested | `tests/council`. The council itself has no people yet |
| GOV-29 | Exchange a record as one UTF-8 JSON object with `id` (proposal fingerprint), `text` (exact proposal string) and `votes` (at … | Tested | `tests/council`. The council itself has no people yet |
| GOV-30 | Roster entries contain exactly the three fields above, with unique public keys and stable distinct ASCII seat labels of 1-32 … | Tested | `tests/council`. The council itself has no people yet |
| GOV-31 | The file map contains at least one entry. | Tested | `tests/council`. The council itself has no people yet |

## 09 Crossing messages

| Rule | What it says | State | Where, or what is missing |
|---|---|---|---|
| MSG-1 | The address in `enter` has the same host and port as the world's own address. | Tested | guest checks 3, 26 to 28, 32m and 32n |
| MSG-2 | The app reads at most 65,536 bytes, counted after unpacking, and needs the whole file within 5 seconds. | Tested | guest checks 3, 26 to 28, 32m and 32n |
| MSG-3 | From level 1 up, allow any app to read `bridge.json` (`Access-Control-Allow-Origin: | Tested | guest checks 3, 26 to 28, 32m and 32n |
| MSG-4 | Coming near a bridge reads nothing from the world behind it. | Tested | guest checks 29 and 31 |
| MSG-5 | The connection is a WebSocket. | Tested | guest checks 22 to 25a and 32l |
| MSG-6 | A message holds at most 8,192 bytes, in both directions. | Tested | guest checks 22 to 25a and 32l |
| MSG-7 | Verify signatures on the original bytes. | Works | Names are plain text, cleaned, and prove nothing |
| MSG-8 | The crossing number is a secret between the app and the world server. | Tested | guest checks 9, 30 to 32, 32b, 32g to 32i, 32n and 32p. `tests/care`: the web server writes no addresses down |
| MSG-9 | A reservation lasts `seconds` on the world's clock. | Tested | guest checks 9, 30 to 32, 32b, 32g to 32i, 32n and 32p |
| MSG-10 | The old world stays open, out of sight, until the player has arrived. | Tested | guest checks 4 to 8, 14 to 17 and 20 |
| MSG-11 | After an unanswered `arrive`, open a new connection to the same world at 3 seconds. | Tested | guest checks 4 to 8, 14 to 17 and 20 |
| MSG-12 | `attempt` starts at 1 and goes up by one for each `arrive` of a visit. | Tested | guest checks 4 to 8, 14 to 17 and 20 |
| MSG-13 | The app gives up 30 seconds after it first tried to send `arrive`, or sooner when the player wants to. | Tested | guest checks 4 to 8, 14 to 17 and 20 |
| MSG-14 | After `arrived`, show the new world immediately. | Tested | guest checks 4 to 8, 14 to 17 and 20 |
| MSG-17 | After `arrived`, the app sends `ping` every 5 seconds, and the world answers each one with `pong`. | Tested | guest checks 10 to 13, 18a to 18i, 32f, 32g, 32r and 32s |
| MSG-18 | After `arrived`, the app treats the connection as broken when it closes, or when it has heard nothing for 12 seconds. | Tested | guest checks 10 to 13, 18a to 18i, 32f, 32g, 32r and 32s |
| MSG-19 | When coming back fails, the app shows the connection-lost screen (APP-24). | Tested | guest checks 10 to 13, 18a to 18i, 32f, 32g, 32r and 32s |
| MSG-20 | Before connecting, match the world's `protocol` entries to supported crossing versions by exact text. | Tested | guest checks 3, 26 to 28, 32m and 32n |
| MSG-22 | These are broken messages: | Tested | guest checks 22 to 25a and 32l |
| MSG-23 | A sender never writes the same field twice in one object. | Tested | guest checks 22 to 25a and 32l |
| MSG-24 | Only the owner of a visit can leave or keep the visit alive. | Tested | guest checks 4 to 8, 14 to 17 and 20 |
| MSG-25 | Track the newest connection for each of the old visit and the pending crossing separately. | Tested | guest checks 4 to 8, 14 to 17 and 20 |
| MSG-26 | A world that runs on several servers keeps one shared record for each crossing: | Tested | guest checks 4 to 8, 14 to 17 and 20 |
| MSG-29 | How a bridge looks and where it stands is up to the world that shows it. | Tested | guest checks 29 and 31 |
| MSG-30 | Once the player has left home, the app always offers the way home. | Tested | guest checks 10 to 13, 18a to 18i, 32f, 32g, 32r and 32s |
| MSG-31 | An app sends at most 10 messages in any rolling second on each socket. | Tested | guest checks 22 to 25a and 32l |
| MSG-36 | A receiver ignores a message of a type it doesn't know. | Tested | guest checks 24 and 32m |
| MSG-37 | A world closes a connection without an answer when one message is over 65,536 bytes. | Tested | guest checks 22 to 25a and 32l |
| MSG-38 | An app that receives a broken message leaves, and says that something went wrong. | Tested | guest checks 22 to 25a and 32l |
| MSG-39 | Each reservation takes one place until it expires or closes. | Tested | `tests/crossing` 33 to 40b |
| MSG-41 | Only `arrived`, `refused` and `ended` are answers to `arrive`. | Tested | guest checks 4 to 8, 14 to 17 and 20 |
| MSG-42 | Coming back changes nothing for the player. | Tested | guest checks 4 to 8, 14 to 17 and 20 |
| MSG-43 | `prove` gives a one-time number. | Tested | `tests/crossing` 33 to 40b |
| MSG-44 | The device signs the six lines in file 03 with the key it uses for this world. | Tested | `tests/crossing` 33 to 40b |
| MSG-45 | The app never goes on as a guest by itself when an account is refused (BRG-29). | Tested | `tests/browser` 10 |
| MSG-46 | Use a distinct frame per visit and install the app listener before opening the game. | Tested | guest checks 9, 30 to 32, 32b, 32g to 32i, 32n and 32p |
| MSG-47 | The ticket says which visit this page belongs to. | Tested | guest checks 9, 30 to 32, 32b, 32g to 32i, 32n and 32p |
| MSG-48 | At step 4, stop forwarding input to either game. | Tested | guest checks 9, 30 to 32, 32b, 32g to 32i, 32n and 32p |
| MSG-49 | The game page of a world with a server sends `loaded` after `hello`. | Tested | guest checks 9, 30 to 32, 32b, 32g to 32i, 32n and 32p |
| MSG-50 | Only offer the validated destination in app controls. | Tested | guest checks 29 and 31 |
| MSG-51 | The app starts this well before the confirmation runs out (ACC-11), on the connection that owns the visit. | Tested | `tests/crossing` 39 and 40 |
| MSG-52 | When a confirmation runs out without a new one, the world ends the visit with `expired`. | Tested | `tests/crossing` 39 and 40 |
| MSG-53 | The names in `permissions` are `microphone` and `camera` in this version. | Tested | guest checks 3, 26 to 28, 32m and 32n |
| MSG-54 | The world checks everything in ACC-13 again, with the new one-time number. | Tested | `tests/crossing` 39 and 40 |
| MSG-55 | A new `renew` or a replacement owning connection makes an earlier one-time number worthless. | Tested | `tests/crossing` 39 and 40 |
| MSG-56 | When the old world is gone during a crossing (MSG-18) and the player can't be in the new one yet, the app shows the … | Tested | guest checks 10 to 13, 18a to 18i, 32f, 32g, 32r and 32s |
| MSG-57 | For a server visit, only `arrived` takes that screen away before the player has chosen. | Tested | guest checks 10 to 13, 18a to 18i, 32f, 32g, 32r and 32s |
| MSG-58 | Offer a plain HTTPS link (level 0) only as a deliberate choice. | Tested | guest checks 32a and 32c |
| MSG-59 | For a described world without `enter`, check the description and device support before loading. | Tested | guest checks 32a and 32c |
| MSG-60 | Page messages are JSON-compatible objects with numeric `onewanko` equal to 1 and a string `type`. | Tested | guest checks 9, 30 to 32, 32b, 32g to 32i, 32n and 32p |
| MSG-61 | While the old world is available, a level 3 destination must deliver a valid `ready` (MSG-46) before 30 seconds have elapsed … | Tested | guest checks 10 to 13, 18a to 18i, 32f, 32g, 32r and 32s |
| MSG-62 | Before a public crossing, use a canonical world origin as in LST-1. | Tested | `tests/online`: only the one right way to write an address |
| MSG-63 | Send the first `arrive` only after this visit's game has sent `loaded`. | Tested | guest checks 4 to 8, 14 to 17 and 20 |
| MSG-64 | Before `arrived`, a permitted `ping` gets `pong` without extending a reservation. | Tested | guest checks 10 to 13, 18a to 18i, 32f, 32g, 32r and 32s |
| MSG-65 | After `hello`, an active page may send `{"onewanko":1,"type":"ask","id":1,"permission":"microphone"}`. | Tested | guest checks 9, 30 to 32, 32b, 32g to 32i, 32n and 32p |
| MSG-66 | Limit concurrent guest places and new reservations by source network address across all replicas. | Tested | guest checks 32o, `tests/crossing`. Behind a web server each visitor counts with their own address: `tests/online` |

## 10 Account messages

| Rule | What it says | State | Where, or what is missing |
|---|---|---|---|
| ACC-1 | Keys, signatures and fingerprints are made and written like this: | Tested | `tests/authority`: the examples of the protocol |
| ACC-2 | The identity of an account service is the permanent fingerprint of the four lines below. | Tested | `tests/authority` 40a to 66 |
| ACC-3 | A permission lets one operator run the service (IDN-34, IDN-41). | Tested | `tests/authority` 40a to 66 |
| ACC-4 | Start with the expected ACC-2 identity. | Tested | `tests/authority` 40a to 66 |
| ACC-5 | Verify the expected service identity and both signatures before any request to the address in a permission. | Tested | `tests/authority` 40a to 66 |
| ACC-6 | A one-time number works once and for 60 seconds. | Tested | `tests/accounts` 41 to 46 |
| ACC-7 | The app makes a device key for the account, and a separate key for each world (IDN-5). | Tested | `tests/accounts` 41 to 46 |
| ACC-8 | Retrying `/v1/create` with a fresh number and the same still-authorized device key gives the same account. | Tested | `tests/accounts` 41 to 46 |
| ACC-9 | The service confirms only when the device belongs to the account right now. | Tested | `tests/accounts` 41 to 46 |
| ACC-10 | `sub` is 32 random bytes as base64url, made the first time the player enters that world. | Tested | `tests/accounts` 41 to 46 |
| ACC-11 | The app asks for a confirmation only after the player has decided to enter that world. | Works | `app/web/crossing.js`: asks after the choice, and again at three quarters |
| ACC-12 | The message `passport` in file 09 has the field `permission`, as in ACC-3. | Tested | `tests/authority` 40a to 66 |
| ACC-13 | At the entrance and at every renewal, the world refuses when one of these fails, in this order: | Tested | `tests/crossing` 33 to 55 |
| ACC-14 | A world asks `/v1/removed?after=<number>` at the service once a minute. | Tested | `tests/crossing` 33 to 55 |
| ACC-15 | A world saves progress under `iss` and `sub` together, never under the key or the name (BRG-13). | Tested | `tests/crossing` 33 to 55 |
| ACC-16 | `page` is at the service's own address. | Tested | `tests/accounts` 48, `tests/browser` 3 and 6. `app/web/panel.js`: a picture opens it too |
| ACC-17 | The address of `page` gives no rights by itself. | Tested | `tests/accounts` 48 and "the code of a new device finds its page", `tests/browser` 3, 6 and 10a |
| ACC-18 | `code` is eight uppercase ASCII letters or digits displayed as two groups of four separated by a hyphen. | Tested | `tests/accounts` 48, `tests/browser` 3 and 6: the sentence, and no button before the player ticked that the codes are the same |
| ACC-19 | A job runs out after 10 minutes, except a pending recovery or a change awaiting backup. | Tested | `tests/accounts` 51 to 59 |
| ACC-20 | The app asks for news when it starts and once an hour, and shows it until the player has seen it. | Tested | `tests/browser` 8 |
| ACC-21 | With `recovery`, the app offers "This wasn't me". | Tested | `tests/browser` 8 |
| ACC-22 | The service keeps only: | Tested | `tests/accounts` 51 to 59. `tests/care`: the web server keeps no list of visits |
| ACC-23 | A passkey is scoped to its WebAuthn relying party ID. | Tested | `tests/accounts` 48, `tests/browser` 3 and 6 |
| ACC-24 | A world that takes accounts gives the right answer for every example in that file. | Tested | `tests/authority`: the examples of the protocol |
| ACC-25 | The operator keeps an encrypted continuity copy with the holder defined in IDN-28. | Tested | `tests/accounts` 51 to 59. The daily copy of the server has no private key in it: `tests/online` |
| ACC-26 | Use a versioned private export. | Tested | `tests/accounts` 51 to 59 |
| ACC-27 | Encrypt and authenticate exports in transit and at rest. | Tested | `tests/accounts` 51 to 59. Many players at once share a copy, and it still counts only when the holder has it |
| ACC-28 | Restore only for a verified successor under IDN-35 and ACC-4. | Tested | `tests/accounts` 51 to 59 |
| ACC-29 | Choose an account service explicitly. | Tested | `tests/authority` 40a to 66, `tests/browser` 6: a picture never chooses another service |
| ACC-30 | Check ACC-38 to ACC-40 before trusting an operator. | Tested | `tests/authority` 40a to 66 |
| ACC-31 | For a proven operator conflict stop account entry on that service (IDN-46). | Tested | `tests/authority` 40a to 66 |
| ACC-32 | Use UTF-8 JSON objects, unpadded base64url in ACC-1 and integer seconds. | Tested | `tests/authority`: the examples of the protocol |
| ACC-33 | Use independently generated 32-byte random values for `account`, challenge `number`, job `request`, `recovery` and … | Tested | `tests/accounts` 41 to 46 |
| ACC-34 | Accept a job result only for the requesting key and matching job. | Tested | `tests/accounts` 51 to 59 |
| ACC-35 | Account changes use the service's trusted site. | Tested | `tests/accounts` 51 to 59 |
| ACC-36 | Generate a printed recovery secret with at least 256 random bits on the player's device. | Tested | `tests/accounts` 51 to 59 |
| ACC-37 | To move recovery, start a `manage` job, verify the existing policy, confirm control with the new provider and present the old … | Tested | `tests/accounts` 51 to 59 |
| ACC-38 | Keep an ordered, public chain from generation zero, separate from the operator permission numbers. | Tested | `tests/authority` 40a to 66 |
| ACC-39 | Any two different current transfer holders can permanently stop one operator public key for their service. | Tested | `tests/authority` 40a to 66 |
| ACC-40 | Apps, account operators and worlds check all pinned sources on first use, at least every 15 minutes while active, including … | Tested | `tests/authority` 40a to 66 |

## 12 Lists

| Rule | What it says | State | Where, or what is missing |
|---|---|---|---|
| LST-1 | Public addresses use a canonical HTTPS origin as in file 09. | Tested | `tests/list` |
| LST-2 | `lists` is an optional array of at most 32 distinct list origins. | Tested | `tests/list` |
| LST-3 | Return 202 for a queued check, 200 for an existing submission, 400 for a bad address or message, 413 for excess bytes or 429 … | Tested | `tests/list` |
| LST-4 | Only the operator's isolated checker reads the submitted origin. | Tested | `tests/list` |
| LST-5 | For server fetches, permit public network destinations only. | Tested | `tests/list` |
| LST-6 | Revalidate before renewing a listing, at least daily. | Tested | `tests/list` |
| LST-7 | A subscription consists of a list origin and a trusted public signing key. | Tested | `tests/browser` 11 |
| LST-8 | Use ACC-1 for keys, signatures, times and fingerprints. | Tested | `tests/list` |
| LST-9 | The index has `key`, `text` and `signature`. | Tested | `tests/list` |
| LST-10 | The text is one object with `origin` equal to the chosen list, `number` starting at 1, `issued`, `expires` and `pages`, an … | Tested | `tests/list` |
| LST-11 | A page is an object with `worlds`, an array of 1-100 entries. | Tested | `tests/list` |
| LST-12 | Reject a malformed entry. | Works | `app/web/lists.js`: one card for each world, every list by name |
| LST-13 | A review claim is signed through the index and page hash. | Works | `app/web/panel.js`: "Not reviewed", "Visited by … on …", never "safe" |
| LST-14 | While browsing, the app never contacts a listed destination for its assets, analytics or covers. | Tested | `tests/browser` 1 |
| LST-15 | At selection compare the actual origin, identity shown, devices, audience and permissions with the preview. | Works | `app/web/main.js`: what the list says, and what is different now |
| LST-16 | Publish submission limits in the policy. | Tested | `tests/list` |
| LST-17 | An app that shows lists gives players a local name search and a choice of list. | Works | `app/web/lists.js`: one card for each world, every list by name |
