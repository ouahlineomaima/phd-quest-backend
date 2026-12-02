import type { Connection } from 'mongoose';
import type { AuthOptions } from './auth-settings';

export const PRODUCTION_MARKER = '_auth_production';

// Only infra metadata is created. Existing unmarked data is never adopted.
export async function ensureProductionBoundary(connection: Connection, settings: AuthOptions) {
  if (
    settings.mode !== 'auth-production' ||
    !settings.production ||
    connection.name !== 'phd_quest_auth_production' ||
    connection.name !== settings.database
  )
    throw new Error('Production database boundary refused.');
  const db = connection.db!;
  const topology = await db.admin().command({ hello: 1 });
  if (
    !topology.setName ||
    topology.isWritablePrimary !== true ||
    typeof topology.logicalSessionTimeoutMinutes !== 'number'
  )
    throw new Error('Production requires a writable, session-capable Atlas replica set.');
  const names = (await db.listCollections().toArray()).map((row) => row.name);
  if (names.includes('_auth_development') || names.includes('_test_owner'))
    throw new Error('Development/test data cannot be used as production.');
  const markers = db.collection<{
    _id: string;
    application: string;
    version: number;
    databaseId: string;
  }>(PRODUCTION_MARKER);
  let marker = await markers.findOne({ _id: 'auth-production' });
  if (!marker) {
    if (
      names.some((name) => name !== PRODUCTION_MARKER) ||
      (await markers.countDocuments({ _id: { $ne: 'auth-production' } }))
    )
      throw new Error('Nonempty production database lacks its ownership marker.');
    try {
      await markers.insertOne({
        _id: 'auth-production',
        application: 'phd-quest-auth',
        version: 1,
        databaseId: settings.production.databaseId,
      });
    } catch (error) {
      if (!error || typeof error !== 'object' || !('code' in error) || error.code !== 11000)
        throw error;
    }
    marker = await markers.findOne({ _id: 'auth-production' });
  }
  if (
    marker?.application !== 'phd-quest-auth' ||
    marker.version !== 1 ||
    marker.databaseId !== settings.production.databaseId
  )
    throw new Error('Production database ownership mismatch.');
}
