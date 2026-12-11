// Production entry file for hosts that start an app with `node <file>` (Hostinger Node.js apps).
// NODE_ENV is set here, not in the host's settings: there it would also apply to `npm install`,
// which then skips the build tools (nest, prisma, typescript) and the build fails.
// It runs the already-built API (`npm run build:api`) on the port the host gives in PORT.
process.env.NODE_ENV = process.env.NODE_ENV || 'production';
process.env.HOST = process.env.HOST || '0.0.0.0'; // every interface, so the host's proxy can reach it

require('./dist/main.js');
