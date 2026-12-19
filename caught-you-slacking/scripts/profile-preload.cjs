'use strict';
// Registered on disposable sessions only, before the application preload.
require('electron').ipcRenderer.send('profile:preload', performance.now());
