import { createApp } from './http/app.mjs';
const server = await createApp();
server.listen(
  Number(process.env.PORT || 8868),
  process.env.HOST || '0.0.0.0',
  () => console.log(`Folio listening on ${server.address().port}`),
);
for (const signal of ['SIGTERM', 'SIGINT'])
  process.on(signal, () => server.close(() => process.exit(0)));
