const { createServer } = require('node:http');
const { randomBytes, createHash } = require('node:crypto');
const assert = require('node:assert/strict');
const { generateKeyPair, exportJWK, SignJWT } = require('jose');
async function mockOidc() {
  const keys = await generateKeyPair('RS256'),
    other = await generateKeyPair('RS256'),
    jwk = await exportJWK(keys.publicKey),
    codes = new Map();
  jwk.kid = 'test-key';
  jwk.alg = 'RS256';
  jwk.use = 'sig';
  let issuer,
    exchangeCount = 0;
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, issuer);
      res.setHeader('Content-Type', 'application/json');
      if (url.pathname === '/.well-known/openid-configuration')
        return res.end(
          JSON.stringify({
            issuer,
            authorization_endpoint: issuer + '/authorize',
            token_endpoint: issuer + '/token',
            jwks_uri: issuer + '/jwks',
            response_types_supported: ['code'],
            subject_types_supported: ['public'],
            id_token_signing_alg_values_supported: ['RS256'],
            token_endpoint_auth_methods_supported: ['client_secret_post'],
            code_challenge_methods_supported: ['S256'],
          }),
        );
      if (url.pathname === '/jwks') return res.end(JSON.stringify({ keys: [jwk] }));
      if (url.pathname === '/token') {
        let body = '';
        for await (const chunk of req) body += chunk;
        const input = new URLSearchParams(body),
          code = codes.get(input.get('code'));
        codes.delete(input.get('code'));
        exchangeCount++;
        assert.ok(code);
        assert.equal(input.get('grant_type'), 'authorization_code');
        assert.equal(input.get('client_id'), 'mock-client');
        assert.equal(input.get('client_secret'), 'mock-client-secret');
        assert.equal(input.get('redirect_uri'), code.redirect);
        assert.equal(
          createHash('sha256').update(input.get('code_verifier')).digest('base64url'),
          code.challenge,
          'Actual PKCE verifier required',
        );
        const now = Math.floor(Date.now() / 1000),
          claims = {
            iss: issuer,
            aud: 'mock-client',
            sub: 'subject-default',
            email: 'google@gmail.com',
            email_verified: true,
            name: 'Mock Researcher',
            nonce: code.nonce,
            iat: now,
            exp: now + 300,
            ...code.claims,
          };
        const jwt = await new SignJWT(claims)
          .setProtectedHeader({ alg: 'RS256', kid: 'test-key' })
          .sign(code.badSignature ? other.privateKey : keys.privateKey);
        return res.end(
          JSON.stringify({
            access_token: randomBytes(16).toString('hex'),
            token_type: 'Bearer',
            expires_in: 300,
            id_token: jwt,
          }),
        );
      }
      res.statusCode = 404;
      res.end('{}');
    } catch {
      res.statusCode = 400;
      res.end(JSON.stringify({ error: 'invalid_grant' }));
    }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  issuer = 'http://127.0.0.1:' + server.address().port;
  return {
    issuer,
    get exchangeCount() {
      return exchangeCount;
    },
    authorize(authorizationUrl, claims = {}, badSignature = false) {
      const url = new URL(authorizationUrl);
      assert.equal(url.searchParams.get('scope'), 'openid email profile');
      assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
      const code = randomBytes(16).toString('hex');
      codes.set(code, {
        nonce: url.searchParams.get('nonce'),
        challenge: url.searchParams.get('code_challenge'),
        redirect: url.searchParams.get('redirect_uri'),
        claims,
        badSignature,
      });
      return new URLSearchParams({ code, state: url.searchParams.get('state') });
    },
    async close() {
      await new Promise((resolve) => server.close(resolve));
    },
  };
}
module.exports = { mockOidc };
