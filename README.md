# Onewanko nodes

The first nodes of the Onewanko network, for one computer. They follow [the protocol](https://github.com/onewanko/protocol), version 1.0-rc.5. Nothing here can be reached from another computer. [online/README.md](online/README.md) is the guide for putting them on a server.

## Start

```
npm install
npm start
```

Then open http://localhost:4700. Choose a world, or type an address. **Account** makes an account, so that worlds remember you.

The first start makes all keys in `data/`. That folder is private and is never put in Git. Without it every account is gone, so keep a copy when that matters.

## See what is going on

http://localhost:4709 shows which nodes run, how many players are in each game now and over the last 30 days, new accounts, and letters to you. Add any game on this computer by its address. The page counts players. It never says who was where, and other websites can't read it.

## The page for everyone

http://localhost:4710 shows which worlds are open and whether everything works, for each of the last 90 days. It is made to be public. It runs on its own, without keys, and only gets numbers of worlds that asked to be on the list. Other websites can read the same numbers at `/status.json`.

## What runs

Every node is a program of its own, with its own folder and its own key.

| Address | Node | What it does |
|---|---|---|
| localhost:4700 | `app` | What the player sees. It crosses between worlds and keeps the player's keys |
| localhost:4701 to 4703 | `authority` | Three sources that publish who may run the account service |
| | `authority/seat.mjs` | Three key holders. Two of them renew that permission, each time for 14 days |
| localhost:4704 | `accounts` | The account service, and its website for passkeys and codes |
| localhost:4705 | `backup` | Keeps an encrypted copy of the accounts |
| localhost:4706, 4708 | `mail` | Two senders of email codes. They send nothing: the mail is on their own page |
| localhost:4707 | `list` | A list of worlds |
| localhost:4709 | `overview` | Your own page about all of this |
| localhost:4710 | `network` | The public page about worlds and uptime |
| 127.0.0.1:4711, 4712 | `world` | Two worlds, with bridges to each other and to the worlds in `world/neighbours.json` |

The asset library is the tenth kind of node. It has its own repository and runs by itself. `council` checks releases of the protocol and runs when somebody needs it. `node council/vote.mjs` is the voting tool for the council: it makes a voting key, shows a proposal in plain words and signs it on your own computer, in the terminal or in a page that only this computer can open. `publish` makes the public page of the votes, where every visitor's browser checks every signature itself.

## Your own world

Copy `world/plain`, change its page, and start it while the network runs:

```
npm run world -- ../my-world 4720 "My World" "What it is, in one sentence"
```

It asks for a place on the list and then shows in the app. `world/visit.js` does the talking with the app: the game gives it `enter`, `leave` and `save`.

## Is every rule on?

[RULES.md](RULES.md) has all 343 rules, and says for each one where it works, how it is tested or what is missing.

```
npm test                 the nodes, without a browser
npm run test:browser     a whole network and a hidden browser, from a new account to getting it back
npm run load             how many players fit: 50, 200, 500 and 1000 arrive, and a table tells how fast everything stays
npm run soak             players come and go for a week, and it tells which part uses more and more memory
```

The guest checks of chapter 09 are a separate test kit, not public yet. With it next to this folder:

```
node run.mjs --app ../nodes --a ../nodes --at-once 3
```

Two test files use the examples of the protocol. Put the protocol folder next to this one, or set `PROTOCOL` to it; without them those tests are skipped.

## When a part falls over

It starts again by itself, with a longer wait each time, and the others go on. A part that says nothing for a minute is started again too. Your own page shows it under "Needs your attention". On a server it can also send an alert.

Every part writes its file in one step and waits until it is really on the disk. When the disk is full, changes are refused and nothing is lost.

## This is a private test

One person runs the service, its backup, its three sources and its three key holders. The protocol allows that for a test with accounts that nobody minds losing (IDN-47), and the app says so. Before other people use it:

- Every public node needs its own https address (WLD-7). `online` has everything for that.
- The backup, the three sources and the three holders have to go to independent people (IDN-28, IDN-37, ACC-4).
- Real email has to be sent. The part for that is ready (`mail/smtp.mjs`), and needs an email provider.
- Somebody else has to look at the app and the sign-in (SEC-26).

## Versions

This is version 0.1.0. [CHANGELOG.md](CHANGELOG.md) says what each version brings, and how to go back to an earlier one.

## Licence

The code is offered under the [Apache License 2.0](LICENSE). See also [NOTICE](NOTICE). The protocol itself is published separately under CC BY 4.0, at https://github.com/onewanko/protocol.
