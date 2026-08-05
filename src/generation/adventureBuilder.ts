import { fixedAdventure } from '../content/fixedAdventure';
import { FixedAdventureDefinition } from '../systems/adventureValidation';
import { EventDefinition } from '../systems/events';
import { RegionRegistry } from '../world/region';
import { AdventureManifest } from './adventureManifest';
import { getBiomeProfile } from './biomeProfiles';
import { GeneratedDungeon, generateDungeon } from './dungeonGenerator';
import { GeneratedWilderness, generateWilderness } from './wildernessGenerator';
import { TerrainInterpretation, interpretWildernessTerrain } from './terrainInterpreter';
import { WildernessMinimapData, createWildernessMinimapData } from './wildernessMinimap';

export interface GeneratedAdventure {
    readonly adventure: FixedAdventureDefinition;
    readonly regions: RegionRegistry;
    readonly wilderness: GeneratedWilderness;
    readonly wildernessTerrain: TerrainInterpretation;
    readonly wildernessMinimapData: WildernessMinimapData;
    readonly dungeon: GeneratedDungeon;
}

export const buildAdventureFromManifest = (manifest: AdventureManifest): GeneratedAdventure => {
    const biomeProfile = getBiomeProfile(manifest.wildernessBiomeId);
    const wilderness = generateWilderness(manifest.seed, biomeProfile);
    const wildernessTerrain = interpretWildernessTerrain(wilderness, biomeProfile);
    const wildernessMinimapData = createWildernessMinimapData(wilderness);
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
            events: createGeneratedEvents(fixedAdventure.events, wilderness),
            startingWeaponId: manifest.selectedWeaponId,
            potionId: manifest.selectedPotionId
        },
        regions: generatedRegions,
        wilderness,
        wildernessTerrain,
        wildernessMinimapData,
        dungeon
    };
};

const createGeneratedEvents = (
    events: readonly EventDefinition[],
    wilderness: GeneratedWilderness
): readonly EventDefinition[] => {
    return events.map((event) => {
        if (event.type !== 'transition-test' || event.transition === undefined) {
            return event;
        }

        if (event.id === 'town-to-wilderness') {
            return {
                ...event,
                transition: {
                    ...event.transition,
                    destinationFacing: wilderness.region.entryPoints.fromTown.facing
                }
            };
        }

        if (event.id === 'dungeon-to-wilderness') {
            return {
                ...event,
                transition: {
                    ...event.transition,
                    destinationFacing: wilderness.region.entryPoints.fromDungeon.facing
                }
            };
        }

        return event;
    });
};
