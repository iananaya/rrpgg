import { fixedAdventure } from '../content/fixedAdventure';
import { FixedAdventureDefinition } from '../systems/adventureValidation';
import { RegionRegistry } from '../world/region';
import { AdventureManifest } from './adventureManifest';
import { GeneratedDungeon, generateDungeon } from './dungeonGenerator';
import { GeneratedWilderness, generateWilderness } from './wildernessGenerator';

export interface GeneratedAdventure {
    readonly adventure: FixedAdventureDefinition;
    readonly regions: RegionRegistry;
    readonly wilderness: GeneratedWilderness;
    readonly dungeon: GeneratedDungeon;
}

export const buildAdventureFromManifest = (manifest: AdventureManifest): GeneratedAdventure => {
    const wilderness = generateWilderness(manifest.seed);
    const dungeon = generateDungeon(manifest.seed);
    const generatedRegions: RegionRegistry = {
        ...fixedAdventure.regions,
        wilderness: wilderness.region,
        dungeon: dungeon.region
    };

    return {
        adventure: {
            ...fixedAdventure,
            regions: generatedRegions,
            startingWeaponId: manifest.selectedWeaponId,
            potionId: manifest.selectedPotionId
        },
        regions: generatedRegions,
        wilderness,
        dungeon
    };
};
