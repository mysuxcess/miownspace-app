const { app } = require('electron');
app.whenReady().then(() => { console.log('ELECTRON_OK'); app.exit(0); });
setTimeout(() => { console.log('ELECTRON_TIMEOUT'); app.exit(0); }, 8000);
