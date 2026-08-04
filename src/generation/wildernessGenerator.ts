import { EventDefinition } from '../systems/events';
import { isRectangularTileMap, TileMap, wallTile, floorTile, getTile, isInsideMap } from '../world/tileMap';
import { GridPosition } from '../world/grid';
import { findReachableTiles, isTileReachable } from '../world/pathfinding';
import { RegionDefinition } from '../world/region';
import { regions } from '../content/regions';
import { createSeededRandom, SeededRandom } from './seededRandom';

const WILDERNESS_WIDTH = 40;
const WILDERNESS_HEIGHT = 30;
const MAX_GENERATION_ATTEMPTS = 20;

const TOWN_TRANSITION_EVENT_ID = 'wilderness-to-town';
const DUNGEON_TRANSITION_EVENT_ID = 'wilderness-to-dungeon';
const ENEMY_EVENT_ID = 'wilderness-battle';
const POTION_EVENT_ID = 'wilderness-potion';
const MESSAGE_EVENT_ID = 'wilderness-warning';

const middleRow = Math.floor(WILDERNESS_HEIGHT / 2);
const townTransitionCoordinate: GridPosition = { x: 1, y: middleRow };
const townEntryCoordinate: GridPosition = { x: 2, y: middleRow };
const dungeonEntryCoordinate: GridPosition = { x: WILDERNESS_WIDTH - 3, y: middleRow };
const dungeonTransitionCoordinate: GridPosition = { x: WILDERNESS_WIDTH - 2, y: middleRow };

export interface WildernessEventCoordinates {
    readonly enemy: GridPosition;
    readonly potion: GridPosition;
    readonly message: GridPosition;
}

export interface GeneratedWilderness {
    readonly region: RegionDefinition;
    readonly metadata: {
        readonly attemptCount: number;
        readonly entranceCoordinate: GridPosition;
        readonly exitCoordinate: GridPosition;
        readonly eventCoordinates: WildernessEventCoordinates;
        readonly width: number;
        readonly height: number;
    };
}

export interface WildernessValidationResult {
    readonly valid: boolean;
    readonly errors: readonly string[];
}

export const generateWilderness = (seed: string): GeneratedWilderness => {
    const errors: string[] = [];

    for (let attempt = 1; attempt <= MAX_GENERATION_ATTEMPTS; attempt += 1) {
        const random = createSeededRandom(`${seed}:wilderness:${attempt}`);
        const generated = generateWildernessAttempt(random, attempt);
        const validation = validateGeneratedWilderness(generated);

        if (validation.valid) {
            return generated;
        }

        errors.push(`Attempt ${attempt}: ${validation.errors.join('; ')}`);
    }

    throw new Error(`Wilderness generation failed after ${MAX_GENERATION_ATTEMPTS} attempts.\n${errors.join('\n')}`);
};

export const validateGeneratedWilderness = (
    generated: GeneratedWilderness
): WildernessValidationResult => {
    const errors: string[] = [];
    const map = generated.region.tileMap;
    const requiredEvents = new Map<string, GridPosition>([
        [TOWN_TRANSITION_EVENT_ID, townTransitionCoordinate],
        [DUNGEON_TRANSITION_EVENT_ID, dungeonTransitionCoordinate],
        [ENEMY_EVENT_ID, generated.metadata.eventCoordinates.enemy],
        [POTION_EVENT_ID, generated.metadata.eventCoordinates.potion],
        [MESSAGE_EVENT_ID, generated.metadata.eventCoordinates.message]
    ]);

    if (!isRectangularTileMap(map)) {
        errors.push('Wilderness map must be rectangular.');
    }

    if (map.width !== generated.metadata.width || map.height !== generated.metadata.height) {
        errors.push('Wilderness metadata dimensions must match the tile map.');
    }

    const interiorTiles = map.tiles.flatMap((row, y) => row.map((tile, x) => ({ tile, position: { x, y } })))
        .filter(({ position }) => isInterior(position));
    const interiorWalkableCount = interiorTiles.filter(({ tile }) => tile.walkable).length;
    const interiorWallCount = interiorTiles.length - interiorWalkableCount;

    if (interiorWallCount < 8) {
        errors.push('Wilderness must contain nonwalkable interior obstacles.');
    }

    if (interiorWalkableCount < 36) {
        errors.push('Wilderness must contain enough open space to navigate comfortably.');
    }

    if (!isWalkable(map, generated.metadata.entranceCoordinate)) {
        errors.push('Wilderness entrance must be walkable.');
    }

    if (!isWalkable(map, generated.metadata.exitCoordinate)) {
        errors.push('Wilderness exit must be walkable.');
    }

    if (!isTileReachable(map, generated.metadata.entranceCoordinate, generated.metadata.exitCoordinate)) {
        errors.push('Wilderness entrance must reach the dungeon exit.');
    }

    const occupied = new Set<string>();
    const requiredEventIds = new Set<string>();

    for (const [eventId, position] of requiredEvents) {
        const key = positionKey(position);

        if (requiredEventIds.has(eventId)) {
            errors.push(`Required event ID is duplicated: ${eventId}`);
        }

        requiredEventIds.add(eventId);

        if (!isInsideMap(map, position)) {
            errors.push(`Required event is out of bounds: ${eventId}`);
            continue;
        }

        if (occupied.has(key)) {
            errors.push(`Required spaces overlap at ${key}.`);
        }

        occupied.add(key);

        if (!isWalkable(map, position)) {
            errors.push(`Required event is not on a walkable tile: ${eventId}`);
        }

        if (!isTileReachable(map, generated.metadata.entranceCoordinate, position)) {
            errors.push(`Required event is unreachable: ${eventId}`);
        }

        if (getTile(map, position)?.eventId !== eventId) {
            errors.push(`Required event tile does not reference ${eventId}.`);
        }
    }

    if (samePosition(generated.metadata.eventCoordinates.enemy, generated.metadata.entranceCoordinate)) {
        errors.push('Enemy event must not be placed on the starting tile.');
    }

    if (getTile(map, generated.metadata.exitCoordinate)?.eventId !== DUNGEON_TRANSITION_EVENT_ID) {
        errors.push('Dungeon exit must not be blocked by another event.');
    }

    for (let x = 0; x < map.width; x += 1) {
        if (isWalkable(map, { x, y: 0 }) || isWalkable(map, { x, y: map.height - 1 })) {
            errors.push('Wilderness north and south borders must remain blocked.');
            break;
        }
    }

    for (let y = 0; y < map.height; y += 1) {
        if (isWalkable(map, { x: 0, y }) || isWalkable(map, { x: map.width - 1, y })) {
            errors.push('Wilderness west and east borders must remain blocked.');
            break;
        }
    }

    return {
        valid: errors.length === 0,
        errors
    };
};

export const renderWildernessAscii = (generated: GeneratedWilderness): string => {
    const eventSymbols = new Map<string, string>([
        [TOWN_TRANSITION_EVENT_ID, 'S'],
        [DUNGEON_TRANSITION_EVENT_ID, 'X'],
        [ENEMY_EVENT_ID, 'E'],
        [POTION_EVENT_ID, 'P'],
        [MESSAGE_EVENT_ID, 'M']
    ]);

    return generated.region.tileMap.tiles.map((row) => {
        return row.map((tile) => {
            if (tile.eventId !== undefined) {
                return eventSymbols.get(tile.eventId) ?? '?';
            }

            return tile.walkable ? '.' : '#';
        }).join('');
    }).join('\n');
};

const generateWildernessAttempt = (
    random: SeededRandom,
    attemptCount: number
): GeneratedWilderness => {
    const open = createBlockedGrid();
    const path = carveGuaranteedPath(open, random);

    expandPath(open, path, random);
    addComfortableClearings(open);

    const temporaryMap = buildTileMap(open, new Map());
    const reachableTiles = [...findReachableTiles(temporaryMap, townEntryCoordinate)]
        .map(parsePositionKey)
        .filter((position) => isEventCandidate(position));
    const eventCoordinates = chooseEventCoordinates(reachableTiles, random);
    const eventRefs = new Map<string, string>([
        [positionKey(townTransitionCoordinate), TOWN_TRANSITION_EVENT_ID],
        [positionKey(dungeonTransitionCoordinate), DUNGEON_TRANSITION_EVENT_ID],
        [positionKey(eventCoordinates.enemy), ENEMY_EVENT_ID],
        [positionKey(eventCoordinates.potion), POTION_EVENT_ID],
        [positionKey(eventCoordinates.message), MESSAGE_EVENT_ID]
    ]);
    const tileMap = buildTileMap(open, eventRefs);

    return {
        region: {
            ...regions.wilderness,
            tileMap,
            entryPoints: {
                fromTown: { position: townEntryCoordinate, facing: 'right' },
                fromDungeon: { position: dungeonEntryCoordinate, facing: 'left' }
            }
        },
        metadata: {
            attemptCount,
            entranceCoordinate: townEntryCoordinate,
            exitCoordinate: dungeonTransitionCoordinate,
            eventCoordinates,
            width: WILDERNESS_WIDTH,
            height: WILDERNESS_HEIGHT
        }
    };
};

const createBlockedGrid = (): boolean[][] => {
    return Array.from({ length: WILDERNESS_HEIGHT }, () => {
        return Array.from({ length: WILDERNESS_WIDTH }, () => false);
    });
};

const carveGuaranteedPath = (
    open: boolean[][],
    random: SeededRandom
): GridPosition[] => {
    const path: GridPosition[] = [];
    let current: GridPosition = { ...townTransitionCoordinate };
    const waypoints: GridPosition[] = [
        { x: random.integer(6, 11), y: random.integer(3, WILDERNESS_HEIGHT - 4) },
        { x: random.integer(16, 23), y: random.integer(3, WILDERNESS_HEIGHT - 4) },
        { x: random.integer(28, 34), y: random.integer(3, WILDERNESS_HEIGHT - 4) },
        dungeonTransitionCoordinate
    ];

    markOpen(open, current, path);

    for (const waypoint of waypoints) {
        while (current.x !== waypoint.x) {
            current = {
                x: current.x + Math.sign(waypoint.x - current.x),
                y: current.y
            };
            markOpen(open, current, path);
        }

        while (current.y !== waypoint.y) {
            current = {
                x: current.x,
                y: current.y + Math.sign(waypoint.y - current.y)
            };
            markOpen(open, current, path);
        }
    }

    markOpen(open, townEntryCoordinate, path);
    markOpen(open, dungeonEntryCoordinate, path);

    return path;
};

const expandPath = (
    open: boolean[][],
    path: readonly GridPosition[],
    random: SeededRandom
): void => {
    for (const position of path) {
        for (const neighbor of getCardinalNeighbors(position)) {
            if (isInterior(neighbor) && random.nextFloat() < 0.66) {
                markOpen(open, neighbor);
            }
        }

        if (random.nextFloat() < 0.34) {
            const roomWidth = random.integer(2, 4);
            const roomHeight = random.integer(2, 3);

            for (let y = position.y - 1; y < position.y - 1 + roomHeight; y += 1) {
                for (let x = position.x - 1; x < position.x - 1 + roomWidth; x += 1) {
                    const target = { x, y };

                    if (isInterior(target)) {
                        markOpen(open, target);
                    }
                }
            }
        }
    }
};

const addComfortableClearings = (open: boolean[][]): void => {
    for (const position of [
        townTransitionCoordinate,
        townEntryCoordinate,
        dungeonEntryCoordinate,
        dungeonTransitionCoordinate
    ]) {
        markOpen(open, position);

        for (const neighbor of getCardinalNeighbors(position)) {
            if (isInterior(neighbor)) {
                markOpen(open, neighbor);
            }
        }
    }
};

const chooseEventCoordinates = (
    reachableTiles: readonly GridPosition[],
    random: SeededRandom
): WildernessEventCoordinates => {
    const shuffled = random.shuffle(reachableTiles);

    return {
        enemy: shuffled[0] ?? { x: 6, y: 5 },
        potion: shuffled[1] ?? { x: 8, y: 5 },
        message: shuffled[2] ?? { x: 10, y: 5 }
    };
};

const buildTileMap = (
    open: readonly (readonly boolean[])[],
    eventRefs: ReadonlyMap<string, string>
): TileMap => ({
    width: WILDERNESS_WIDTH,
    height: WILDERNESS_HEIGHT,
    tiles: open.map((row, y) => row.map((isOpen, x) => {
        return isOpen ? floorTile(eventRefs.get(positionKey({ x, y }))) : wallTile();
    }))
});

const markOpen = (
    open: boolean[][],
    position: GridPosition,
    path?: GridPosition[]
): void => {
    if (!isInteriorOrTransition(position)) {
        return;
    }

    const row = open[position.y];

    if (row === undefined) {
        return;
    }

    row[position.x] = true;

    if (path !== undefined && !path.some((step) => samePosition(step, position))) {
        path.push(position);
    }
};

const isEventCandidate = (position: GridPosition): boolean => {
    return isInterior(position)
        && !samePosition(position, townEntryCoordinate)
        && !samePosition(position, townTransitionCoordinate)
        && !samePosition(position, dungeonEntryCoordinate)
        && !samePosition(position, dungeonTransitionCoordinate);
};

const isInterior = (position: GridPosition): boolean => {
    return position.x > 0
        && position.y > 0
        && position.x < WILDERNESS_WIDTH - 1
        && position.y < WILDERNESS_HEIGHT - 1;
};

const isInteriorOrTransition = (position: GridPosition): boolean => isInterior(position);

const getCardinalNeighbors = (position: GridPosition): readonly GridPosition[] => [
    { x: position.x + 1, y: position.y },
    { x: position.x - 1, y: position.y },
    { x: position.x, y: position.y + 1 },
    { x: position.x, y: position.y - 1 }
];

const isWalkable = (map: TileMap, position: GridPosition): boolean => {
    return getTile(map, position)?.walkable ?? false;
};

const samePosition = (first: GridPosition, second: GridPosition): boolean => {
    return first.x === second.x && first.y === second.y;
};

const positionKey = (position: GridPosition): string => `${position.x},${position.y}`;

const parsePositionKey = (key: string): GridPosition => {
    const [x, y] = key.split(',').map(Number);
    return {
        x: x ?? 0,
        y: y ?? 0
    };
};

export const wildernessRequiredEventIds = [
    ENEMY_EVENT_ID,
    POTION_EVENT_ID,
    MESSAGE_EVENT_ID
] as const satisfies readonly EventDefinition['id'][];
