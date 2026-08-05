import { fixedAdventure } from '../content/fixedAdventure';
import { EventDefinition } from '../systems/events';
import { validateFixedAdventure, FixedAdventureDefinition } from '../systems/adventureValidation';
import { GridPosition } from '../world/grid';
import { isTileReachable } from '../world/pathfinding';
import { RegionId, RegionRegistry, getRegion, isValidEntryCoordinate } from '../world/region';
import { buildAdventureFromManifest, GeneratedAdventure } from './adventureBuilder';
import {
    AdventureManifest,
    generateFixedAdventureManifest,
    normalizeSeedInput,
    validateAdventureManifest
} from './adventureManifest';
import { resolveBiomeId } from './biomeProfiles';
import { validateGeneratedDungeon } from './dungeonGenerator';
import { validateGeneratedWilderness } from './wildernessGenerator';

export type GenerationStage =
    | 'seed'
    | 'manifest'
    | 'content'
    | 'wilderness'
    | 'dungeon'
    | 'assembly'
    | 'validation';

export interface GenerationIssue {
    readonly seed: string;
    readonly stage: GenerationStage;
    readonly regionId?: RegionId;
    readonly attempt?: number;
    readonly rule: string;
    readonly coordinate?: GridPosition;
    readonly id?: string;
    readonly message: string;
}

export interface GeneratedAdventureDefinition extends GeneratedAdventure {
    readonly manifest: AdventureManifest;
}

export interface GenerationSuccess {
    readonly ok: true;
    readonly adventure: GeneratedAdventureDefinition;
    readonly diagnostics: {
        readonly seed: string;
        readonly wildernessAttempts: number;
        readonly dungeonAttempts: number;
    };
}

export interface GenerationFailure {
    readonly ok: false;
    readonly seed: string;
    readonly issues: readonly GenerationIssue[];
}

export type GenerationResult = GenerationSuccess | GenerationFailure;

export const generateAdventure = (seedInput: string, biomeInput?: string | null): GenerationResult => {
    const normalized = normalizeSeedInput(seedInput);

    if (!normalized.valid || normalized.seed === null) {
        return {
            ok: false,
            seed: seedInput,
            issues: [createIssue(seedInput, 'seed', 'seed.valid', normalized.error ?? 'Invalid seed.')]
        };
    }

    const seed = normalized.seed;
    const biomeSelection = resolveBiomeId(biomeInput, seed);

    if (!biomeSelection.ok) {
        return {
            ok: false,
            seed,
            issues: [createIssue(seed, 'manifest', 'biome.valid', biomeSelection.error ?? 'Invalid biome.')]
        };
    }

    try {
        const manifest = generateFixedAdventureManifest(seed, undefined, biomeSelection.biomeId);
        const manifestValidation = validateAdventureManifest(manifest);

        if (!manifestValidation.valid) {
            return failureFromMessages(seed, 'manifest', 'manifest.valid', manifestValidation.errors);
        }

        const contentIssues = validateResolvedContent(seed, manifest);

        if (contentIssues.length > 0) {
            return {
                ok: false,
                seed,
                issues: contentIssues
            };
        }

        const built = buildAdventureFromManifest(manifest);
        const wildernessValidation = validateGeneratedWilderness(built.wilderness);

        if (!wildernessValidation.valid) {
            return failureFromMessages(
                seed,
                'wilderness',
                'wilderness.valid',
                wildernessValidation.errors,
                'wilderness',
                built.wilderness.metadata.attemptCount
            );
        }

        const dungeonValidation = validateGeneratedDungeon(built.dungeon);

        if (!dungeonValidation.valid) {
            return failureFromMessages(
                seed,
                'dungeon',
                'dungeon.valid',
                dungeonValidation.errors,
                'dungeon',
                built.dungeon.metadata.attemptCount
            );
        }

        if (built.wildernessTerrain.metadata.biomeValidationStatus !== 'valid') {
            return failureFromMessages(
                seed,
                'wilderness',
                'biome-terrain.valid',
                built.wildernessTerrain.metadata.validationErrors,
                'wilderness',
                built.wilderness.metadata.attemptCount
            );
        }

        const fullValidation = validateCompleteGeneratedAdventure(seed, {
            ...built,
            manifest
        });

        if (!fullValidation.valid) {
            return {
                ok: false,
                seed,
                issues: fullValidation.issues
            };
        }

        return {
            ok: true,
            adventure: deepFreeze({
                ...built,
                manifest
            }),
            diagnostics: {
                seed,
                wildernessAttempts: built.wilderness.metadata.attemptCount,
                dungeonAttempts: built.dungeon.metadata.attemptCount
            }
        };
    } catch (error) {
        return {
            ok: false,
            seed,
            issues: [createIssue(seed, 'assembly', 'generation.exception', error instanceof Error ? error.message : String(error))]
        };
    }
};

export interface CompleteAdventureValidationResult {
    readonly valid: boolean;
    readonly issues: readonly GenerationIssue[];
}

export const validateCompleteGeneratedAdventure = (
    seed: string,
    generated: GeneratedAdventureDefinition
): CompleteAdventureValidationResult => {
    const issues: GenerationIssue[] = [];
    const adventure = generated.adventure;
    const fixedValidation = validateFixedAdventure(adventure);

    issues.push(...fixedValidation.errors.map((error) => {
        return createIssue(seed, 'validation', 'legacy-adventure-validation', error);
    }));
    issues.push(...validateUniqueRegionIds(seed, adventure.regions));
    issues.push(...validateUniqueEventIds(seed, adventure.events));
    issues.push(...validateTransitions(seed, adventure));
    issues.push(...validatePlayerStart(seed, adventure));
    issues.push(...validateRegionProgression(seed, adventure));
    issues.push(...validateLocalRequiredPaths(seed, adventure));
    issues.push(...validateContentReferences(seed, adventure));
    issues.push(...validateBossVictory(seed, adventure));
    issues.push(...validatePotionOpportunities(seed, adventure));
    issues.push(...validateRequiredEventOverlap(seed, adventure.regions));
    issues.push(...validateManifestRealizationIdentity(seed, generated));

    return {
        valid: issues.length === 0,
        issues
    };
};

const validateManifestRealizationIdentity = (
    seed: string,
    generated: GeneratedAdventureDefinition
): readonly GenerationIssue[] => {
    const issues: GenerationIssue[] = [];

    if (generated.manifest.structuralPlanId !== generated.wilderness.metadata.structuralPlanId) {
        issues.push(createIssue(seed, 'validation', 'manifest.structural-plan-id', 'Manifest structural plan ID does not match generated wilderness.', {
            id: generated.manifest.structuralPlanId
        }));
    }

    if (generated.manifest.wildernessRealizationId !== generated.wilderness.metadata.realizationId) {
        issues.push(createIssue(seed, 'validation', 'manifest.wilderness-realization-id', 'Manifest wilderness realization ID does not match generated wilderness.', {
            id: generated.manifest.wildernessRealizationId
        }));
    }

    if (generated.manifest.wildernessBiomeId !== generated.wilderness.metadata.biomeId) {
        issues.push(createIssue(seed, 'validation', 'manifest.biome-id', 'Manifest biome ID does not match generated wilderness.', {
            id: generated.manifest.wildernessBiomeId
        }));
    }

    return issues;
};

const validateResolvedContent = (
    seed: string,
    manifest: AdventureManifest
): readonly GenerationIssue[] => {
    const issues: GenerationIssue[] = [];

    if (!fixedAdventure.enemies.some((enemy) => enemy.id === manifest.selectedRegularEnemyId)) {
        issues.push(createIssue(seed, 'content', 'content.enemy.exists', `Unknown enemy: ${manifest.selectedRegularEnemyId}`, { id: manifest.selectedRegularEnemyId }));
    }

    if (!fixedAdventure.bosses.some((boss) => boss.id === manifest.selectedBossId)) {
        issues.push(createIssue(seed, 'content', 'content.boss.exists', `Unknown boss: ${manifest.selectedBossId}`, { id: manifest.selectedBossId }));
    }

    if (!fixedAdventure.weapons.some((weapon) => weapon.id === manifest.selectedWeaponId)) {
        issues.push(createIssue(seed, 'content', 'content.weapon.exists', `Unknown weapon: ${manifest.selectedWeaponId}`, { id: manifest.selectedWeaponId }));
    }

    if (!fixedAdventure.potions.some((potion) => potion.id === manifest.selectedPotionId)) {
        issues.push(createIssue(seed, 'content', 'content.potion.exists', `Unknown potion: ${manifest.selectedPotionId}`, { id: manifest.selectedPotionId }));
    }

    return issues;
};

const validateUniqueRegionIds = (
    seed: string,
    regions: RegionRegistry
): readonly GenerationIssue[] => {
    const ids = Object.values(regions).map((region) => region.id);
    const keys = Object.keys(regions);
    const duplicateIds = getDuplicates(ids);
    const issues = duplicateIds.map((id) => {
        return createIssue(seed, 'validation', 'regions.unique-id', `Duplicate region ID: ${id}`, { regionId: id });
    });

    for (const key of keys) {
        const region = regions[key as RegionId];

        if (region.id !== key) {
            issues.push(createIssue(seed, 'validation', 'regions.key-match', `Region key ${key} contains region ID ${region.id}.`, { regionId: region.id }));
        }
    }

    return issues;
};

const validateUniqueEventIds = (
    seed: string,
    events: readonly EventDefinition[]
): readonly GenerationIssue[] => {
    return getDuplicates(events.map((event) => event.id)).map((id) => {
        return createIssue(seed, 'validation', 'events.unique-id', `Duplicate event ID: ${id}`, { id });
    });
};

const validateTransitions = (
    seed: string,
    adventure: FixedAdventureDefinition
): readonly GenerationIssue[] => {
    const issues: GenerationIssue[] = [];

    for (const event of adventure.events) {
        const transition = event.transition;

        if (transition === undefined) {
            continue;
        }

        const destination = getRegion(adventure.regions, transition.destinationRegionId);
        const entry = destination?.entryPoints[transition.destinationEntryPointId];

        if (destination === null || destination === undefined) {
            issues.push(createIssue(seed, 'validation', 'transition.region-exists', `Transition references missing region: ${event.id}`, { id: event.id }));
            continue;
        }

        if (entry === undefined) {
            issues.push(createIssue(seed, 'validation', 'transition.entry-exists', `Transition references missing entry: ${event.id}`, { id: event.id, regionId: destination.id }));
            continue;
        }

        if (!isValidEntryCoordinate(destination, entry.position)) {
            issues.push(createIssue(seed, 'validation', 'transition.destination-walkable', `Transition destination is not walkable: ${event.id}`, {
                id: event.id,
                regionId: destination.id,
                coordinate: entry.position
            }));
        }
    }

    return issues;
};

const validatePlayerStart = (
    seed: string,
    adventure: FixedAdventureDefinition
): readonly GenerationIssue[] => {
    const region = getRegion(adventure.regions, adventure.startingRegionId);
    const entry = region?.entryPoints[adventure.startingEntryPointId];

    if (region === null || region === undefined || entry === undefined || !isValidEntryCoordinate(region, entry.position)) {
        return [createIssue(seed, 'validation', 'player-start.valid', 'Player start is missing or not walkable.', {
            regionId: adventure.startingRegionId,
            coordinate: entry?.position
        })];
    }

    return [];
};

const validateRegionProgression = (
    seed: string,
    adventure: FixedAdventureDefinition
): readonly GenerationIssue[] => {
    const requiredRoute = [
        ['town', 'wilderness'],
        ['wilderness', 'dungeon'],
        ['dungeon', 'boss-room']
    ] as const;
    const issues: GenerationIssue[] = [];

    for (const [from, to] of requiredRoute) {
        if (!regionHasTransitionTo(adventure, from, to)) {
            issues.push(createIssue(seed, 'validation', 'progression.transition-exists', `Missing progression transition: ${from} -> ${to}`, { regionId: from }));
        }
    }

    if (!isBossRoomReachable(seed, adventure)) {
        issues.push(createIssue(seed, 'validation', 'progression.boss-room-reachable', 'Boss room is not reachable from player start.'));
    }

    return issues;
};

const validateLocalRequiredPaths = (
    seed: string,
    adventure: FixedAdventureDefinition
): readonly GenerationIssue[] => {
    const issues: GenerationIssue[] = [];
    const checks = [
        { regionId: 'town' as const, fromEntry: 'start', eventId: 'town-to-wilderness' },
        { regionId: 'wilderness' as const, fromEntry: 'fromTown', eventId: 'wilderness-to-dungeon' },
        { regionId: 'dungeon' as const, fromEntry: 'fromWilderness', eventId: 'dungeon-to-boss' },
        { regionId: 'boss-room' as const, fromEntry: 'fromDungeon', eventId: 'boss-battle' }
    ];

    for (const check of checks) {
        const region = getRegion(adventure.regions, check.regionId);
        const start = region?.entryPoints[check.fromEntry]?.position;
        const target = region === null ? null : findTileEventPosition(region.tileMap, check.eventId);

        if (region === null || start === undefined || target === null || !isTileReachable(region.tileMap, start, target)) {
            issues.push(createIssue(seed, 'validation', 'local-path.required-reachable', `Required local path is not reachable: ${check.regionId}:${check.eventId}`, {
                regionId: check.regionId,
                coordinate: target ?? start,
                id: check.eventId
            }));
        }
    }

    return issues;
};

const validateContentReferences = (
    seed: string,
    adventure: FixedAdventureDefinition
): readonly GenerationIssue[] => {
    const issues: GenerationIssue[] = [];
    const enemyIds = new Set(adventure.enemies.map((enemy) => enemy.id));
    const bossIds = new Set(adventure.bosses.map((boss) => boss.id));

    if (!adventure.weapons.some((weapon) => weapon.id === adventure.startingWeaponId)) {
        issues.push(createIssue(seed, 'validation', 'content.weapon-reference', `Unknown weapon: ${adventure.startingWeaponId}`, { id: adventure.startingWeaponId }));
    }

    if (!adventure.potions.some((potion) => potion.id === adventure.potionId)) {
        issues.push(createIssue(seed, 'validation', 'content.potion-reference', `Unknown potion: ${adventure.potionId}`, { id: adventure.potionId }));
    }

    for (const event of adventure.events) {
        if (event.type === 'battle') {
            if (event.enemyId === undefined || (!enemyIds.has(event.enemyId) && !bossIds.has(event.enemyId))) {
                issues.push(createIssue(seed, 'validation', 'content.enemy-reference', `Unknown battle enemy: ${event.id}`, { id: event.enemyId ?? event.id }));
            }
        }
    }

    return issues;
};

const validateBossVictory = (
    seed: string,
    adventure: FixedAdventureDefinition
): readonly GenerationIssue[] => {
    const bossIds = new Set(adventure.bosses.map((boss) => boss.id));
    const bossEvents = adventure.events.filter((event) => {
        return event.type === 'battle' && event.enemyId !== undefined && bossIds.has(event.enemyId);
    });

    if (bossEvents.length !== 1) {
        return [createIssue(seed, 'validation', 'victory.exactly-one-boss-event', `Expected exactly one winning boss event, found ${bossEvents.length}.`)];
    }

    const bossEvent = bossEvents[0];

    if (bossEvent === undefined) {
        return [createIssue(seed, 'validation', 'victory.exactly-one-boss-event', 'Expected exactly one winning boss event, found 0.')];
    }

    const bossEventRegion = findRegionContainingEvent(adventure.regions, bossEvent.id);

    if (bossEventRegion === null) {
        return [createIssue(seed, 'validation', 'victory.boss-event-placed', 'Winning boss event is not placed.', { id: bossEvent.id })];
    }

    const start = bossEventRegion.entryPoints.fromDungeon?.position;
    const target = findTileEventPosition(bossEventRegion.tileMap, bossEvent.id);

    if (start === undefined || target === null || !isTileReachable(bossEventRegion.tileMap, start, target)) {
        return [createIssue(seed, 'validation', 'victory.boss-event-reachable', 'Winning boss event is not structurally reachable.', {
            regionId: bossEventRegion.id,
            coordinate: target ?? start,
            id: bossEvent.id
        })];
    }

    return [];
};

const validatePotionOpportunities = (
    seed: string,
    adventure: FixedAdventureDefinition
): readonly GenerationIssue[] => {
    const obtainableEvents = adventure.events.filter((event) => {
        return event.type === 'potion-pickup' || event.type === 'heal';
    });
    const reachableObtainable = obtainableEvents.filter((event) => {
        const region = findRegionContainingEvent(adventure.regions, event.id);

        if (region === null) {
            return false;
        }

        const target = findTileEventPosition(region.tileMap, event.id);

        return target !== null && Object.values(region.entryPoints).some((entry) => {
            return isTileReachable(region.tileMap, entry.position, target);
        });
    });

    if (reachableObtainable.length < 2) {
        return [createIssue(seed, 'validation', 'balance.resources-obtainable', 'Expected at least two reachable healing or potion opportunities.')];
    }

    return [];
};

const validateRequiredEventOverlap = (
    seed: string,
    regions: RegionRegistry
): readonly GenerationIssue[] => {
    const issues: GenerationIssue[] = [];

    for (const region of Object.values(regions)) {
        const occupied = new Map<string, string>();

        for (const row of region.tileMap.tiles) {
            for (const tile of row) {
                if (tile.eventId === undefined) {
                    continue;
                }

                if (occupied.has(tile.eventId)) {
                    issues.push(createIssue(seed, 'validation', 'events.placed-once', `Event is placed multiple times: ${tile.eventId}`, {
                        regionId: region.id,
                        id: tile.eventId
                    }));
                }

                occupied.set(tile.eventId, tile.eventId);
            }
        }
    }

    return issues;
};

const isBossRoomReachable = (
    _seed: string,
    adventure: FixedAdventureDefinition
): boolean => {
    const startRegion = adventure.startingRegionId;
    const visited = new Set<RegionId>();
    const queue: RegionId[] = [startRegion];

    while (queue.length > 0) {
        const regionId = queue.shift();

        if (regionId === undefined || visited.has(regionId)) {
            continue;
        }

        visited.add(regionId);

        if (regionId === 'boss-room') {
            return true;
        }

        for (const event of getPlacedEvents(adventure.regions, adventure.events, regionId)) {
            const destination = event.transition?.destinationRegionId;

            if (destination !== undefined && !visited.has(destination)) {
                queue.push(destination);
            }
        }
    }

    return false;
};

const regionHasTransitionTo = (
    adventure: FixedAdventureDefinition,
    from: RegionId,
    to: RegionId
): boolean => {
    return getPlacedEvents(adventure.regions, adventure.events, from).some((event) => {
        return event.transition?.destinationRegionId === to;
    });
};

const getPlacedEvents = (
    regions: RegionRegistry,
    events: readonly EventDefinition[],
    regionId: RegionId
): readonly EventDefinition[] => {
    const region = getRegion(regions, regionId);

    if (region === null) {
        return [];
    }

    const eventById = new Map(events.map((event) => [event.id, event]));
    const placed: EventDefinition[] = [];

    for (const row of region.tileMap.tiles) {
        for (const tile of row) {
            if (tile.eventId !== undefined) {
                const event = eventById.get(tile.eventId);

                if (event !== undefined) {
                    placed.push(event);
                }
            }
        }
    }

    return placed;
};

const findRegionContainingEvent = (
    regions: RegionRegistry,
    eventId: string
) => {
    return Object.values(regions).find((region) => {
        return findTileEventPosition(region.tileMap, eventId) !== null;
    }) ?? null;
};

const findTileEventPosition = (
    tileMap: FixedAdventureDefinition['regions'][RegionId]['tileMap'],
    eventId: string
): GridPosition | null => {
    for (let y = 0; y < tileMap.height; y += 1) {
        for (let x = 0; x < tileMap.width; x += 1) {
            if (tileMap.tiles[y]?.[x]?.eventId === eventId) {
                return { x, y };
            }
        }
    }

    return null;
};

const getDuplicates = <T>(items: readonly T[]): T[] => {
    const seen = new Set<T>();
    const duplicates = new Set<T>();

    for (const item of items) {
        if (seen.has(item)) {
            duplicates.add(item);
        }

        seen.add(item);
    }

    return [...duplicates];
};

const failureFromMessages = (
    seed: string,
    stage: GenerationStage,
    rule: string,
    messages: readonly string[],
    regionId?: RegionId,
    attempt?: number
): GenerationFailure => ({
    ok: false,
    seed,
    issues: messages.map((message) => createIssue(seed, stage, rule, message, { regionId, attempt }))
});

const createIssue = (
    seed: string,
    stage: GenerationStage,
    rule: string,
    message: string,
    details: {
        readonly regionId?: RegionId;
        readonly attempt?: number;
        readonly coordinate?: GridPosition;
        readonly id?: string;
    } = {}
): GenerationIssue => ({
    seed,
    stage,
    rule,
    message,
    ...details
});

const deepFreeze = <T>(value: T): T => {
    if (value === null || typeof value !== 'object' || Object.isFrozen(value)) {
        return value;
    }

    for (const property of Object.values(value as Record<string, unknown>)) {
        deepFreeze(property);
    }

    return Object.freeze(value);
};
