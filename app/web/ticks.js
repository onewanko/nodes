// Runs beside the page. A browser slows down timers of a page in the background, but not these (MSG-17).
setInterval(() => postMessage(0), 50);
