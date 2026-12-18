// Writes the settings of the web server (Caddy) from online.json: node online/caddy.mjs <file>
// Caddy stands in front of every part. It gets the certificates itself and renews them, and passes visitors on to the doors on this
// same computer. The parts send their own strict rules for pages. Here is only what has to be the same everywhere.
import { mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DOORS, ONLINE, runs } from '../setup.mjs';

/** How much somebody may send to a part, at most. The parts have their own, smaller limits for each question. */
const MOST = { accounts: '64KB', list: '16KB', app: '1KB', network: '1KB', source: '64KB', world: '256KB', backup: '64MB', mail: '16KB' };

/** One address. `pack`: make pages smaller on the way. Not for the account service: the length of a packed page can betray a secret in it. */
function site(address, port, { most, pack = true, quiet = true } = {}) {
  return `${new URL(address).host} {
	import every${quiet ? '\n\timport quiet' : ''}${pack ? '\n\tencode zstd gzip' : ''}
	request_body {
		max_size ${most}
	}
	reverse_proxy 127.0.0.1:${port} {
		transport http {
			# Shorter than the 75 seconds of the parts, so that a connection is never used just when the other side closes it.
			keepalive 30s
			dial_timeout 5s
			response_header_timeout 60s
		}
	}
	handle_errors 502 503 504 {
		import every
		header Content-Type "text/plain; charset=utf-8"
		header Cache-Control no-store
		header Retry-After 10
		respond "This part of the network is just starting again. Try once more in a moment." {err.status_code}
	}
}
`;
}

export function caddyfile(s = ONLINE, doors = DOORS, docs = '/srv/docs') {
  // The account service talks to its backup and to the mail part. When they are on this same server nobody else needs those doors.
  const together = runs('accounts'), open = doors.filter(([id]) => runs(id) && !(together && (id === 'backup' || id.startsWith('mail'))));
  return `# Made by online/caddy.mjs from online.json. Don't change it here: it is made again at every start.
{
	admin off
	persist_config off${s.certificates ? `\n\temail ${s.certificates}` : ''}
	grace_period 10s
	servers {
		max_header_size 16KB
		timeouts {
			read_header 10s
			read_body 30s
			idle 2m
		}
	}
	# There is no list of visits anywhere (ACC-22, MSG-8). Only errors are written down, without who, what and where from.
	log default {
		level WARN
		format filter {
			wrap json
			fields {
				request>remote_ip delete
				request>remote_port delete
				request>client_ip delete
				request>uri delete
				request>headers delete
				resp_headers delete
			}
		}
	}
}

(every) {
	header {
		>Strict-Transport-Security "max-age=31536000"
		?X-Content-Type-Options nosniff
		-Server
		-Via
	}
}
# Not for worlds: a game may ask for a microphone or full screen, and the app decides about that.
(quiet) {
	header ?Permissions-Policy "camera=(), microphone=(), geolocation=(), payment=(), usb=()"
}

${open.map(([id, address, port]) => { const kind = id.replace(/-\d$/, ''); return site(address, port, { most: MOST[kind], pack: !['accounts', 'backup', 'mail'].includes(kind), quiet: kind !== 'world' }); }).join('\n')}${s.docs && runs('network') ? `
${new URL(s.docs).host} {
	import every
	import quiet
	encode zstd gzip
	header {
		Content-Security-Policy "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
		Referrer-Policy no-referrer
		Cache-Control "public, max-age=600"
	}
	root * ${docs}
	file_server
	handle_errors 404 {
		import every
		rewrite /404.html
		file_server
	}
}
` : ''}${s.game?.port ? `
# The game beside the nodes. A player may bring an avatar of at most 25 MB. Its normal address can't be put in a frame, so it has no bridges. The visitors' address can, and has no page for the people who run it.
${site(s.game.address, s.game.port, { most: '26MB', quiet: false })}
${site(s.game.visitors, s.game.visitorsPort ?? s.game.port + 1, { most: '26MB', quiet: false })}` : ''}`;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!ONLINE) { console.error('There is no online.json yet. Copy online.example.json and change it.'); process.exit(1); }
  const to = process.argv[2], text = caddyfile();
  if (!to) process.stdout.write(text);
  else { mkdirSync(dirname(resolve(to)), { recursive: true }); writeFileSync(to + '.new', text); renameSync(to + '.new', to); console.log('The settings are right. The web server knows its addresses now.'); }
}
