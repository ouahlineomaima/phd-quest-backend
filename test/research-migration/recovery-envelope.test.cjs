const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'),
  path = require('node:path');
const { randomUUID } = require('node:crypto');
const files = require('../../scripts/research-migration/private-files.cjs');
const {
  encrypt,
  decrypt,
  fileHash,
} = require('../../scripts/research-migration/recovery-envelope.cjs');
test('authenticated recovery envelope round trip, tamper detection and overwrite refusal', async (t) => {
  const root = files.privateDirectory(process.env.MIGRATION_EVIDENCE_DIR),
    prefix = randomUUID(),
    file = (suffix) => path.join(root, prefix + '-' + suffix),
    input = file('synthetic-input'),
    encrypted = file('synthetic-encrypted'),
    key = file('synthetic-key.private.ejson'),
    restored = file('synthetic-restored'),
    bad = file('synthetic-tampered'),
    partial = file('synthetic-partial');
  t.after(() => {
    for (const p of [input, encrypted, key, restored, bad, partial])
      if (fs.existsSync(p)) fs.unlinkSync(p);
  });
  fs.writeFileSync(input, Buffer.from('synthetic recovery contents\n'), {
    flag: 'wx',
    mode: 0o600,
  });
  const result = await encrypt(input, encrypted, key);
  assert.equal(result.algorithm, 'AES-256-GCM');
  assert.equal((await decrypt(encrypted, restored, key)).authenticated, true);
  assert.equal(await fileHash(input), await fileHash(restored));
  await assert.rejects(
    () => encrypt(input, encrypted, file('unused-key')),
    (e) => e.code === 'RECOVERY_OUTPUT_ALREADY_EXISTS',
  );
  const bytes = fs.readFileSync(encrypted);
  bytes[22] ^= 1;
  fs.writeFileSync(bad, bytes, { flag: 'wx', mode: 0o600 });
  await assert.rejects(() => decrypt(bad, partial, key));
  assert.equal(fs.existsSync(partial), false);
});
