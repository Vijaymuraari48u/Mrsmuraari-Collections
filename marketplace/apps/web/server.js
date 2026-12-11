// Production entry file for hosts that start an app with `node <file>` (Hostinger Node.js apps).
// It runs the already-built Next.js app (`npm run build:web`) on the port the host gives in PORT.
// Locally, `npm start -w apps/web` does the same on port 3000.
const http = require('node:http');
const next = require('next');

process.env.NODE_ENV = process.env.NODE_ENV || 'production';
const port = Number(process.env.PORT) || 3000;
const host = process.env.HOST || undefined; // undefined = every interface, so the host's proxy can reach it

const app = next({ dev: false, dir: __dirname });
const handle = app.getRequestHandler();

app
  .prepare()
  .then(() => {
    http.createServer((req, res) => handle(req, res)).listen(port, host, () => {
      console.log(`Web app listening on ${host || '*'}:${port} (env=${process.env.NODE_ENV})`);
    });
  })
  .catch((err) => {
    console.error('Web app failed to start:', err);
    process.exit(1);
  });
