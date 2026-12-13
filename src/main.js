import { App } from './app.js';
import { UI } from './ui.js';
import { Library } from './storage.js';

function start() {
  const app = new App(document.getElementById('view'));
  const lib = new Library();
  const ui = new UI(app, lib);
  window.__dm = { app, ui, lib };
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
else start();
