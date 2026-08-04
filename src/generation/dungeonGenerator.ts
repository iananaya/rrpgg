import { regions } from '../content/regions';
import { GridPosition } from '../world/grid';
import { findReachableTiles, isTileReachable } from '../world/pathfinding';
import { RegionDefinition } from '../world/region';
import { floorTile, getTile, isInsideMap, isRectangularTileMap, TileMap, wallTile } from '../world/tileMap';
import { createSeededRandom, SeededRandom } from './seededRandom';

const DUNGEON_WIDTH = 22;
const DUNGEON_HEIGHT = 16;
const MAX_GENERATION_ATTEMPTS = 20;

const WILDERNESS_TRANSITION_EVENT_ID = 'dungeon-to-wilderness';
const BOSS_TRANSITION_EVENT_ID = 'dungeon-to-boss';
const POTION_EVENT_ID = 'dungeon-potion';
const WARNING_EVENT_ID = 'dungeon-warning';

export interface DungeonRoom {
    readonly id: 'entrance' | 'intermediate' | 'exit';
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
}

export interface DungeonCorridor {
    readonly from: GridPosition;
    readonly to: GridPosition;
    readonly bend: GridPosition;
}

export interface DungeonEventCoordinates {
    readonly potion: GridPosition;
    readonly warning: GridPosition;
}

export interface GeneratedDungeon {
    readonly region: RegionDefinition;
    readonly metadata: {
        readonly attemptCount: number;
        readonly entranceCoordinate: GridPosition;
        readonly wildernessExitCoordinate: GridPosition;
        readonly bossExitCoordinate: GridPosition;
        readonly eventCoordinates: DungeonEventCoordinates;
        readonly rooms: readonly DungeonRoom[];
        readonly corridors: readonly DungeonCorridor[];
        readonly width: number;
        readonly height: number;
    };
}

export interface DungeonValidationResult {
    readonly valid: boolean;
    readonly errors: readonly string[];
}

export const generateDungeon = (seed: string): GeneratedDungeon => {
    const errors: string[] = [];

    for (let attempt = 1; attempt <= MAX_GENERATION_ATTEMPTS; attempt += 1) {
        const random = createSeededRandom(`${seed}:dungeon:${attempt}`);
        const generated = generateDungeonAttempt(random, attempt);
        const validation = validateGeneratedDungeon(generated);

        if (validation.valid) {
            return generated;
        }

        errors.push(`Attempt ${attempt}: ${validation.errors.join('; ')}`);
    }

    throw new Error(`Dungeon generation failed after ${MAX_GENERATION_ATTEMPTS} attempts.\n${errors.join('\n')}`);
};

export const validateGeneratedDungeon = (
    generated: GeneratedDungeon
): DungeonValidationResult => {
    const errors: string[] = [];
    const map = generated.region.tileMap;
    const rooms = generated.metadata.rooms;
    const requiredSpaces = new Map<string, GridPosition>([
        ['entrance', generated.metadata.entranceCoordinate],
        [WILDERNESS_TRANSITION_EVENT_ID, generated.metadata.wildernessExitCoordinate],
        [BOSS_TRANSITION_EVENT_ID, generated.metadata.bossExitCoordinate],
        [POTION_EVENT_ID, generated.metadata.eventCoordinates.potion],
        [WARNING_EVENT_ID, generated.metadata.eventCoordinates.warning]
    ]);

    if (!isRectangularTileMap(map)) {
        errors.push('Dungeon map must be rectangular.');
    }

    if (map.width !== generated.metadata.width || map.height !== generated.metadata.height) {
        errors.push('Dungeon metadata dimensions must match the tile map.');
    }

    if (rooms.length < 3) {
        errors.push('Dungeon must contain entrance, intermediate, and exit rooms.');
    }

    for (const requiredRoomId of ['entrance', 'intermediate', 'exit'] as const) {
        if (!rooms.some((room) => room.id === requiredRoomId)) {
            errors.push(`Dungeon is missing required room: ${requiredRoomId}`);
        }
    }

    for (const room of rooms) {
        if (!isRoomInBounds(room)) {
            errors.push(`Dungeon room is out of bounds: ${room.id}`);
        }
    }

    for (let index = 0; index < rooms.length; index += 1) {
        const room = rooms[index];

        if (room === undefined) {
            continue;
        }

        for (let otherIndex = index + 1; otherIndex < rooms.length; otherIndex += 1) {
            const otherRoom = rooms[otherIndex];

            if (otherRoom !== undefined && roomsOverlap(room, otherRoom)) {
                errors.push(`Dungeon rooms overlap: ${room.id} and ${otherRoom.id}`);
            }
        }
    }

    for (const room of rooms) {
        for (const position of roomFloorPositions(room)) {
            if (!isWalkable(map, position) || !isTileReachable(map, generated.metadata.entranceCoordinate, position)) {
                errors.push(`Dungeon room floor is disconnected: ${room.id}`);
                break;
            }
        }
    }

    for (const corridor of generated.metadata.corridors) {
        for (const position of corridorPositions(corridor)) {
            if (!isWalkable(map, position)) {
                errors.push(`Dungeon corridor is blocked at ${positionKey(position)}.`);
                break;
            }
        }
    }

    if (!isTileReachable(map, generated.metadata.entranceCoordinate, generated.metadata.bossExitCoordinate)) {
        errors.push('Dungeon entrance must reach the boss exit.');
    }

    const occupied = new Set<string>();

    for (const [spaceId, position] of requiredSpaces) {
        const key = positionKey(position);

        if (!isInsideMap(map, position)) {
            errors.push(`Dungeon required space is out of bounds: ${spaceId}`);
            continue;
        }

        if (occupied.has(key)) {
            errors.push(`Dungeon required spaces overlap at ${key}.`);
        }

        occupied.add(key);

        if (!isWalkable(map, position)) {
            errors.push(`Dungeon required space is not walkable: ${spaceId}`);
        }

        if (!isTileReachable(map, generated.metadata.entranceCoordinate, position)) {
            errors.push(`Dungeon required space is unreachable: ${spaceId}`);
        }
    }

    if (getTile(map, generated.metadata.wildernessExitCoordinate)?.eventId !== WILDERNESS_TRANSITION_EVENT_ID) {
        errors.push('Dungeon wilderness return transition is missing.');
    }

    if (getTile(map, generated.metadata.bossExitCoordinate)?.eventId !== BOSS_TRANSITION_EVENT_ID) {
        errors.push('Dungeon boss-room transition is missing or blocked.');
    }

    if (getTile(map, generated.metadata.eventCoordinates.potion)?.eventId !== POTION_EVENT_ID) {
        errors.push('Dungeon potion event is missing.');
    }

    if (getTile(map, generated.metadata.eventCoordinates.warning)?.eventId !== WARNING_EVENT_ID) {
        errors.push('Dungeon warning event is missing.');
    }

    return {
        valid: errors.length === 0,
        errors
    };
};

export const renderDungeonAscii = (generated: GeneratedDungeon): string => {
    return generated.region.tileMap.tiles.map((row, y) => {
        return row.map((tile, x) => {
            const position = { x, y };

            if (samePosition(position, generated.metadata.entranceCoordinate)) {
                return 'S';
            }

            if (samePosition(position, generated.metadata.bossExitCoordinate)) {
                return 'X';
            }

            switch (tile.eventId) {
                case WILDERNESS_TRANSITION_EVENT_ID:
                    return '<';
                case POTION_EVENT_ID:
                    return 'P';
                case WARNING_EVENT_ID:
                    return 'M';
                default:
                    return tile.walkable ? '.' : '#';
            }
        }).join('');
    }).join('\n');
};

const generateDungeonAttempt = (
    random: SeededRandom,
    attemptCount: number
): GeneratedDungeon => {
    const rooms = createRequiredRooms(random);
    const entranceRoom = getRequiredRoom(rooms, 'entrance');
    const intermediateRoom = getRequiredRoom(rooms, 'intermediate');
    const exitRoom = getRequiredRoom(rooms, 'exit');
    const corridors = [
        createCorridor(roomCenter(entranceRoom), roomCenter(intermediateRoom), random),
        createCorridor(roomCenter(intermediateRoom), roomCenter(exitRoom), random)
    ];
    const open = createBlockedGrid();

    for (const room of rooms) {
        carveRoom(open, room);
    }

    for (const corridor of corridors) {
        carveCorridor(open, corridor);
    }

    const entranceCoordinate = {
        x: entranceRoom.x + 1,
        y: roomCenter(entranceRoom).y
    };
    const wildernessExitCoordinate = {
        x: entranceRoom.x,
        y: roomCenter(entranceRoom).y
    };
    const bossExitCoordinate = {
        x: exitRoom.x + exitRoom.width - 1,
        y: roomCenter(exitRoom).y
    };
    const temporaryMap = buildTileMap(open, new Map());
    const reachableTiles = [...findReachableTiles(temporaryMap, entranceCoordinate)]
        .map(parsePositionKey)
        .filter((position) => isEventCandidate(position, entranceCoordinate, wildernessExitCoordinate, bossExitCoordinate));
    const eventCoordinates = chooseEventCoordinates(reachableTiles, rooms, random);
    const eventRefs = new Map<string, string>([
        [positionKey(wildernessExitCoordinate), WILDERNESS_TRANSITION_EVENT_ID],
        [positionKey(bossExitCoordinate), BOSS_TRANSITION_EVENT_ID],
        [positionKey(eventCoordinates.potion), POTION_EVENT_ID],
        [positionKey(eventCoordinates.warning), WARNING_EVENT_ID]
    ]);

    return {
        region: {
            ...regions.dungeon,
            tileMap: buildTileMap(open, eventRefs),
            entryPoints: {
                fromWilderness: {
                    position: entranceCoordinate,
                    facing: 'right'
                }
            }
        },
        metadata: {
            attemptCount,
            entranceCoordinate,
            wildernessExitCoordinate,
            bossExitCoordinate,
            eventCoordinates,
            rooms,
            corridors,
            width: DUNGEON_WIDTH,
            height: DUNGEON_HEIGHT
        }
    };
};

const createRequiredRooms = (random: SeededRandom): readonly DungeonRoom[] => {
    const entranceHeight = random.integer(4, 5);
    const intermediateHeight = random.integer(4, 5);
    const exitHeight = random.integer(4, 5);

    return [
        {
            id: 'entrance',
            x: 1,
            y: random.integer(2, DUNGEON_HEIGHT - entranceHeight - 2),
            width: 5,
            height: entranceHeight
        },
        {
            id: 'intermediate',
            x: 8,
            y: random.integer(1, DUNGEON_HEIGHT - intermediateHeight - 2),
            width: random.integer(5, 6),
            height: intermediateHeight
        },
        {
            id: 'exit',
            x: 16,
            y: random.integer(2, DUNGEON_HEIGHT - exitHeight - 2),
            width: 5,
            height: exitHeight
        }
    ];
};

const createCorridor = (
    from: GridPosition,
    to: GridPosition,
    random: SeededRandom
): DungeonCorridor => {
    const horizontalFirst = random.nextFloat() < 0.5;

    return {
        from,
        to,
        bend: horizontalFirst ? { x: to.x, y: from.y } : { x: from.x, y: to.y }
    };
};

const createBlockedGrid = (): boolean[][] => {
    return Array.from({ length: DUNGEON_HEIGHT }, () => {
        return Array.from({ length: DUNGEON_WIDTH }, () => false);
    });
};

const carveRoom = (open: boolean[][], room: DungeonRoom): void => {
    for (let y = room.y; y < room.y + room.height; y += 1) {
        for (let x = room.x; x < room.x + room.width; x += 1) {
            markOpen(open, { x, y });
        }
    }
};

const carveCorridor = (open: boolean[][], corridor: DungeonCorridor): void => {
    for (const position of corridorPositions(corridor)) {
        markOpen(open, position);
    }
};

const corridorPositions = (corridor: DungeonCorridor): readonly GridPosition[] => {
    return [
        ...linePositions(corridor.from, corridor.bend),
        ...linePositions(corridor.bend, corridor.to)
    ];
};

const linePositions = (from: GridPosition, to: GridPosition): readonly GridPosition[] => {
    const positions: GridPosition[] = [];
    const stepX = Math.sign(to.x - from.x);
    const stepY = Math.sign(to.y - from.y);
    let current = { ...from };

    positions.push(current);

    while (!samePosition(current, to)) {
        current = {
            x: current.x + stepX,
            y: current.y + stepY
        };
        positions.push(current);
    }

    return positions;
};

const chooseEventCoordinates = (
    reachableTiles: readonly GridPosition[],
    rooms: readonly DungeonRoom[],
    random: SeededRandom
): DungeonEventCoordinates => {
    const intermediateRoom = getRequiredRoom(rooms, 'intermediate');
    const intermediateCandidates = random.shuffle(reachableTiles.filter((position) => isInsideRoom(intermediateRoom, position)));
    const remainingCandidates = random.shuffle(reachableTiles.filter((position) => {
        return !samePosition(position, intermediateCandidates[0] ?? { x: -1, y: -1 });
    }));

    return {
        warning: intermediateCandidates[0] ?? remainingCandidates[0] ?? { x: 10, y: 5 },
        potion: remainingCandidates[0] ?? { x: 4, y: 5 }
    };
};

const buildTileMap = (
    open: readonly (readonly boolean[])[],
    eventRefs: ReadonlyMap<string, string>
): TileMap => ({
    width: DUNGEON_WIDTH,
    height: DUNGEON_HEIGHT,
    tiles: open.map((row, y) => row.map((isOpen, x) => {
        return isOpen ? floorTile(eventRefs.get(positionKey({ x, y }))) : wallTile();
    }))
});

const markOpen = (open: boolean[][], position: GridPosition): void => {
    if (!isInsideGridInterior(position)) {
        return;
    }

    const row = open[position.y];

    if (row === undefined) {
        return;
    }

    row[position.x] = true;
};

const getRequiredRoom = (
    rooms: readonly DungeonRoom[],
    roomId: DungeonRoom['id']
): DungeonRoom => {
    const room = rooms.find((candidate) => candidate.id === roomId);

    if (room === undefined) {
        throw new Error(`Missing generated dungeon room: ${roomId}`);
    }

    return room;
};

const roomCenter = (room: DungeonRoom): GridPosition => ({
    x: room.x + Math.floor(room.width / 2),
    y: room.y + Math.floor(room.height / 2)
});

const roomFloorPositions = (room: DungeonRoom): readonly GridPosition[] => {
    const positions: GridPosition[] = [];

    for (let y = room.y; y < room.y + room.height; y += 1) {
        for (let x = room.x; x < room.x + room.width; x += 1) {
            positions.push({ x, y });
        }
    }

    return positions;
};

const isRoomInBounds = (room: DungeonRoom): boolean => {
    return room.x > 0
        && room.y > 0
        && room.x + room.width < DUNGEON_WIDTH
        && room.y + room.height < DUNGEON_HEIGHT;
};

const roomsOverlap = (first: DungeonRoom, second: DungeonRoom): boolean => {
    return first.x < second.x + second.width
        && first.x + first.width > second.x
        && first.y < second.y + second.height
        && first.y + first.height > second.y;
};

const isInsideRoom = (room: DungeonRoom, position: GridPosition): boolean => {
    return position.x >= room.x
        && position.x < room.x + room.width
        && position.y >= room.y
        && position.y < room.y + room.height;
};

const isInsideGridInterior = (position: GridPosition): boolean => {
    return position.x > 0
        && position.y > 0
        && position.x < DUNGEON_WIDTH - 1
        && position.y < DUNGEON_HEIGHT - 1;
};

const isEventCandidate = (
    position: GridPosition,
    entranceCoordinate: GridPosition,
    wildernessExitCoordinate: GridPosition,
    bossExitCoordinate: GridPosition
): boolean => {
    return isInsideGridInterior(position)
        && !samePosition(position, entranceCoordinate)
        && !samePosition(position, wildernessExitCoordinate)
        && !samePosition(position, bossExitCoordinate);
};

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
