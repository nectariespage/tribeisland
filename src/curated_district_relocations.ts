import type {
  WorldCreation,
  WorldPath,
  WorldProp,
  WorldTerrainZone,
  WorldVillager,
} from "./types";

/**
 * Legacy urban/futuristic district relocations removed for the Pine Forest & Hunter Valley world.
 */
export function applyCuratedDistrictRelocations(_state: {
  creations: WorldCreation[];
  paths: WorldPath[];
  props: WorldProp[];
  terrainZones: WorldTerrainZone[];
  villagers: WorldVillager[];
}): boolean {
  return false;
}
