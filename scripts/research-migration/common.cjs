const { BSON } = require('mongodb');
const { createHash, createHmac, timingSafeEqual } = require('node:crypto');
const CORE = [
  'weekly_plans',
  'goals',
  'roadmap_levels',
  'roadmap_state',
  'research_skills',
  'skill_categories',
  'skill_tree_state',
  'supervisors',
  'supervisor_meetings',
  'resource_categories',
  'resources',
  'resource_links',
];
const ACTIVITY = ['focus_sessions', 'xp_transactions', 'daily_activity', 'achievements'];
const RESEARCH = [...CORE, ...ACTIVITY];
const MARKER = '_migration_owner';
const VERSION = 1;
function fail(code) {
  const error = new Error(code);
  error.code = code;
  throw error;
}
function requireThat(value, code) {
  if (!value) fail(code);
}
function canonical(value) {
  const sort = (x) =>
    Array.isArray(x)
      ? x.map(sort)
      : x && typeof x === 'object'
        ? Object.fromEntries(
            Object.keys(x)
              .sort()
              .map((k) => [k, sort(x[k])]),
          )
        : x;
  return JSON.stringify(sort(BSON.EJSON.serialize(value, { relaxed: false })));
}
const hash = (value) =>
  createHash('sha256')
    .update(Buffer.isBuffer(value) ? value : canonical(value))
    .digest('hex');
const decode = (bytes) =>
  BSON.deserialize(bytes, {
    promoteValues: false,
    promoteLongs: false,
    promoteBuffers: false,
    bsonRegExp: true,
  });
const plain = (bytes) => BSON.deserialize(bytes);
const signature = (key, value) => createHmac('sha256', key).update(canonical(value)).digest('hex');
function equalSignature(a, b) {
  return (
    typeof a === 'string' &&
    typeof b === 'string' &&
    /^[a-f0-9]{64}$/.test(a) &&
    /^[a-f0-9]{64}$/.test(b) &&
    timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'))
  );
}
const count = (rows) => Object.fromEntries(RESEARCH.map((c) => [c, (rows[c] ?? []).length]));
module.exports = {
  BSON,
  CORE,
  ACTIVITY,
  RESEARCH,
  MARKER,
  VERSION,
  fail,
  requireThat,
  canonical,
  hash,
  decode,
  plain,
  signature,
  equalSignature,
  count,
};
