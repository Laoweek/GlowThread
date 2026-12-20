// Runs inside the Playwright Linux image (browsers.mjs, a browser with `image`), started by
// run.mjs: serves that image's browser to run.mjs on the host, and makes the dev wiki reachable
// at the address the tests use (localhost:8151 is Apache in the `mediawiki` Compose service).
// CommonJS and old syntax, for the Node.js the image ships.
//   node linux-server.cjs <playwright-core package> <engine> <executable> <port>
const net = require('net');

const [pkg, engine, executablePath, port] = process.argv.slice(2);

net
  .createServer((client) => {
    const wiki = net.connect(80, 'mediawiki');
    client.pipe(wiki).pipe(client);
    client.on('error', () => wiki.destroy());
    wiki.on('error', () => client.destroy());
  })
  .listen(8151, '127.0.0.1');

require(pkg)[engine]
  .launchServer({ executablePath, port: Number(port), wsPath: '/' + engine })
  .then((server) => console.log('ready ' + server.wsEndpoint()));
