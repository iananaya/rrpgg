import { fixedAdventure } from '../content/fixedAdventure';
import { FixedAdventureDefinition } from '../systems/adventureValidation';
import { RegionRegistry } from '../world/region';
import { AdventureManifest } from './adventureManifest';
import { GeneratedWilderness, generateWilderness } from './wildernessGenerator';

export interface GeneratedAdventure {
    readonly adventure: FixedAdventureDefinition;
    readonly regions: RegionRegistry;
    readonly wilderness: GeneratedWilderness;
}

export const buildAdventureFromManifest = (manifest: AdventureManifest): GeneratedAdventure => {
    const wilderness = generateWilderness(manifest.seed);
    const generatedRegions: RegionRegistry = {
        ...fixedAdventure.regions,
        wilderness: wilderness.region
    };

    return {
        adventure: {
            ...fixedAdventure,
            regions: generatedRegions,
            startingWeaponId: manifest.selectedWeaponId,
            potionId: manifest.selectedPotionId
        },
        regions: generatedRegions,
        wilderness
    };
};
