export const ISLAND_STYLES = ['watchtower', 'observatory', 'temple', 'fortress'] as const;
export type IslandStyle = (typeof ISLAND_STYLES)[number];
/** Export materializes this stable default before remapping year identities. */
export function defaultIslandStyle(id: string): IslandStyle {
  return ISLAND_STYLES[[...id].reduce((sum, character) => sum + character.charCodeAt(0), 0) % 4];
}
