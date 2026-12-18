// Runs in the page right around the game. A game listens only to its parent, and the browser names the
// window whose script sends a message. So it has to be sent from here, not from the app's main page.
window.sendDown = (message, origin) => document.querySelector('iframe')?.contentWindow?.postMessage(message, origin);
