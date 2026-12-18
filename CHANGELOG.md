# Versions

The version is in `package.json`. Every version that is published gets a tag of the same name, `v` and the number, and a release on GitHub with these notes.

- **Which one runs?** `npm run pack` puts the version that is committed now in `out/onewanko.tar.gz`. To pack an earlier one, give its tag: `npm run pack -- v0.1.0`.
- **Going back on a server:** `onewanko back` returns to the version before. To go further back, pack that tag and run `onewanko update` with it. Data and settings stay.
- **Numbers:** the last number goes up for a fix, the middle one for something new, the first one when something stops working the old way. Before 1.0, anything may still change.

## 0.1.0 · 17 December 2026

The first published version. It follows the protocol 1.0-rc.5.

- All the nodes of a network on one computer: the app, three sources and three key holders, the account service with its backup, two email senders, a list of worlds, your own page and the public page.
- Two worlds with bridges, and the parts to add your own world.
- The guide and the tools for putting the nodes on a server: one package, an update that goes back by itself when the new version doesn't run, copies and restoring.
- The council's voting tool: a key, a signature on a proposal, and a public page of the votes.
- The tests: `npm test`, `npm run test:browser`, the load test and the long run.
