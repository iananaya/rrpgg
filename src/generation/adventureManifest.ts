import { fixedAdventure } from '../content/fixedAdventure';
import { RegionId } from '../world/region';
import { GridPosition } from '../world/grid';
import { Direction } from '../systems/movement';
import { createSeededRandom } from './seededRandom';
import { BiomeId, biomeProfiles, resolveBiomeId } from './biomeProfiles';

export const ADVENTURE_MANIFEST_SCHEMA_VERSION = 1;
const GENERATOR_VERSION = 'fixed-manifest-v1';
const MAX_SEED_LENGTH = 64;

export interface ManifestRegionReference {
    readonly definitionId: RegionId;
    readonly displayName: string;
}

export interface AdventureManifest {
    readonly schemaVersion: typeof ADVENTURE_MANIFEST_SCHEMA_VERSION;
    readonly seed: string;
    readonly adventureId: string;
    readonly structuralPlanId: string;
    readonly wildernessRealizationId: string;
    readonly title: string;
    readonly regions: Readonly<Record<RegionId, ManifestRegionReference>>;
    readonly playerStart: {
        readonly regionId: RegionId;
        readonly position: GridPosition;
        readonly facing: Direction;
    };
    readonly selectedRegularEnemyId: string;
    readonly selectedBossId: string;
    readonly selectedWeaponId: string;
    readonly selectedPotionId: string;
    readonly wildernessBiomeId: BiomeId;
    readonly cosmeticVariant: number;
    readonly eventMessageVariant: string;
    readonly creationMetadata: {
        readonly createdAt: string;
        readonly generatorVersion: string;
    };
}

export type DeterministicManifestFields = Omit<AdventureManifest, 'creationMetadata'>;

export interface SeedValidationResult {
    readonly valid: boolean;
    readonly seed: string | null;
    readonly error: string | null;
}

export interface ManifestValidationResult {
    readonly valid: boolean;
    readonly errors: readonly string[];
}

const titlePrefixes = ['Amber', 'Silent', 'Old', 'Brave', 'Hidden'] as const;
const titleNouns = ['Road', 'Lantern', 'Gate', 'Vale', 'Crown'] as const;
const regionNameVariants: Readonly<Record<RegionId, readonly string[]>> = {
    town: ['Town', 'Hearthford', 'Stonewell'],
    wilderness: ['Wilderness', 'Greenwild', 'Ashwood'],
    dungeon: ['Dungeon', 'Old Cellars', 'Underpass'],
    'boss-room': ['Boss Room', 'Deep Chamber', 'Heart Vault']
};
const eventMessageVariants = ['plain', 'weathered', 'lantern-lit'] as const;

export const normalizeSeedInput = (seedInput: string): SeedValidationResult => {
    const seed = seedInput.trim();

    if (seed.length === 0) {
        return {
            valid: false,
            seed: null,
            error: 'Seed cannot be blank.'
        };
    }

    if (seed.length > MAX_SEED_LENGTH) {
        return {
            valid: false,
            seed: null,
            error: `Seed must be ${MAX_SEED_LENGTH} characters or fewer.`
        };
    }

    if (!/^[\x20-\x7e]+$/.test(seed)) {
        return {
            valid: false,
            seed: null,
            error: 'Seed may only contain printable ASCII characters.'
        };
    }

    return {
        valid: true,
        seed,
        error: null
    };
};

export const createGeneratedSeed = (): string => {
    const cryptoApi = globalThis.crypto;

    if (cryptoApi !== undefined && 'getRandomValues' in cryptoApi) {
        const values = new Uint32Array(2);
        cryptoApi.getRandomValues(values);
        return `seed-${values[0]?.toString(36) ?? '0'}-${values[1]?.toString(36) ?? '0'}`;
    }

    return `seed-${Date.now().toString(36)}`;
};

export const resolveSeedForNewGame = (seedInput: string, generatedSeed = createGeneratedSeed()): string => {
    const normalized = normalizeSeedInput(seedInput);
    return normalized.seed ?? generatedSeed;
};

export const getDeterministicManifestFields = (
    manifest: AdventureManifest
): DeterministicManifestFields => {
    const { creationMetadata: _creationMetadata, ...deterministicFields } = manifest;
    return deterministicFields;
};

export const generateFixedAdventureManifest = (
    seedInput: string,
    createdAt = new Date().toISOString(),
    biomeInput?: string | null
): AdventureManifest => {
    const normalized = normalizeSeedInput(seedInput);

    if (!normalized.valid || normalized.seed === null) {
        throw new Error(normalized.error ?? 'Invalid seed.');
    }

    const random = createSeededRandom(normalized.seed);
    const biome = resolveBiomeId(biomeInput, normalized.seed);

    if (!biome.ok) {
        throw new Error(biome.error ?? 'Invalid biome.');
    }
    const title = `${random.choose(titlePrefixes)} ${random.choose(titleNouns)}`;
    const titleCode = random.integer(1000, 9999);
    const startRegion = fixedAdventure.regions[fixedAdventure.startingRegionId];
    const startEntry = startRegion.entryPoints[fixedAdventure.startingEntryPointId];

    return Object.freeze({
        schemaVersion: ADVENTURE_MANIFEST_SCHEMA_VERSION,
        seed: normalized.seed,
        adventureId: `adv-${titleCode.toString(36)}-${hashManifestId(normalized.seed)}`,
        structuralPlanId: `${normalized.seed}:wilderness-structural-plan`,
        wildernessRealizationId: `${normalized.seed}:wilderness-structural-plan:realized:${biome.biomeId}`,
        title: `${title} ${titleCode}`,
        regions: Object.freeze({
            town: Object.freeze({
                definitionId: 'town',
                displayName: random.choose(regionNameVariants.town)
            }),
            wilderness: Object.freeze({
                definitionId: 'wilderness',
                displayName: random.choose(regionNameVariants.wilderness)
            }),
            dungeon: Object.freeze({
                definitionId: 'dungeon',
                displayName: random.choose(regionNameVariants.dungeon)
            }),
            'boss-room': Object.freeze({
                definitionId: 'boss-room',
                displayName: random.choose(regionNameVariants['boss-room'])
            })
        }),
        playerStart: Object.freeze({
            regionId: fixedAdventure.startingRegionId,
            position: Object.freeze({ ...startEntry.position }),
            facing: startEntry.facing
        }),
        selectedRegularEnemyId: random.choose(fixedAdventure.enemies).id,
        selectedBossId: random.choose(fixedAdventure.bosses).id,
        selectedWeaponId: random.choose(fixedAdventure.weapons).id,
        selectedPotionId: random.choose(fixedAdventure.potions).id,
        wildernessBiomeId: biome.biomeId,
        cosmeticVariant: random.integer(1, 4),
        eventMessageVariant: random.choose(eventMessageVariants),
        creationMetadata: Object.freeze({
            createdAt,
            generatorVersion: GENERATOR_VERSION
        })
    });
};

export const validateAdventureManifest = (
    manifest: AdventureManifest
): ManifestValidationResult => {
    const errors: string[] = [];

    if (manifest.schemaVersion !== ADVENTURE_MANIFEST_SCHEMA_VERSION) {
        errors.push('Unsupported manifest schema version.');
    }

    if (!normalizeSeedInput(manifest.seed).valid) {
        errors.push('Manifest seed is invalid.');
    }

    if (manifest.adventureId.length === 0) {
        errors.push('Manifest adventure ID is required.');
    }

    if (manifest.structuralPlanId.length === 0) {
        errors.push('Manifest structural plan ID is required.');
    }

    if (manifest.wildernessRealizationId.length === 0) {
        errors.push('Manifest wilderness realization ID is required.');
    }

    if (manifest.title.length === 0) {
        errors.push('Manifest title is required.');
    }

    const requiredRegionIds: readonly RegionId[] = ['town', 'wilderness', 'dungeon', 'boss-room'];

    for (const regionId of requiredRegionIds) {
        const regionReference = manifest.regions[regionId];

        if (regionReference === undefined) {
            errors.push(`Manifest is missing region reference: ${regionId}`);
            continue;
        }

        if (regionReference.definitionId !== regionId || fixedAdventure.regions[regionReference.definitionId] === undefined) {
            errors.push(`Manifest references an unknown region definition: ${regionId}`);
        }
    }

    const startRegion = fixedAdventure.regions[manifest.playerStart.regionId];
    const startTile = startRegion?.tileMap.tiles[manifest.playerStart.position.y]?.[manifest.playerStart.position.x];

    if (startRegion === undefined || startTile === undefined || !startTile.walkable) {
        errors.push('Manifest player start is not walkable.');
    }

    if (!fixedAdventure.enemies.some((enemy) => enemy.id === manifest.selectedRegularEnemyId)) {
        errors.push(`Manifest references unknown regular enemy: ${manifest.selectedRegularEnemyId}`);
    }

    if (!fixedAdventure.bosses.some((boss) => boss.id === manifest.selectedBossId)) {
        errors.push(`Manifest references unknown boss: ${manifest.selectedBossId}`);
    }

    if (!fixedAdventure.weapons.some((weapon) => weapon.id === manifest.selectedWeaponId)) {
        errors.push(`Manifest references unknown weapon: ${manifest.selectedWeaponId}`);
    }

    if (!fixedAdventure.potions.some((potion) => potion.id === manifest.selectedPotionId)) {
        errors.push(`Manifest references unknown potion: ${manifest.selectedPotionId}`);
    }

    if (biomeProfiles[manifest.wildernessBiomeId] === undefined) {
        errors.push(`Manifest references unknown wilderness biome: ${manifest.wildernessBiomeId}`);
    }

    return {
        valid: errors.length === 0,
        errors
    };
};

const hashManifestId = (seed: string): string => {
    let hash = 0;

    for (let index = 0; index < seed.length; index += 1) {
        hash = Math.imul(31, hash) + seed.charCodeAt(index);
        hash |= 0;
    }

    return (hash >>> 0).toString(36);
};
