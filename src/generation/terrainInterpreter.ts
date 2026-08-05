import { getTile } from '../world/tileMap';
import { GridPosition } from '../world/grid';
import { isTileReachable } from '../world/pathfinding';
import { BiomeProfile, BiomeTerrainTag, TerrainCategory } from './biomeProfiles';
import { GeneratedWilderness, WildernessCorridor, WILDERNESS_REFINEMENT_SCALE_FOR_MINIMAP } from './wildernessGenerator';

export interface TerrainDescriptor {
    readonly category: TerrainCategory;
    readonly biomeTag: BiomeTerrainTag;
    readonly walkable: boolean;
    readonly blocksVisionHint: boolean;
    readonly landmarkIntent?: string;
}

export interface TerrainInterpretationMetadata {
    readonly biomeId: BiomeProfile['id'];
    readonly biomeProfileVersion: string;
    readonly terrainTagDistribution: Readonly<Record<BiomeTerrainTag, number>>;
    readonly terrainCategoryDistribution: Readonly<Record<TerrainCategory, number>>;
    readonly bottleneckCount: number;
    readonly vistaCount: number;
    readonly plateauOrClearingCount: number;
    readonly biomeValidationStatus: 'valid' | 'invalid';
    readonly validationErrors: readonly string[];
    readonly landmarkIntents: Readonly<Record<string, string>>;
}

export interface TerrainInterpretation {
    readonly descriptors: Readonly<Record<string, TerrainDescriptor>>;
    readonly metadata: TerrainInterpretationMetadata;
}

const eventIntentById = (
    profile: BiomeProfile
): Readonly<Record<string, string>> => ({
    'wilderness-warning': profile.landmarks.messageIntent,
    'wilderness-potion': profile.landmarks.potionIntent,
    'wilderness-battle': profile.landmarks.enemyIntent,
    'wilderness-to-dungeon': profile.landmarks.dungeonApproachIntent,
    'wilderness-to-town': 'wilderness threshold'
});

export const interpretWildernessTerrain = (
    wilderness: GeneratedWilderness,
    profile: BiomeProfile
): TerrainInterpretation => {
    const descriptors: Record<string, TerrainDescriptor> = {};
    const primaryRouteKeys = new Set<string>();
    const secondaryRouteKeys = new Set<string>();
    const formationKeys = new Set<string>();

    for (const corridor of wilderness.metadata.assembly.corridors) {
        const target = isPrimaryCorridor(corridor) ? primaryRouteKeys : secondaryRouteKeys;

        for (const tile of corridor.tiles) {
            for (const refined of refinedBlockPositions(tile)) {
                target.add(positionKey(refined));
            }
        }
    }

    for (const zone of Object.values(wilderness.zones)) {
        for (const formation of zone.metadata.obstacleFormations) {
            for (const local of approximateFormationTiles(formation.anchor, formation.tileCount)) {
                const global = {
                    x: (zone.metadata.worldX + local.x) * WILDERNESS_REFINEMENT_SCALE_FOR_MINIMAP,
                    y: (zone.metadata.worldY + local.y) * WILDERNESS_REFINEMENT_SCALE_FOR_MINIMAP
                };
                formationKeys.add(positionKey(global));
            }
        }
    }

    const landmarkIntents = eventIntentById(profile);

    for (let y = 0; y < wilderness.region.tileMap.height; y += 1) {
        for (let x = 0; x < wilderness.region.tileMap.width; x += 1) {
            const position = { x, y };
            const tile = getTile(wilderness.region.tileMap, position);
            const key = positionKey(position);
            const category = classifyTerrainCategory(key, position, tile?.walkable === true, tile?.eventId, primaryRouteKeys, secondaryRouteKeys, formationKeys);
            const biomeTag = tagForCategory(profile, category);

            descriptors[key] = {
                category,
                biomeTag,
                walkable: tile?.walkable === true,
                blocksVisionHint: !tile?.walkable || category === 'blocked-mass' || category === 'formation-edge',
                landmarkIntent: tile?.eventId === undefined ? undefined : landmarkIntents[tile.eventId]
            };
        }
    }

    const metadata = createTerrainMetadata(wilderness, profile, descriptors, landmarkIntents);

    return {
        descriptors,
        metadata
    };
};

export const getTerrainDescriptorAt = (
    interpretation: TerrainInterpretation,
    position: GridPosition
): TerrainDescriptor | null => {
    return interpretation.descriptors[positionKey(position)] ?? null;
};

export const validateTerrainInterpretation = (
    wilderness: GeneratedWilderness,
    interpretation: TerrainInterpretation
): readonly string[] => {
    const errors: string[] = [];
    const expectedCount = wilderness.region.tileMap.width * wilderness.region.tileMap.height;

    if (Object.keys(interpretation.descriptors).length !== expectedCount) {
        errors.push('Every refined wilderness tile must receive a terrain descriptor.');
    }

    for (let y = 0; y < wilderness.region.tileMap.height; y += 1) {
        for (let x = 0; x < wilderness.region.tileMap.width; x += 1) {
            const position = { x, y };
            const tile = getTile(wilderness.region.tileMap, position);
            const descriptor = getTerrainDescriptorAt(interpretation, position);

            if (descriptor === null) {
                errors.push(`Missing terrain descriptor at ${x},${y}.`);
                continue;
            }

            if (descriptor.walkable !== (tile?.walkable === true)) {
                errors.push(`Terrain walkability mismatch at ${x},${y}.`);
            }
        }
    }

    for (const eventCoordinate of Object.values(wilderness.metadata.eventCoordinates)) {
        if (!isTileReachable(wilderness.region.tileMap, wilderness.metadata.entranceCoordinate, eventCoordinate)) {
            errors.push(`Terrain interpretation changed reachability for ${eventCoordinate.x},${eventCoordinate.y}.`);
        }
    }

    return errors;
};

const classifyTerrainCategory = (
    key: string,
    position: GridPosition,
    walkable: boolean,
    eventId: string | undefined,
    primaryRouteKeys: ReadonlySet<string>,
    secondaryRouteKeys: ReadonlySet<string>,
    formationKeys: ReadonlySet<string>
): TerrainCategory => {
    if (!walkable) {
        return formationKeys.has(key) ? 'formation-edge' : 'blocked-mass';
    }

    if (eventId !== undefined) {
        return eventId.includes('town') || eventId.includes('dungeon') ? 'transition-space' : 'landmark-space';
    }

    if (primaryRouteKeys.has(key)) {
        return 'primary-route';
    }

    if (secondaryRouteKeys.has(key)) {
        return 'secondary-route';
    }

    const compressed = (position.x + position.y) % 11 === 0;
    return compressed ? 'compressed-space' : 'open-space';
};

const tagForCategory = (
    profile: BiomeProfile,
    category: TerrainCategory
): BiomeTerrainTag => {
    switch (category) {
        case 'blocked-mass':
            return profile.terrain.blockedTag;
        case 'primary-route':
            return profile.terrain.primaryRouteTag;
        case 'secondary-route':
            return profile.terrain.secondaryRouteTag;
        case 'compressed-space':
            return profile.terrain.compressedTag;
        case 'formation-edge':
            return profile.terrain.formationTag;
        case 'landmark-space':
            return profile.terrain.landmarkTag;
        case 'transition-space':
            return profile.terrain.transitionTag;
        case 'open-space':
            return profile.terrain.openSpaceTag;
        case 'walkable-ground':
        default:
            return profile.terrain.groundTag;
    }
};

const createTerrainMetadata = (
    wilderness: GeneratedWilderness,
    profile: BiomeProfile,
    descriptors: Readonly<Record<string, TerrainDescriptor>>,
    landmarkIntents: Readonly<Record<string, string>>
): TerrainInterpretationMetadata => {
    const terrainTagDistribution = createEmptyTagDistribution();
    const terrainCategoryDistribution = createEmptyCategoryDistribution();

    for (const descriptor of Object.values(descriptors)) {
        terrainTagDistribution[descriptor.biomeTag] += 1;
        terrainCategoryDistribution[descriptor.category] += 1;
    }

    const switchbackRoutes = wilderness.metadata.assembly.corridors.filter((corridor) => corridor.style === 'switchback').length;
    const loopDensity = wilderness.graph.optionalConnectionMetadata.loopCount / Math.max(1, wilderness.graph.edges.length);
    const vistaCount = terrainTagDistribution.overlook + terrainTagDistribution.plateau;
    const bottleneckCount = terrainCategoryDistribution['compressed-space'];
    const validationErrors: string[] = [
        ...validateTerrainInterpretation(wilderness, { descriptors, metadata: null as never }),
        ...validateBiomeSpecificTerrain(wilderness, profile, terrainTagDistribution, switchbackRoutes, loopDensity, vistaCount, bottleneckCount)
    ];

    return {
        biomeId: profile.id,
        biomeProfileVersion: profile.version,
        terrainTagDistribution,
        terrainCategoryDistribution,
        bottleneckCount,
        vistaCount,
        plateauOrClearingCount: terrainTagDistribution.plateau + terrainTagDistribution.meadow + terrainTagDistribution['old-growth-clearing'],
        biomeValidationStatus: validationErrors.length === 0 ? 'valid' : 'invalid',
        validationErrors,
        landmarkIntents
    };
};

const validateBiomeSpecificTerrain = (
    wilderness: GeneratedWilderness,
    profile: BiomeProfile,
    tags: Readonly<Record<BiomeTerrainTag, number>>,
    switchbackRoutes: number,
    loopDensity: number,
    vistaCount: number,
    bottleneckCount: number
): readonly string[] => {
    const errors: string[] = [];

    if (wilderness.metadata.assembly.spatial.concealmentOpportunityCount < profile.validation.minimumConcealmentOpportunities) {
        errors.push(`${profile.displayName} terrain lacks required concealment opportunities.`);
    }

    if (switchbackRoutes < profile.validation.minimumSwitchbackRoutes) {
        errors.push(`${profile.displayName} terrain lacks required switchback representation.`);
    }

    if (loopDensity > profile.validation.maximumLoopDensity) {
        errors.push(`${profile.displayName} terrain exceeds loop density.`);
    }

    if (vistaCount < profile.validation.minimumVistaCount) {
        errors.push(`${profile.displayName} terrain lacks vista or plateau representation.`);
    }

    if (bottleneckCount < profile.validation.minimumBottleneckCount) {
        errors.push(`${profile.displayName} terrain lacks bottleneck representation.`);
    }

    for (const tag of profile.validation.forbiddenTags) {
        if (tags[tag] > 0) {
            errors.push(`${profile.displayName} terrain contains forbidden tag: ${tag}.`);
        }
    }

    return errors;
};

const isPrimaryCorridor = (corridor: WildernessCorridor): boolean => {
    return corridor.edgeId.startsWith('critical') || corridor.style === 'crossroads-approach';
};

const refinedBlockPositions = (position: GridPosition): readonly GridPosition[] => [
    { x: position.x * WILDERNESS_REFINEMENT_SCALE_FOR_MINIMAP, y: position.y * WILDERNESS_REFINEMENT_SCALE_FOR_MINIMAP },
    { x: position.x * WILDERNESS_REFINEMENT_SCALE_FOR_MINIMAP + 1, y: position.y * WILDERNESS_REFINEMENT_SCALE_FOR_MINIMAP },
    { x: position.x * WILDERNESS_REFINEMENT_SCALE_FOR_MINIMAP, y: position.y * WILDERNESS_REFINEMENT_SCALE_FOR_MINIMAP + 1 },
    { x: position.x * WILDERNESS_REFINEMENT_SCALE_FOR_MINIMAP + 1, y: position.y * WILDERNESS_REFINEMENT_SCALE_FOR_MINIMAP + 1 }
];

const approximateFormationTiles = (
    anchor: GridPosition,
    tileCount: number
): readonly GridPosition[] => {
    const radius = Math.max(1, Math.ceil(Math.sqrt(tileCount) / 2));
    const tiles: GridPosition[] = [];

    for (let y = anchor.y - radius; y <= anchor.y + radius; y += 1) {
        for (let x = anchor.x - radius; x <= anchor.x + radius; x += 1) {
            tiles.push({ x, y });
        }
    }

    return tiles;
};

const createEmptyTagDistribution = (): Record<BiomeTerrainTag, number> => ({
    'forest-floor': 0,
    'woodland-trail': 0,
    'dense-grove': 0,
    meadow: 0,
    'thicket-edge': 0,
    'old-growth-clearing': 0,
    'rock-ground': 0,
    'ridge-path': 0,
    'cliff-mass': 0,
    'narrow-pass': 0,
    plateau: 0,
    'scree-edge': 0,
    overlook: 0
});

const createEmptyCategoryDistribution = (): Record<TerrainCategory, number> => ({
    'blocked-mass': 0,
    'walkable-ground': 0,
    'primary-route': 0,
    'secondary-route': 0,
    'open-space': 0,
    'compressed-space': 0,
    'formation-edge': 0,
    'landmark-space': 0,
    'transition-space': 0
});

const positionKey = (position: GridPosition): string => `${position.x},${position.y}`;
