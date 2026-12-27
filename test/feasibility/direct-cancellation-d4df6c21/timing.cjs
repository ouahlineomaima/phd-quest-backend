function classify({ a, b, bootId, snapshots }) {
  if (!Number.isFinite(a) || !Number.isFinite(b) || b < a) return 'UNVERIFIED';
  for (const s of snapshots) {
    const r = s.record;
    if (
      !r ||
      s.bootId !== bootId ||
      r.bootId !== bootId ||
      r.forced ||
      r.fault ||
      s.received < s.sent
    )
      return 'UNVERIFIED';
    if (
      !r.open &&
      r.reason === 'client-disconnect' &&
      s.active === 0 &&
      s.received <= a + 5000 &&
      s.sent >= b
    )
      return 'PASS';
    if (r.open && s.sent >= b + 5000) return 'FAIL';
  }
  return 'UNVERIFIED';
}
module.exports = { classify };
