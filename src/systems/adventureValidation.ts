import { BossArchetype } from '../content/bosses';
import { EnemyArchetype } from '../content/enemies';
import { PotionArchetype, WeaponArchetype } from '../content/items';
import { EventDefinition, findEventById } from './events';
import { RegionId, RegionRegistry, getRegion, isValidEntryCoordinate } from '../world/region';
import { GridPosition } from '../world/grid';
import { isTileReachable } from '../world/pathfinding';

export interface FixedAdventureDefinition {
    readonly regions: RegionRegistry;
    readonly events: readonly EventDefinition[];
    readonly enemies: readonly EnemyArchetype[];
    readonly bosses: readonly BossArchetype[];
    readonly weapons: readonly WeaponArchetype[];
    readonly potions: readonly PotionArchetype[];
    readonly startingRegionId: RegionId;
    readonly startingEntryPointId: string;
    readonly startingWeaponId: string;
    readonly potionId: string;
}

export interface AdventureValidationResult {
    readonly valid: boolean;
    readonly errors: readonly string[];
}

const requiredRegions: readonly RegionId[] = ['town', 'wilderness', 'dungeon', 'boss-room'];

export const validateFixedAdventure = (
    adventure: FixedAdventureDefinition
): AdventureValidationResult => {
    const errors: string[] = [];
    const eventIds = new Set(adventure.events.map((event) => event.id));
    const enemyIds = new Set(adventure.enemies.map((enemy) => enemy.id));
    const bossIds = new Set(adventure.bosses.map((boss) => boss.id));

    for (const regionId of requiredRegions) {
        if (getRegion(adventure.regions, regionId) === null) {
            errors.push(`Missing required region: ${regionId}`);
        }
    }

    const startRegion = getRegion(adventure.regions, adventure.startingRegionId);
    const startEntry = startRegion?.entryPoints[adventure.startingEntryPointId];

    if (startRegion === null || startRegion === undefined || startEntry === undefined) {
        errors.push('Missing player start entry point.');
    } else if (!isValidEntryCoordinate(startRegion, startEntry.position)) {
        errors.push('Player start is not walkable.');
    }

    if (!adventure.weapons.some((weapon) => weapon.id === adventure.startingWeaponId)) {
        errors.push(`Unknown starting weapon: ${adventure.startingWeaponId}`);
    }

    if (!adventure.potions.some((potion) => potion.id === adventure.potionId)) {
        errors.push(`Unknown potion: ${adventure.potionId}`);
    }

    let bossEventRegionId: RegionId | null = null;
    let bossEventExists = false;

    for (const region of Object.values(adventure.regions)) {
        for (let y = 0; y < region.tileMap.height; y += 1) {
            for (let x = 0; x < region.tileMap.width; x += 1) {
                const eventId = region.tileMap.tiles[y]?.[x]?.eventId;

                if (eventId === undefined) {
                    continue;
                }

                if (!eventIds.has(eventId)) {
                    errors.push(`Unknown tile event reference: ${eventId}`);
                    continue;
                }

                const event = findEventById(adventure.events, eventId);

                if (event?.type === 'battle' && event.enemyId !== undefined && bossIds.has(event.enemyId)) {
                    bossEventExists = true;
                    bossEventRegionId = region.id;
                }
            }
        }
    }

    for (const event of adventure.events) {
        if (event.transition !== undefined) {
            const destination = getRegion(adventure.regions, event.transition.destinationRegionId);
            const entry = destination?.entryPoints[event.transition.destinationEntryPointId];

            if (destination === null || destination === undefined) {
                errors.push(`Transition references unknown region: ${event.id}`);
            } else if (entry === undefined) {
                errors.push(`Transition references unknown entry point: ${event.id}`);
            } else if (!isValidEntryCoordinate(destination, entry.position)) {
                errors.push(`Transition destination is not walkable: ${event.id}`);
            }
        }

        if (event.type === 'battle') {
            if (event.enemyId === undefined) {
                errors.push(`Battle event missing enemy: ${event.id}`);
            } else if (!enemyIds.has(event.enemyId) && !bossIds.has(event.enemyId)) {
                errors.push(`Battle event references unknown enemy: ${event.id}`);
            }
        }
    }

    if (!bossEventExists || bossEventRegionId === null) {
        errors.push('Missing boss event.');
    } else if (!isRegionReachable(adventure, bossEventRegionId)) {
        errors.push('Boss event is not reachable through region transitions.');
    }

    errors.push(...validateRequiredReachability(adventure));

    return {
        valid: errors.length === 0,
        errors
    };
};

export const validateRequiredReachability = (
    adventure: FixedAdventureDefinition
): readonly string[] => {
    const errors: string[] = [];
    const enemyIds = new Set(adventure.enemies.map((enemy) => enemy.id));
    const bossIds = new Set(adventure.bosses.map((boss) => boss.id));

    for (const region of Object.values(adventure.regions)) {
        const entryPoints = Object.values(region.entryPoints);

        for (let y = 0; y < region.tileMap.height; y += 1) {
            for (let x = 0; x < region.tileMap.width; x += 1) {
                const eventId = region.tileMap.tiles[y]?.[x]?.eventId;

                if (eventId === undefined) {
                    continue;
                }

                const event = findEventById(adventure.events, eventId);

                if (event === null || !isRequiredReachabilityEvent(event, enemyIds, bossIds)) {
                    continue;
                }

                const target = { x, y };
                const reachableEntry = entryPoints.find((entryPoint) => {
                    return isTileReachable(region.tileMap, entryPoint.position, target);
                });

                if (reachableEntry === undefined) {
                    errors.push(formatReachabilityError(
                        region.id,
                        entryPoints[0]?.position ?? { x: -1, y: -1 },
                        target,
                        event.id,
                        getReachabilityRule(event, enemyIds, bossIds)
                    ));
                }
            }
        }
    }

    return errors;
};

const isRequiredReachabilityEvent = (
    event: EventDefinition,
    enemyIds: ReadonlySet<string>,
    bossIds: ReadonlySet<string>
): boolean => {
    return event.transition !== undefined
        || event.type === 'heal'
        || event.type === 'potion-pickup'
        || (event.type === 'battle' && event.enemyId !== undefined && (enemyIds.has(event.enemyId) || bossIds.has(event.enemyId)));
};

const getReachabilityRule = (
    event: EventDefinition,
    enemyIds: ReadonlySet<string>,
    bossIds: ReadonlySet<string>
): string => {
    if (event.transition !== undefined) {
        return 'Required transition event must be reachable from a region entry.';
    }

    if (event.type === 'heal' || event.type === 'potion-pickup') {
        return 'Required obtainable event must be reachable from a region entry.';
    }

    if (event.type === 'battle' && event.enemyId !== undefined && bossIds.has(event.enemyId)) {
        return 'Boss event must be reachable from a region entry.';
    }

    if (event.type === 'battle' && event.enemyId !== undefined && enemyIds.has(event.enemyId)) {
        return 'Regular enemy event must be reachable from a region entry.';
    }

    return 'Required event must be reachable from a region entry.';
};

const formatReachabilityError = (
    regionId: RegionId,
    entry: GridPosition,
    target: GridPosition,
    eventId: string,
    rule: string
): string => {
    return `Reachability failed: region=${regionId}, entry=(${entry.x},${entry.y}), target=(${target.x},${target.y}), event=${eventId}, rule=${rule}`;
};

const isRegionReachable = (
    adventure: FixedAdventureDefinition,
    targetRegionId: RegionId
): boolean => {
    const visited = new Set<RegionId>();
    const queue: RegionId[] = [adventure.startingRegionId];

    while (queue.length > 0) {
        const regionId = queue.shift();

        if (regionId === undefined || visited.has(regionId)) {
            continue;
        }

        visited.add(regionId);

        if (regionId === targetRegionId) {
            return true;
        }

        for (const event of getPlacedEvents(adventure, regionId)) {
            const destinationRegionId = event.transition?.destinationRegionId;

            if (destinationRegionId !== undefined && !visited.has(destinationRegionId)) {
                queue.push(destinationRegionId);
            }
        }
    }

    return false;
};

const getPlacedEvents = (
    adventure: FixedAdventureDefinition,
    regionId: RegionId
): EventDefinition[] => {
    const region = getRegion(adventure.regions, regionId);

    if (region === null) {
        return [];
    }

    const events: EventDefinition[] = [];

    for (const row of region.tileMap.tiles) {
        for (const tile of row) {
            if (tile.eventId === undefined) {
                continue;
            }

            const event = findEventById(adventure.events, tile.eventId);

            if (event !== null) {
                events.push(event);
            }
        }
    }

    return events;
};
