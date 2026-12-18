// The nodes that start.mjs runs here, in plain words. `id` is the name that the starter gives them.
import { ADDRESS, ONLINE, runs } from '../setup.mjs';
const mail = ONLINE ? [[ONLINE.mail.name, 'Sends the email codes']] : [['Test mailbox', 'Shows the email codes. Nothing is really sent'], ['Second test mailbox', 'Players can move their email check here']];
export const PARTS = [
  { id: 'app', name: 'The app', what: 'Where players choose a world and cross bridges', link: ADDRESS.app },
  { id: 'accounts', name: 'Account service', what: 'Knows which devices belong to which account' },
  { id: 'backup', name: 'Backup', what: 'Keeps an encrypted copy of the accounts' },
  { id: 'list', name: 'World list', what: 'Shows worlds to the app', link: ADDRESS.list + '/rules' },
  ...mail.map(([name, what], i) => ({ id: `mail-${i + 1}`, name, what, ...(ONLINE ? {} : { link: ADDRESS.mail[i] }) })),
  { id: 'network', name: 'Public page', what: 'Shows everyone which worlds are open', link: ADDRESS.network },
  { id: 'holders', name: 'Key holders', what: 'Renew the permission of the account service' },
  ...[1, 2, 3].map((n) => ({ id: 'source-' + n, name: `Source ${n} of 3`, what: 'Says who may run the account service' })),
  ...(ONLINE?.worlds ?? [{ name: 'Lantern Meadow' }, { name: 'Cloud Sea' }]).map((w, i) => ({ id: `world-${i + 1}`, name: w.name, what: 'A world' })),
].filter((p) => runs(p.id));
