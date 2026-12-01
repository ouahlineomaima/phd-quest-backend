const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { BSON, requireThat } = require('./common.cjs');
function privateDirectory(directory) {
  const dir = fs.realpathSync(directory),
    artifacts = fs.realpathSync(path.resolve(__dirname, '../../.artifacts'));
  requireThat(dir.startsWith(artifacts + path.sep), 'PRIVATE_ARTIFACT_DIRECTORY_REQUIRED');
  if (process.platform === 'win32') {
    const escaped = dir.replaceAll("'", "''");
    const command =
      "$a=Get-Acl -LiteralPath '" +
      escaped +
      "'; $sid=[System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value; $bad=@($a.Access | Where-Object { $_.IdentityReference.Translate([System.Security.Principal.SecurityIdentifier]).Value -notin @($sid,'S-1-5-18') -or $_.AccessControlType -ne 'Allow' }); if(-not $a.AreAccessRulesProtected -or $bad.Count -gt 0){exit 1}";
    try {
      execFileSync('powershell.exe', ['-NoProfile', '-Command', command], {
        stdio: 'ignore',
        windowsHide: true,
      });
    } catch {
      requireThat(false, 'RESTRICTED_ACL_REQUIRED');
    }
  } else requireThat((fs.statSync(dir).mode & 0o077) === 0, 'RESTRICTED_PERMISSIONS_REQUIRED');
  return dir;
}
function read(file) {
  privateDirectory(path.dirname(fs.realpathSync(file)));
  requireThat(fs.statSync(file).size <= 32 * 1024 * 1024, 'PRIVATE_FILE_TOO_LARGE');
  return BSON.EJSON.parse(fs.readFileSync(file, 'utf8'), { relaxed: true });
}
function write(file, value, { replace = false } = {}) {
  const dir = privateDirectory(path.dirname(path.resolve(file)));
  const target = path.join(dir, path.basename(file));
  requireThat(
    !fs.existsSync(target) || !fs.lstatSync(target).isSymbolicLink(),
    'UNSAFE_ARTIFACT_PATH',
  );
  const descriptor = fs.openSync(target, replace ? 'w' : 'wx', 0o600);
  try {
    fs.writeFileSync(descriptor, BSON.EJSON.stringify(value, { relaxed: false }));
    fs.fsyncSync(descriptor);
  } finally {
    fs.closeSync(descriptor);
  }
}
module.exports = { privateDirectory, read, write };
