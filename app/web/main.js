// What the player sees of the app, and the buttons.
import { Journey } from './crossing.js';
import { isOrigin, readAddress } from './world.js';
import { isSecret } from './strict.mjs';
import { LISTS, SERVICE, TEST } from './config.js';
import { Account } from './account.js';
import { Lists } from './lists.js';
import { Blocks, Panel, badges } from './panel.js';
import { clean, el } from './parts.js';
import { shelf } from './store.js';

const $ = (id) => document.getElementById(id);
const button = (what) => document.querySelector(`[data-do=${what}]`);
const params = new URLSearchParams(location.search);
const kept = await shelf('name');
$('player').value = params.get('name') ?? kept.get() ?? (TEST && !SERVICE ? 'Robin' : '');
$('player').onchange = () => kept.set($('player').value);
const blocks = new Blocks(await shelf('blocked'));
let account = null, lists = null, panel = null;
const changed = () => { panel?.draw(); if (lists) drawLists(); };

// --- questions ---

let question = null; // { answer, shownAt, pressedAt }
const view = {
  ask(q) {
    view.close();
    const { title, facts, note, yes, no } = wording(q);
    $('ask').textContent = title;
    $('facts').replaceChildren(...facts.flatMap(([a, b]) => [Object.assign(document.createElement('dt'), { textContent: a }), Object.assign(document.createElement('dd'), { textContent: b })]));
    $('note').textContent = note;
    button('yes').textContent = yes;
    button('no').textContent = no;
    $('as').hidden = !q.choice;
    for (const r of document.querySelectorAll('[name=as]')) r.checked = r.value === q.as;
    $('question').hidden = false;
    $('question').scrollTop = 0;
    $('question').focus();
    return new Promise((answer) => { question = { q, answer, shownAt: performance.now(), pressedAt: 0 }; });
  },
  close() { const q = question; question = null; $('question').hidden = true; q?.answer(false); },
  say(text, origin, fromWorld) {
    $('say').textContent = fromWorld ? `${origin} says: ${text}` : `${text} (${origin})`;
    $('say').hidden = false;
    clearTimeout(view.later);
    view.later = setTimeout(() => { $('say').hidden = true; }, 12000);
  },
  draw,
};

/** What the player's lists say. Without a list a world is simply not reviewed (WLD-17). */
const reviewed = (origin) => badges(lists?.claims(origin) ?? []).map((b) => b.text).join(' ');
/** Is the world different from what the list showed? (LST-15) */
function different(origin, d) {
  const e = lists?.claims(origin)[0]?.entry;
  if (!e) return '';
  const changes = [['name', 'its name'], ['age', 'who it is for'], ['permissions', 'what it may ask for']].filter(([k]) => JSON.stringify(e[k]) !== JSON.stringify(d[k])).map(([, t]) => t);
  return changes.length ? `Different from what your list showed: ${changes.join(', ')}. ` : '';
}

function wording(q) {
  if (q.kind === 'guest') return { title: `Go into ${clean(q.d.name)} as a guest?`, facts: [['Address', q.origin]], note: `${q.why} As a guest you start without your saved progress there, and this visit isn’t saved to your account.`, yes: 'Go in as a guest', no: 'Not now' };
  const known = q.kind === 'bridge' && lists?.claims(q.origin)[0]?.entry; // what a list that the player chose says (BRG-27)
  if (q.kind === 'bridge') return { title: `A ${q.link ? 'link' : 'bridge'} to ${known ? clean(known.name) : q.origin}`, facts: [['Address', q.origin], ...(q.from ? [[q.link ? 'The link says you come from' : 'Offered by', q.from]] : []), ...(known ? [['Your list says', clean(known.description ?? '') || 'Nothing more'], ['For', known.age]] : []), ['Reviewed', reviewed(q.origin)]], note: 'Nothing has been sent there yet.', yes: 'Look closer', no: q.link ? 'Not now' : 'Stay here' };
  if (q.kind === 'sure') return { title: `Can you see ${q.d.name}?`, facts: [['Address', q.origin]], note: 'This world doesn’t tell the app when it is ready.', yes: 'Yes, go in', no: 'No, go back' };
  if (q.kind === 'plain') return { title: `Open ${q.address}`, facts: [['Audience', 'Unknown'], ['Reviewed', 'Not reviewed']], note: 'A plain web page in a locked box. It gets no name. It sees your internet address, and it can contact other servers.', yes: 'Open', no: 'Not now' };
  const { d, origin } = q, facts = [['Address', origin], ['For', d.age], ['Reviewed', reviewed(origin)], ['May ask for', d.permissions.join(', ') || 'Nothing']];
  if (d.creator) facts.push(['Made by', d.creator + ' (not proven)']);
  if (d.players) facts.push(['Players', 'now' in d.players ? `${d.players.now} of ${d.players.max}` : `At most ${d.players.max}`]);
  return { title: `Enter ${clean(d.name)}?`, facts, note: `${different(origin, d)}${clean(d.description ?? '')} The world gets the name “${$('player').value || 'Guest'}” and sees your internet address. It runs in a locked box, and can contact other servers.`.trim(), yes: 'Cross the bridge', no: 'Not now' };
}

// A press that began in the game, or in the first half second, never says yes (SEC-9).
addEventListener('pointerdown', (e) => { if (question && e.target === button('yes')) question.pressedAt = performance.now(); }, true);
addEventListener('keydown', (e) => { if (question && e.target === button('yes') && !e.repeat) question.pressedAt = performance.now(); }, true);
button('yes').onclick = () => {
  const q = question;
  if (!q || !q.pressedAt || q.pressedAt < q.shownAt + 500) { if (q) q.pressedAt = 0; return; }
  question = null;
  $('question').hidden = true;
  q.answer(q.q.choice ? document.querySelector('[name=as]:checked').value : true);
};
button('no').onclick = () => view.close();
addEventListener('keydown', (e) => { if (e.key === 'Escape') view.close(); });

// --- the rest of the screen ---

if (SERVICE) account = await Account.open(SERVICE, { local: TEST, changed });
lists = await Lists.open(LISTS, { local: TEST, changed });
const me = { service: account, blocked: (o) => blocks.has(o), fits: (d) => !!account?.fits(d), proof: (o) => account.proof(o), stands: (p) => account.stands(p) };
const journey = new Journey(view, () => $('player').value, me);
panel = new Panel({ account, lists, blocks, changed, say(text) { $('say').textContent = text; $('say').hidden = false; clearTimeout(view.later); view.later = setTimeout(() => { $('say').hidden = true; }, 12000); } });
let before = '';

function draw(j) {
  const { state, here, next, lost, home } = j, body = document.body.dataset;
  body.state = state;
  body.world = here?.origin ?? '';
  body.home = home?.origin ?? '';
  const open = !!here && !lost && !next;
  const playing = state === 'in';
  const free = !next && (!here || lost); // the player has no world, and can choose one
  $('name').textContent = here ? clean(here.d.name) : 'Bridges';
  $('address').textContent = here?.origin ?? '';
  button('home').hidden = !home || here?.origin === home.origin && !lost;
  button('exit').hidden = !here && !next && !lost;
  button('about').hidden = !here || state !== 'in';
  if (state === 'lost' && before !== 'lost') panel?.close();
  $('loading').hidden = !next || !!lost;
  $('loading').classList.toggle('clear', !!next?.sure);
  $('start').hidden = !free && !lost;
  $('title').textContent = lost ? (home ? 'The connection is lost' : 'You couldn’t get in') : 'Where to?';
  $('why').replaceChildren(...(lost?.reasons ?? []).map(([origin, text]) => { const p = document.createElement('p'); p.dataset.say = ''; p.textContent = `${text} (${origin})`; return p; }));
  $('still').textContent = lost && next ? `${clean(next.d.name)} is ${next.loaded ? 'not answering yet' : 'still loading'}. You can wait, or choose something else.` : lost && here ? `Trying to get you back to ${clean(here.d.name)}…` : '';
  $('me').hidden = !!home;
  button('retry').hidden = !lost;
  $('doing').textContent = !next?.frame ? 'Asking for a place…' : next.loaded ? 'Almost there…' : 'The world is loading…';
  if (next) $('going').textContent = clean(next.d.name);
  // Games get no input unless the player is in them (MSG-48). The new one stays on screen, behind the layer.
  $('worlds').inert = !playing;
  here?.frame.show(open);
  if (before !== state && question === null && state !== 'in') (state === 'loading' ? $('loading') : $('start')).focus({ preventScroll: true });
  if (before !== state && state === 'in') here.frame.focus();
  before = state;
}
setInterval(() => { if (journey.next && $('worlds').contains(document.activeElement)) $('loading').focus(); }, 50);

const typed = () => readAddress($('field').value);
const wrong = () => { $('say').textContent = 'That is not an address the app can use.'; $('say').hidden = false; };
$('find').onsubmit = (e) => {
  e.preventDefault();
  const a = typed();
  if (!a) return wrong();
  if (a.link) { $('say').textContent = 'A world’s address has nothing after the name. To open exactly this page, choose “Open as a plain link”.'; $('say').hidden = false; return; }
  $('say').hidden = true;
  journey.go(a.origin);
};
button('plain').onclick = () => { const a = typed(); if (a) journey.goPlain(a.link ?? a.origin + '/'); else wrong(); };
button('retry').onclick = () => journey.again(journey.lost.origin);
button('home').onclick = () => journey.again(journey.home.origin);
button('cancel').onclick = () => journey.cancel();
button('exit').onclick = () => journey.exit();
button('about').onclick = () => panel.show('world', { origin: journey.here.origin, name: journey.here.d.name, leave: () => journey.exit() });
button('account').onclick = () => (panel.open?.what === 'me' ? panel.close() : panel.show('me'));
button('lists').onclick = () => panel.show('mine');
$('search').oninput = $('which').onchange = () => drawLists();
addEventListener('keydown', (e) => { if (e.key === 'Escape' && !question) panel.close(); });

/** The worlds of the player's lists. Their pictures come from the list, and no world hears about it (WLD-23). */
async function drawLists() {
  $('lists').hidden = !lists.subscriptions.length && TEST && !SERVICE;
  const chosen = $('which').value, options = lists.subscriptions.map((s) => el('option', { value: s.origin, textContent: s.name ?? new URL(s.origin).host, selected: s.origin === chosen }));
  $('which').replaceChildren(...(options.length > 1 ? [el('option', { value: '', textContent: 'All my lists' })] : []), ...options);
  $('which').hidden = options.length < 2;
  const found = lists.worlds($('search').value, $('which').value || null).filter((w) => !blocks.has(w.address));
  const cards = found.map((w) => {
    const e = w.entry, picture = el('span', { className: 'picture' }), marks = badges(w.claims);
    lists.picture(w).then((url) => { if (url) picture.style.backgroundImage = `url("${url}")`; });
    const card = el('button', { type: 'button', className: 'card', do: 'world', onclick: () => journey.go(w.address) }, picture,
      el('strong', { textContent: clean(e.name) }), el('span', { textContent: clean(e.description ?? '') }),
      el('span', { className: marks.some((m) => m.warn) ? 'small warn' : 'small', textContent: marks.map((m) => m.text).join(' ') }),
      el('span', { className: 'small', textContent: `For ${clean(e.age)}. From ${w.claims.map((c) => c.list.name ?? new URL(c.list.origin).host).join(' and ')}` }));
    card.dataset.origin = w.address;
    return card;
  });
  const now = cards.map((c) => c.dataset.origin + c.textContent).join('\n') + lists.all.covers;
  if (now !== drawLists.drawn) $('cards').replaceChildren(...cards); // the same cards stay where they are
  drawLists.drawn = now;
  $('few').textContent = cards.length ? '' : !lists.subscriptions.length ? 'You use no list. You can always type the address of a world.' : $('search').value ? 'No world with that name in your lists.' : 'Your lists show no worlds right now.';
}
/**
 * What came after the `#` of the app's address: `add` from the picture of a device that is in an account, or `to` (and perhaps `from`)
 * from a world that was opened outside the app. Both only ask the player something. Anything else is ignored.
 */
async function came() {
  const said = new URLSearchParams(location.hash.slice(1)), [add, to, from] = ['add', 'to', 'from'].map((k) => said.get(k));
  if (location.hash) history.replaceState(null, '', location.pathname + location.search);
  if (add && isSecret(add) && account) return panel.show('join', add);
  if (!isOrigin(to)) return;
  await Promise.race([lists.read, new Promise((ok) => setTimeout(ok, 3000))]); // what the player's lists say about this world belongs to the question (BRG-27)
  if (!['start', 'lost', 'in'].includes(journey.state)) return;
  $('field').value = to;
  journey.offered(to, { link: true, from: isOrigin(from) ? from : null });
}
addEventListener('hashchange', came);
draw(journey);
changed();
came();
