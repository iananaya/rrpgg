import type { ObstacleFormationKind, RouteStyle } from './wildernessGenerator';
import { createSeededRandom } from './seededRandom';

export type BiomeId = 'forest' | 'mountain';

export type TerrainCategory =
    | 'blocked-mass'
    | 'walkable-ground'
    | 'primary-route'
    | 'secondary-route'
    | 'open-space'
    | 'compressed-space'
    | 'formation-edge'
    | 'landmark-space'
    | 'transition-space';

export type BiomeTerrainTag =
    | 'forest-floor'
    | 'woodland-trail'
    | 'dense-grove'
    | 'meadow'
    | 'thicket-edge'
    | 'old-growth-clearing'
    | 'rock-ground'
    | 'ridge-path'
    | 'cliff-mass'
    | 'narrow-pass'
    | 'plateau'
    | 'scree-edge'
    | 'overlook';

export interface RouteGrammarProfile {
    readonly styleWeights: Readonly<Record<RouteStyle, number>>;
    readonly widthBias: number;
    readonly compressedWidthRange: readonly [number, number];
    readonly broadWidthRange: readonly [number, number];
    readonly bendPreference: number;
    readonly switchbackPreference: number;
    readonly meanderPreference: number;
    readonly sidePocketPreference: number;
    readonly blindSpurPreference: number;
    readonly narrowingPreference: number;
}

export interface SpaceGrammarProfile {
    readonly opennessPreference: number;
    readonly concealmentPreference: number;
    readonly vistaPreference: number;
    readonly asymmetryPreference: number;
    readonly bottleneckPreference: number;
}

export interface FormationGrammarProfile {
    readonly formationWeights: Readonly<Record<ObstacleFormationKind, number>>;
    readonly minimumFormationCount: number;
    readonly maximumFormationCount: number;
    readonly isolatedObstacleLimit: number;
}

export interface TerrainInterpretationProfile {
    readonly blockedTag: BiomeTerrainTag;
    readonly groundTag: BiomeTerrainTag;
    readonly primaryRouteTag: BiomeTerrainTag;
    readonly secondaryRouteTag: BiomeTerrainTag;
    readonly openSpaceTag: BiomeTerrainTag;
    readonly compressedTag: BiomeTerrainTag;
    readonly formationTag: BiomeTerrainTag;
    readonly landmarkTag: BiomeTerrainTag;
    readonly transitionTag: BiomeTerrainTag;
}

export interface LandmarkPreferenceProfile {
    readonly messageIntent: string;
    readonly potionIntent: string;
    readonly enemyIntent: string;
    readonly dungeonApproachIntent: string;
}

export interface BiomeValidationProfile {
    readonly minimumConcealmentOpportunities: number;
    readonly minimumSwitchbackRoutes: number;
    readonly maximumLoopDensity: number;
    readonly minimumVistaCount: number;
    readonly minimumBottleneckCount: number;
    readonly forbiddenTags: readonly BiomeTerrainTag[];
}

export interface BiomeProfile {
    readonly id: BiomeId;
    readonly displayName: string;
    readonly version: string;
    readonly routes: RouteGrammarProfile;
    readonly spaces: SpaceGrammarProfile;
    readonly formations: FormationGrammarProfile;
    readonly terrain: TerrainInterpretationProfile;
    readonly landmarks: LandmarkPreferenceProfile;
    readonly validation: BiomeValidationProfile;
}

export const biomeProfiles: Readonly<Record<BiomeId, BiomeProfile>> = {
    forest: deepFreeze<BiomeProfile>({
        id: 'forest',
        displayName: 'Forest',
        version: 'biome-profile-v1',
        routes: {
            styleWeights: {
                'winding-trail': 1.4,
                'broad-path': 1,
                'tight-passage': 0.8,
                switchback: 0.9,
                'meandering-route': 1.4,
                'crossroads-approach': 1,
                'hidden-spur': 1.2,
                'long-quiet-road': 0.6
            },
            widthBias: 0,
            compressedWidthRange: [1, 3],
            broadWidthRange: [3, 6],
            bendPreference: 1,
            switchbackPreference: 0.9,
            meanderPreference: 1.2,
            sidePocketPreference: 1.2,
            blindSpurPreference: 1.2,
            narrowingPreference: 1
        },
        spaces: {
            opennessPreference: 0.55,
            concealmentPreference: 1.25,
            vistaPreference: 0.7,
            asymmetryPreference: 1,
            bottleneckPreference: 0.8
        },
        formations: {
            formationWeights: {
                'edge-grove': 1.5,
                'rock-shelf': 0.8,
                'central-island': 1,
                'crescent-barrier': 1,
                'splitter-ridge': 0.9,
                peninsula: 0.9,
                'paired-clusters': 1.2,
                'dense-grove': 1.5,
                'broken-ridge': 0.9,
                'fallen-timber-field': 1.4
            },
            minimumFormationCount: 5,
            maximumFormationCount: 6,
            isolatedObstacleLimit: 20
        },
        terrain: {
            blockedTag: 'dense-grove',
            groundTag: 'forest-floor',
            primaryRouteTag: 'woodland-trail',
            secondaryRouteTag: 'woodland-trail',
            openSpaceTag: 'meadow',
            compressedTag: 'thicket-edge',
            formationTag: 'thicket-edge',
            landmarkTag: 'old-growth-clearing',
            transitionTag: 'old-growth-clearing'
        },
        landmarks: {
            messageIntent: 'sign in clearing',
            potionIntent: 'potion in hidden grove',
            enemyIntent: 'woodland arena',
            dungeonApproachIntent: 'old-growth passage'
        },
        validation: {
            minimumConcealmentOpportunities: 8,
            minimumSwitchbackRoutes: 0,
            maximumLoopDensity: 0.45,
            minimumVistaCount: 0,
            minimumBottleneckCount: 0,
            forbiddenTags: ['cliff-mass', 'ridge-path', 'narrow-pass', 'plateau', 'scree-edge', 'overlook']
        }
    }),
    mountain: deepFreeze<BiomeProfile>({
        id: 'mountain',
        displayName: 'Mountain',
        version: 'biome-profile-v1',
        routes: {
            styleWeights: {
                'winding-trail': 0.9,
                'broad-path': 0.7,
                'tight-passage': 1.3,
                switchback: 1.8,
                'meandering-route': 0.45,
                'crossroads-approach': 1.1,
                'hidden-spur': 0.8,
                'long-quiet-road': 0.7
            },
            widthBias: -1,
            compressedWidthRange: [1, 2],
            broadWidthRange: [2, 5],
            bendPreference: 1.2,
            switchbackPreference: 1.6,
            meanderPreference: 0.55,
            sidePocketPreference: 0.7,
            blindSpurPreference: 0.75,
            narrowingPreference: 1.4
        },
        spaces: {
            opennessPreference: 0.65,
            concealmentPreference: 0.65,
            vistaPreference: 1.4,
            asymmetryPreference: 0.9,
            bottleneckPreference: 1.5
        },
        formations: {
            formationWeights: {
                'edge-grove': 0.25,
                'rock-shelf': 1.6,
                'central-island': 1.1,
                'crescent-barrier': 0.8,
                'splitter-ridge': 1.6,
                peninsula: 1.2,
                'paired-clusters': 1,
                'dense-grove': 0,
                'broken-ridge': 1.5,
                'fallen-timber-field': 0.25
            },
            minimumFormationCount: 2,
            maximumFormationCount: 3,
            isolatedObstacleLimit: 20
        },
        terrain: {
            blockedTag: 'cliff-mass',
            groundTag: 'rock-ground',
            primaryRouteTag: 'ridge-path',
            secondaryRouteTag: 'scree-edge',
            openSpaceTag: 'plateau',
            compressedTag: 'narrow-pass',
            formationTag: 'cliff-mass',
            landmarkTag: 'overlook',
            transitionTag: 'narrow-pass'
        },
        landmarks: {
            messageIntent: 'sign at overlook',
            potionIntent: 'potion on remote ledge',
            enemyIntent: 'enemy on plateau',
            dungeonApproachIntent: 'narrow pass'
        },
        validation: {
            minimumConcealmentOpportunities: 4,
            minimumSwitchbackRoutes: 0,
            maximumLoopDensity: 0.6,
            minimumVistaCount: 1,
            minimumBottleneckCount: 1,
            forbiddenTags: ['dense-grove', 'forest-floor', 'woodland-trail', 'meadow', 'thicket-edge', 'old-growth-clearing']
        }
    })
};

export const biomeIds = Object.keys(biomeProfiles) as readonly BiomeId[];

export interface BiomeSelectionResult {
    readonly ok: boolean;
    readonly biomeId: BiomeId;
    readonly error: string | null;
}

export const resolveBiomeId = (
    biomeInput: string | null | undefined,
    seed: string
): BiomeSelectionResult => {
    const normalized = biomeInput?.trim().toLowerCase();

    if (normalized === undefined || normalized.length === 0) {
        const random = createSeededRandom(`${seed}:biome-selection`);
        return {
            ok: true,
            biomeId: random.choose(biomeIds),
            error: null
        };
    }

    if (normalized === 'forest' || normalized === 'mountain') {
        return {
            ok: true,
            biomeId: normalized,
            error: null
        };
    }

    return {
        ok: false,
        biomeId: 'forest',
        error: `Unknown biome: ${biomeInput}. Use forest or mountain.`
    };
};

export const getBiomeProfile = (biomeId: BiomeId): BiomeProfile => biomeProfiles[biomeId];

export const validateBiomeProfile = (profile: BiomeProfile): readonly string[] => {
    const errors: string[] = [];

    if (!biomeIds.includes(profile.id)) {
        errors.push(`Unknown biome profile ID: ${profile.id}`);
    }

    if (profile.displayName.length === 0) {
        errors.push(`Biome profile ${profile.id} must have a display name.`);
    }

    if (Object.values(profile.routes.styleWeights).every((weight) => weight <= 0)) {
        errors.push(`Biome profile ${profile.id} must enable at least one route style.`);
    }

    return errors;
};

export const chooseWeightedKey = <T extends string>(
    weights: Readonly<Record<T, number>>,
    random: { readonly nextFloat: () => number }
): T => {
    const entries = Object.entries(weights) as Array<[T, number]>;
    const total = entries.reduce((sum, [, weight]) => sum + Math.max(0, weight), 0);
    let roll = random.nextFloat() * total;

    for (const [key, weight] of entries) {
        roll -= Math.max(0, weight);

        if (roll <= 0) {
            return key;
        }
    }

    return entries[0]?.[0] as T;
};

function deepFreeze<T>(value: T): T {
    if (value !== null && typeof value === 'object') {
        Object.freeze(value);

        for (const child of Object.values(value as Record<string, unknown>)) {
            deepFreeze(child);
        }
    }

    return value;
}
