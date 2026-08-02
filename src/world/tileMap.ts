import { GridPosition } from './grid';

export type TileKind = 'floor' | 'wall';

export interface Tile {
    readonly kind: TileKind;
    readonly walkable: boolean;
    readonly eventId?: string;
}

// Tile rows are indexed as tiles[y][x]: y selects the row, x selects the column.
export interface TileMap {
    readonly width: number;
    readonly height: number;
    readonly tiles: readonly (readonly Tile[])[];
}

export const floorTile = (eventId?: string): Tile => ({
    kind: 'floor',
    walkable: true,
    ...(eventId === undefined ? {} : { eventId })
});

export const wallTile = (): Tile => ({
    kind: 'wall',
    walkable: false
});

export const isInsideMap = (map: TileMap, position: GridPosition): boolean => {
    return position.x >= 0
        && position.y >= 0
        && position.x < map.width
        && position.y < map.height;
};

export const getTile = (map: TileMap, position: GridPosition): Tile | null => {
    if (!isInsideMap(map, position)) {
        return null;
    }

    return map.tiles[position.y]?.[position.x] ?? null;
};

export const isWalkableTile = (map: TileMap, position: GridPosition): boolean => {
    return getTile(map, position)?.walkable ?? false;
};

export const isRectangularTileMap = (map: TileMap): boolean => {
    return map.height === map.tiles.length
        && map.width > 0
        && map.height > 0
        && map.tiles.every((row) => row.length === map.width);
};

const eventKey = (position: GridPosition): string => `${position.x},${position.y}`;

const tileForSymbol = (symbol: string, eventId?: string): Tile => {
    switch (symbol) {
        case '.':
            return floorTile(eventId);
        case '#':
            if (eventId !== undefined) {
                throw new Error('Wall tiles cannot reference events.');
            }

            return wallTile();
        default:
            throw new Error(`Unknown tile symbol: ${symbol}`);
    }
};

export const createTileMapFromRows = (
    rows: readonly string[],
    eventRefs: ReadonlyMap<string, string> = new Map()
): TileMap => {
    const width = rows[0]?.length ?? 0;
    const height = rows.length;
    const map: TileMap = {
        width,
        height,
        tiles: rows.map((row, y) => [...row].map((symbol, x) => {
            return tileForSymbol(symbol, eventRefs.get(eventKey({ x, y })));
        }))
    };

    if (!isRectangularTileMap(map)) {
        throw new Error('Tile map rows must be rectangular and non-empty.');
    }

    return map;
};
