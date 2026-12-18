# Putting the network online

For whoever runs these nodes on a server. You type a few commands and copy a few files. Nothing here happens by itself: nothing is online until you do steps 1 to 6.

The words `server` and `example.com` stand for your own server and your own domains everywhere.

## What you need

| What | Which |
|---|---|
| One server | Linux (Ubuntu LTS), 2 processor cores, 4 GB memory, 40 GB disk. With 4 cores and 8 GB it also takes a busy evening. An ARM processor works too |
| Two domains | One for yourself (`example.com`), one only for worlds (`example.net`) |
| Email, later | An email provider for small numbers of letters (SMTP) |

An extra backup of the whole server by the provider is not needed beside the copies below.

**Why two domains?** Games are made by others. A browser keeps two different domains far more apart than two names within one domain, so the app and the worlds may not share one (SEC-33). Your own worlds may share the second domain. A world of somebody else gets a domain of its own.

Choose the name of the account website well (`accounts.example.com`). Passkeys belong to that name for ever (ACC-23). Another name later means that every passkey is lost.

## What may live on one server

| Part | At the start | Before everybody may come |
|---|---|---|
| App, public page, documentation, list, own worlds, account service | One server. Each has its own address, which is the rule (WLD-8, ACC-16) | The same |
| The three sources | One server, with three addresses (IDN-47) | Three servers at different companies (ACC-4, ACC-29) |
| The backup of the accounts | The same server, if you say so to your players (IDN-47) | **Another organisation** that can open it when you are gone (IDN-28) |
| The three key holders | The same server, if you say so (IDN-47) | **Three different people**, none of whom can do it alone, each with a successor (IDN-34, IDN-37, IDN-48) |

So with one server this is **a test for accounts that people can lose**, and the account website says exactly that to every player. It is not yet a service for everybody. That step needs people, and one more small program: a key holder for one person, who says yes on their own computer. Now the three run together in one program, because they have to renew the permission every week.

When that day comes, start with an empty data folder. Keys that were ever together on one server can't be made apart again (IDN-48).

## Step 1. At home: the recovery key

In the folder `nodes`:

```
node online/backup.mjs key my.recovery.json
```

This file opens the copies of your server. Keep it in two safe places, for example on a USB stick in a drawer and in your password manager. **Never put it on the server.** The line that it shows is not secret and goes into the settings in step 5.

## Step 2. At home: one file with everything

```
npm run pack
```

It makes `out/onewanko.tar.gz`, with only what is committed in Git, so never your test accounts or keys. Change `site`, `app` and `contact` in `docs/settings.mjs` first and run `npm run build` in `docs`, because the documentation goes along too.

## Step 3. The server

Order it with Ubuntu LTS, and choose to log in with a key (the provider explains how). Then:

```
ssh root@server
apt update && apt install -y docker.io docker-compose-v2 docker-buildx ufw unattended-upgrades
ufw allow OpenSSH && ufw allow 80,443/tcp && ufw allow 443/udp && ufw enable
timedatectl
```

The last one has to say `System clock synchronized: yes`. Choose at your provider that the server restarts by itself after a failure.

## Step 4. The addresses

At the company where you bought the domains, make an `A` record to the number of your server for each of these names (and an `AAAA` record when it also has an IPv6 number):

- first domain: `app`, `network`, `docs`, `accounts`, `source-1`, `source-2`, `source-3`, `list`
- second domain: one for each world, such as `meadow` and `sea`

It can take an hour before they work everywhere. `backup` and `mail` need no record while they are on the same server: only the account service talks to them.

## Step 5. Bring it there and fill in the settings

At home: `scp out/onewanko.tar.gz root@server:`. Then on the server:

```
tar -xzf onewanko.tar.gz
bash onewanko/code/online/onewanko.sh first onewanko.tar.gz
rm -r onewanko
nano /srv/onewanko/settings/online.json
```

| In the settings | What it is |
|---|---|
| `runBy` | Who runs this. Visitors can read it, so a name of a club or a nickname is fine |
| `app`, `network`, `docs`, `accounts`, `sources`, `list`, `backup`, `mail` | The addresses from step 4 |
| `worlds` | At most 8. `page` is the folder of the game: one in `world`, or one in `/srv/onewanko/settings/worlds`. `max` is how many players fit |
| `bridges` | Worlds of others that yours have a bridge to: `[{ "to": "https://…", "name": "…", "color": "#8fe0b0" }]` |
| `backups` | `hour` of the daily copy (in UTC), and `key`: the line from step 1 |
| `email`, `alerts` | Off. See below |
| `note` | Other words for the warning on the account website. Leave it away, and it says honestly that this is a test by one person |

`"perAddress"` in a world is how many guests may come from one address, a third of `max` when you leave it away. Keep the settings only on the server. With a file `online/online.json` at home, the network on your own computer would think that it is online.

## Step 6. Start and look

```
onewanko start
onewanko check
```

It gets its certificates itself, which takes a minute the first time. `check` tells in plain words what is right, also seen from outside. It starts by itself after a restart of the server, and a part that falls over comes back within seconds.

Then do this **once**, and take the four files home:

```
onewanko keys
```
```
scp -r root@server:/srv/onewanko/copies/keys .
```

Bring them to four different places. Never keep two of the holder files together (IDN-34). Can other people each keep one? Let each of them make a key as in step 1, put the three lines in the settings as `"backups": { "holders": ["…", "…", "…"] }`, and do `onewanko keys` after that. Then only they can open their own.

**Your own page** (who plays where, letters, what is wrong) is not on the internet. Open a tunnel at home, leave it open, and go to `http://localhost:4709`:

```
ssh -L 4709:localhost:4709 root@server
```

## Every day, by itself

- **Copies.** Encrypted, at the hour you chose. It keeps 7 days, 4 weeks and 6 months. A copy on the same server doesn't help when the server is gone, so bring them home every week: `scp "root@server:/srv/onewanko/copies/*.copy" .`
- **Alerts.** When a part is down for 2 minutes or keeps falling over, the disk is nearly full, a copy failed or is too old, a certificate ends soon, an address can't be reached, the clock is wrong, the permission of the account service isn't renewed, or there is a letter for you. Never with a name or what was written.

To get them in a chat program (Slack, Discord, Mattermost): make a webhook there, put `{ "webhook": "https://…" }` in `/srv/onewanko/settings/secrets/alerts.json`, set `"webhook": true` under `alerts`, and start again. By email: switch on email first, and fill in `"email"` under `alerts`.

When the whole server is gone, it can't send anything. Let a free uptime service look at `https://network.example.com/status.json` too.

## Email

Without it players have passkeys and printed keys, and the account website doesn't offer email. To switch it on, put what your email provider gave you in `/srv/onewanko/settings/secrets/mail.json`:

```
{ "host": "smtp.example.com", "port": 465, "user": "…", "password": "…", "from": "accounts@example.com" }
```

Set `"email": true`, and start again. Follow your provider's steps for SPF, DKIM and DMARC, or the codes end up in spam. Try it with your own address before you tell anybody.

## A new version, and back

At home `npm run pack` and `scp out/onewanko.tar.gz root@server:`, then on the server:

```
onewanko update onewanko.tar.gz
```

It makes a copy first, builds the new version while the old one runs, and changes over in a few seconds. Players come back by themselves. When the new version doesn't run well it goes back by itself. You can also do that later: `onewanko back`. Your data and settings stay in both directions.

The server itself installs security updates every night. Restart it once a month (`reboot`), and get the newest web server with `docker pull caddy:2.11-alpine` and `onewanko start`.

## When everything is lost

On the same or a new server (steps 3 to 5, with the **same** addresses in the settings), bring the newest copy, the four files with keys and your recovery key there, and type:

```
onewanko restore my.recovery.json onewanko-….copy keys-service.copy keys-holder-1.copy keys-holder-2.copy keys-holder-3.copy
```

It checks everything before it changes anything, keeps the data from before beside it, and removes the recovery key from its own folder again. Remove the one you brought too. Know this:

- What happened after the copy is gone: newer accounts, devices that were added, and devices that were *removed* are back. Every player gets a message to look at their devices.
- Did the old server go on for days after that copy? Then it may have made a newer permission that isn't in it, and two different ones stop all account play (IDN-36). The command tells the date from which that is possible. Use a newer copy, or ask for help first.
- Never let the old and the new server run at the same time.

Try it once before you need it: `node online/backup.mjs check <copy> <recovery key>` at home tells whether a copy is whole.

## A game of your own beside it

A game that follows the protocol is a program of its own, and gets **two addresses**:

| Address | For whom | |
|---|---|---|
| `play.example.com`, first domain | Everybody who plays the game directly | Can't be shown inside another page, so no bridge leads here. Only here can the game have a page for the people who run it |
| `game.example.net`, second domain | Visitors who come over a bridge | The app has to show it, so it may have no such ban, and no page for the people who run it at all |

If the game comes with its own guide for a server, follow that one after step 6. At the end you fill in `"game": { "address": "…", "visitors": "…", "port": 5280, "visitorsPort": 5281 }` here, and the web server opens both addresses. Without `port` it leaves them closed. A page of the game for the people who run it belongs on neither of them: like your own page here, it needs a tunnel.

To give players a bridge to it, put `{ "to": "https://game.example.net", "name": "My game", "color": "#2f7fe0" }` in `bridges`.

## How many players fit

Measured with `npm run load`. The players ran on the same computer, and its processor is faster than that of a cheap server: count on half.

17 December 2026, 18 cores, 8 worlds, 25 new players each second. Times in milliseconds: usual / 95 of 100 are faster / slowest.

| Players at once | New account | Entering with an account | News of the others every | Account service | Busiest world | Memory, all parts | Traffic out | Went wrong |
|---|---|---|---|---|---|---|---|---|
| 50 | 18 / 37 / 67 | 7 / 12 / 17 | 95 | 8% of a core | 4% of a core | 1.1 GB | 0.1 MB/s | 0 |
| 200 | 31 / 64 / 86 | 6 / 8 / 12 | 96 | 16% | 3% | 1.0 GB | 2 MB/s | 0 |
| 500 | 56 / 94 / 120 | 6 / 10 / 19 | 95 | 26% | 7% | 1.1 GB | 14 MB/s | 0 |
| 1000 | 94 / 146 / 226 | 8 / 15 / 31 | 93 | 32% | 12% | 1.1 GB | 59 MB/s | 0 |


- **Memory**: all parts together start with about 50 MB each, so around 0.8 GB with two worlds.
- **Worlds**: everybody hears everybody else there, so twice as many players in one world is four times the work and four times the traffic. Keep `max` at 50, and rather open a second world.
- **Traffic** is the first thing to look at, before the processor. The last line is 125 players in each world: more than many servers can send, and a month of it would cost extra. 50 in a world needs about 1 MB a second.
- **Accounts**: every change sends a copy of all accounts to the backup. That takes 0.1 second with 1000 accounts, 0.3 with 3000 and 1 second with 10,000. It stays correct, but beyond about 10,000 accounts it needs another way of copying.

`npm run soak -- --hours 168` lets players come and go for a week, and tells how the memory of each part grows.

## A second server

Begin with everything on one server. To give, for example, the backup to somebody else: stop the network, and bring `network.json` and the folder `backup` from the data folder to the other server (remove that folder on yours). Use the same settings on both, with `"here": ["backup", "overview"]` there (so that server has alerts too), and on yours a list of all the other parts: `"here": ["app", "network", "accounts", "source-1", "source-2", "source-3", "holders", "list", "overview", "world-1", "world-2"]`. `backup.example.com` then needs an `A` record to the other server.

## Without containers

For somebody who knows Linux: install Node 26 and Caddy, make the users `onewanko` and `caddy`, put the code in `/srv/onewanko/code` (`npm ci --omit=dev`) and copy the two files from `online/systemd` to `/etc/systemd/system`. Both ways use the same folders and settings.

## Before the first visitor

- [ ] `onewanko check` says that everything runs, also from outside
- [ ] Your phone, not on your own wifi: open the app, make an account, cross a bridge and back
- [ ] The account website shows the warning that this is a test, and your real `runBy` is on the rules of the list
- [ ] The recovery key is in two places, and not on the server
- [ ] The four files with keys are in four places, and not on the server any more: `rm -r /srv/onewanko/copies/keys`
- [ ] A copy from the server opens at home with `check`
- [ ] You have restored once on a second, cheap server, and removed that server again
- [ ] An alert reaches you: `docker stop onewanko-web-1`, wait 5 minutes, `docker start onewanko-web-1`
- [ ] Restart the server: everything is back within two minutes
- [ ] You know who reads letters about security, and that they are answered within 3 days (SEC-25)
- [ ] The documentation has a contact address, and no line that says it is a preview
- [ ] Somebody else than the makers looked at the security (SEC-26). Before that it stays a test for people you know
- [ ] You asked somebody who knows about privacy and age rules in your country what you have to tell visitors

## What was tested, and what only shows on a real server

Tested on Linux (on an ARM processor) with the real Docker and the real Caddy: installing, starting, every address, copies, a part and the whole container falling over, an update, going back, a broken version that goes back by itself, a mistake in the settings, and restoring. A browser also went through the front door into two games.

Not tested: real certificates, the systemd files, a real email provider, a restart of the whole machine, and the time until a name works everywhere. Do step 6 first with one friend, not with everybody.
