// Loaded before every node by start.mjs. Every 5 seconds the node says that it is alive, and how much memory and time it used.
const say = () => { if (!process.connected) return; const { rss, heapUsed } = process.memoryUsage(), { user, system } = process.cpuUsage(); process.send({ pulse: { rss, heap: heapUsed, cpu: (user + system) / 1e6 } }, () => {}); };
if (process.connected) { say(); setInterval(say, 5000).unref(); }
