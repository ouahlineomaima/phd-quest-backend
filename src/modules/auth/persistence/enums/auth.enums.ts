export enum IdentityProvider {
  Password = 'password',
  Google = 'google',
}
export enum TokenPurpose {
  Flow = 'preauth_flow',
  Verification = 'verify_email',
  Reset = 'reset_password',
  Oidc = 'oidc_transaction',
}
