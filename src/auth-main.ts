import 'reflect-metadata';
import { existsSync } from 'node:fs';
import { validateAuthEnvironment } from './auth/auth-settings';
async function bootstrap() {
  const options = validateAuthEnvironment(process.env);
  const { createAuthApplication } = await import('./auth/auth-application');
  const app = await createAuthApplication(process.env);
  app.enableShutdownHooks();
  await app.listen(
    options.port,
    options.mode === 'auth-production' || existsSync('/.dockerenv') ? '0.0.0.0' : '127.0.0.1',
  );
}
void bootstrap().catch(() => {
  process.stderr.write('Authentication startup refused. Check isolated runtime configuration.\n');
  process.exitCode = 1;
});
