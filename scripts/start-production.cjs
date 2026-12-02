const { assertRuntime } = require('./runtime.cjs');

function productionEnvironment(env) {
  if (env.APP_RUNTIME_MODE !== 'auth-production' || env.NODE_ENV !== 'production')
    throw new Error('Explicit production runtime required.');
  return require('../dist-auth/auth/auth-settings').validateAuthEnvironment(env);
}
function main(args = process.argv.slice(2)) {
  assertRuntime();
  if (args.length && (args.length !== 1 || args[0] !== '--check'))
    throw new Error('Invalid startup arguments.');
  productionEnvironment(process.env);
  if (args[0] === '--check') {
    process.stdout.write('{"configurationValid":true,"applicationStarted":false}\n');
    return;
  }
  // Hosting injects secrets. Never load the ignored local .env.auth here.
  require('../dist-auth/auth-main');
}
if (require.main === module) {
  try {
    main();
  } catch {
    process.stderr.write('Production startup refused. Check explicit hosting configuration.\n');
    process.exitCode = 1;
  }
}
module.exports = { productionEnvironment };
