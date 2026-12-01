// Reports presence/status only. Never prints environment values or changes configuration.
const fs = require('node:fs');
const path = require('node:path');
const { parseEnv } = require('node:util');
const { spawnSync } = require('node:child_process');
const { validateAuthEnvironment } = require('../dist-auth/auth/auth-settings');
const root = path.resolve(__dirname, '..');
const file = path.join(root, 'infra/.env.auth');
const ignored =
  spawnSync(
    'git',
    ['-c', 'safe.directory=' + root, 'check-ignore', '--quiet', '--', 'infra/.env.auth'],
    {
      cwd: root,
      windowsHide: true,
    },
  ).status === 0;
if (!ignored || !fs.existsSync(file)) {
  process.stdout.write(
    JSON.stringify({
      fileExists: fs.existsSync(file),
      gitIgnored: ignored,
      readyForActivation: false,
    }) + '\n',
  );
  process.exitCode = 1;
} else {
  try {
    const local = parseEnv(fs.readFileSync(file, 'utf8'));
    const env = {
      ...local,
      APP_RUNTIME_MODE: 'auth-dev',
      NODE_ENV: 'development',
      AUTH_PORT: '3000',
      AUTH_MONGODB_URI: 'mongodb://mongodb:27017/phd_quest_auth_dev?replicaSet=rs0',
      AUTH_PUBLIC_ORIGIN: 'http://localhost:4200',
      AUTH_ALLOWED_ORIGINS: 'http://localhost:4200',
      AUTH_SMTP_HOST: 'mailpit',
      AUTH_SMTP_PORT: '1025',
    };
    let valid = false;
    try {
      validateAuthEnvironment(env);
      valid = true;
    } catch {
      /* Status only; no exception values. */
    }
    const google = Boolean(local.AUTH_GOOGLE_CLIENT_ID && local.AUTH_GOOGLE_CLIENT_SECRET);
    const resend = local.AUTH_EMAIL_PROVIDER === 'resend';
    const result = {
      fileExists: true,
      gitIgnored: true,
      startupConfigurationValid: valid,
      googleCredentialsPresent: google,
      googleCallbackCorrect:
        !local.AUTH_GOOGLE_REDIRECT_URI ||
        local.AUTH_GOOGLE_REDIRECT_URI === 'http://localhost:4200/api/auth/google/callback',
      testIssuerAbsent: !local.AUTH_OIDC_TEST_ISSUER,
      liveEmailExplicitlySelected: resend,
      resendKeyPresent: Boolean(local.AUTH_RESEND_API_KEY),
      singleTestRecipientPresent: Boolean(local.AUTH_RESEND_TEST_RECIPIENT),
      sharedTestingSenderSelected: Boolean(
        local.AUTH_EMAIL_FROM?.match(/^(?:PhD Quest <)?onboarding@resend\.dev>?$/),
      ),
      readyForActivation: valid && google && resend,
    };
    process.stdout.write(JSON.stringify(result, null, 2) + '\n');
    if (!result.readyForActivation) process.exitCode = 1;
  } catch {
    process.stdout.write(
      JSON.stringify({
        fileExists: true,
        gitIgnored: true,
        configurationParseValid: false,
        readyForActivation: false,
      }) + '\n',
    );
    process.exitCode = 1;
  }
}
