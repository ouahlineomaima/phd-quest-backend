const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { pipeline } = require('node:stream/promises');
const { requireThat } = require('./common.cjs');
const files = require('./private-files.cjs');
const MAGIC = Buffer.from('PHDQREC1');
async function fileHash(file) {
  const digest = crypto.createHash('sha256');
  for await (const chunk of fs.createReadStream(file)) digest.update(chunk);
  return digest.digest('hex');
}
async function encrypt(input, output, keyFile) {
  files.privateDirectory(path.dirname(fs.realpathSync(input)));
  files.privateDirectory(path.dirname(path.resolve(keyFile)));
  requireThat(!fs.existsSync(output) && !fs.existsSync(keyFile), 'RECOVERY_OUTPUT_ALREADY_EXISTS');
  const key = crypto.randomBytes(32),
    iv = crypto.randomBytes(12),
    header = Buffer.concat([MAGIC, iv]);
  const plainHash = await fileHash(input);
  files.write(keyFile, {
    format: 'phd-quest-recovery-key-v1',
    keyBase64: key.toString('base64'),
    plaintextSHA256: plainHash,
  });
  try {
    fs.writeFileSync(output, header, { flag: 'wx', mode: 0o600 });
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    cipher.setAAD(header);
    await pipeline(
      fs.createReadStream(input),
      cipher,
      fs.createWriteStream(output, { flags: 'a', mode: 0o600 }),
    );
    fs.appendFileSync(output, cipher.getAuthTag());
    return {
      format: 'PHDQREC1',
      algorithm: 'AES-256-GCM',
      ciphertextSHA256: await fileHash(output),
      plaintextSHA256: plainHash,
      bytes: fs.statSync(output).size,
    };
  } catch (error) {
    if (fs.existsSync(output)) fs.unlinkSync(output);
    throw error;
  } finally {
    key.fill(0);
  }
}
async function decrypt(input, output, keyFile) {
  files.privateDirectory(path.dirname(path.resolve(output)));
  requireThat(!fs.existsSync(output), 'RECOVERY_OUTPUT_ALREADY_EXISTS');
  const record = files.read(keyFile),
    key = Buffer.from(record.keyBase64 ?? '', 'base64');
  requireThat(
    record.format === 'phd-quest-recovery-key-v1' && key.length === 32,
    'INVALID_RECOVERY_KEY',
  );
  const size = fs.statSync(input).size;
  requireThat(size >= 36, 'INVALID_RECOVERY_ENVELOPE');
  const descriptor = fs.openSync(input, 'r'),
    header = Buffer.alloc(20),
    tag = Buffer.alloc(16);
  try {
    fs.readSync(descriptor, header, 0, 20, 0);
    fs.readSync(descriptor, tag, 0, 16, size - 16);
  } finally {
    fs.closeSync(descriptor);
  }
  requireThat(header.subarray(0, 8).equals(MAGIC), 'INVALID_RECOVERY_ENVELOPE');
  let created = false;
  try {
    const outputDescriptor = fs.openSync(output, 'wx', 0o600);
    created = true;
    fs.closeSync(outputDescriptor);
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, header.subarray(8));
    decipher.setAAD(header);
    decipher.setAuthTag(tag);
    await pipeline(
      fs.createReadStream(input, { start: 20, end: size - 17 }),
      decipher,
      fs.createWriteStream(output, { flags: 'a', mode: 0o600 }),
    );
    const digest = await fileHash(output);
    requireThat(digest === record.plaintextSHA256, 'RECOVERY_PLAINTEXT_CHECKSUM_CHANGED');
    return { authenticated: true, plaintextSHA256: digest };
  } catch (error) {
    if (created && fs.existsSync(output)) fs.unlinkSync(output);
    throw error;
  } finally {
    key.fill(0);
  }
}
if (require.main === module) {
  const [mode, input, output, keyFile] = process.argv.slice(2);
  requireThat(['encrypt', 'decrypt'].includes(mode), 'INVALID_RECOVERY_COMMAND');
  (mode === 'encrypt' ? encrypt(input, output, keyFile) : decrypt(input, output, keyFile))
    .then((result) => console.log(JSON.stringify(result)))
    .catch(() => {
      console.error(
        'Recovery envelope operation failed. No secret printed; do not use partial outputs.',
      );
      process.exitCode = 1;
    });
}
module.exports = { encrypt, decrypt, fileHash };
