// test/port_holder.js — a throwaway listener used by harness_reaper to prove the
// reaper targets the right process. Not part of the app.
// Run: node test/port_holder.js <port>
const net = require('net');
const port = Number(process.argv[2] || 0);

const srv = net.createServer((s) => s.end());
srv.listen(port, '127.0.0.1', () => {
  // Printed once so the test can wait for readiness instead of sleeping.
  console.log('HOLDING ' + port + ' pid ' + process.pid);
});
setInterval(() => {}, 1000);
