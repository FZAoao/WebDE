import filesApp from './files.js';
import terminalApp from './terminal.js';
import monitorApp from './monitor.js';
import editorApp from './editor.js';
import serverApp from './server.js';
import settingsApp from './settings.js';

export const APP_LIST = [
  filesApp,
  terminalApp,
  monitorApp,
  editorApp,
  serverApp,
  settingsApp,
];

export const APPS = Object.fromEntries(APP_LIST.map((app) => [app.id, app]));
