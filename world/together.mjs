// Who flies where. Each page shows its ticket first, and then says where it is. Nobody learns a ticket or an address.

export class Sky {
  constructor(places) {
    this.places = places;
    this.players = new Map();
    this.count = 0;
    setInterval(() => this.tell(), 90).unref();
  }
  join(socket) {
    const me = { id: ++this.count, visit: null, place: null };
    const late = setTimeout(() => socket.close(), 5000);
    socket.on('error', () => {});
    socket.on('close', () => { clearTimeout(late); this.players.delete(socket); });
    socket.on('message', (data) => {
      let m;
      try { m = JSON.parse(data.toString()); } catch { return socket.close(); }
      if (!me.visit) {
        me.visit = typeof m?.ticket === 'string' ? this.places.byTicket(m.ticket) : null;
        if (!me.visit) return socket.close();
        clearTimeout(late);
        this.players.set(socket, me);
      } else if (Array.isArray(m) && m.length === 6 && m.every((v) => Number.isFinite(v) && Math.abs(v) < 5000)) me.place = m;
    });
  }
  tell() {
    for (const [socket, me] of this.players) if (!this.places.byTicket(me.visit.ticket)) { this.players.delete(socket); socket.close(); }
    // Written down once for each player, and not again for everybody who hears it.
    const all = [...this.players.values()].filter((p) => p.place && p.visit.arrived).map((p) => [p, JSON.stringify([p.id, p.visit.player.name, ...p.place])]);
    for (const [socket, me] of this.players) if (socket.readyState === 1 && socket.bufferedAmount < 1e5) socket.send(`[${all.filter(([p]) => p !== me).map(([, text]) => text).join()}]`);
  }
}
