// PM2 process file for the STAGING server (Linux VPS). Keeps the API and the web app running and restarts them
// after a crash or reboot. Usage, from the marketplace folder on the server:
//   pm2 start infra/pm2/ecosystem.config.cjs && pm2 save && pm2 startup
// Settings come from apps/api/.env and apps/web/.env.production.local (copied from the .env.staging.example files).
module.exports = {
  apps: [
    {
      name: 'mm-api',
      cwd: './apps/api',
      script: 'dist/main.js',
      instances: 1,
      max_memory_restart: '700M',
      env: { NODE_ENV: 'production' },
    },
    {
      name: 'mm-web',
      cwd: './apps/web',
      script: '../../node_modules/next/dist/bin/next',
      args: 'start -p 3000 -H 127.0.0.1',
      instances: 1,
      max_memory_restart: '900M',
      env: { NODE_ENV: 'production' },
    },
    // Only with Redis (REDIS_URL set): run the API with JOBS_MODE=producer and uncomment this worker.
    // { name: 'mm-worker', cwd: './apps/api', script: 'dist/worker.js', env: { NODE_ENV: 'production' } },
  ],
};
