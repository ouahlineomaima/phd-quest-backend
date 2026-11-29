const { performance } = require('node:perf_hooks');
const {
  PasswordService,
  HASH_OPTIONS,
} = require('../../dist-auth/modules/auth/business/services/password.service');
async function main() {
  const service = new PasswordService();
  await service.onModuleInit();
  const hashMs = [],
    verifyMs = [];
  for (let i = 0; i < 5; i++) {
    let start = performance.now();
    const hash = await service.hash('synthetic benchmark passphrase');
    hashMs.push(performance.now() - start);
    start = performance.now();
    if (!(await service.verify(hash, 'synthetic benchmark passphrase')))
      throw new Error('Verification failed');
    verifyMs.push(performance.now() - start);
  }
  const average = (values) => Math.round(values.reduce((a, b) => a + b, 0) / values.length);
  console.log(
    JSON.stringify(
      {
        node: process.versions.node,
        platform: process.platform,
        argon2: HASH_OPTIONS,
        samples: 5,
        hashMeanMs: average(hashMs),
        verifyMeanMs: average(verifyMs),
        hashRangeMs: hashMs.map(Math.round),
        verifyRangeMs: verifyMs.map(Math.round),
        maxActive: service.limit,
        maxQueued: service.queueLimit,
        argonMemoryMiBPerJob: 19,
        maxActiveArgonMemoryMiB: 38,
        rssMiB: Math.round(process.memoryUsage().rss / 1048576),
      },
      null,
      2,
    ),
  );
}
main().catch(() => {
  process.stderr.write('Synthetic benchmark failed.\n');
  process.exitCode = 1;
});
