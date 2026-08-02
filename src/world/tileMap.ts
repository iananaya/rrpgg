import { GridPosition } from './grid';

export type TileKind = 'floor' | 'wall';

export interface Tile {
    readonly kind: TileKind;
    readonly walkable: boolean;
}

// Tile rows are indexed as tiles[y][x]: y selects the row, x selects the column.
export interface TileMap {
    readonly width: number;
    readonly height: number;
    readonly tiles: readonly (readonly Tile[])[];
}

export const floorTile: Tile = {
    kind: 'floor',
    walkable: true
};

export const wallTile: Tile = {
    kind: 'wall',
    walkable: false
};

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

const tileForSymbol = (symbol: string): Tile => {
    switch (symbol) {
        case '.':
            return floorTile;
        case '#':
            return wallTile;
        default:
            throw new Error(`Unknown tile symbol: ${symbol}`);
    }
};

export const createTileMapFromRows = (rows: readonly string[]): TileMap => {
    const width = rows[0]?.length ?? 0;
    const height = rows.length;
    const map: TileMap = {
        width,
        height,
        tiles: rows.map((row) => [...row].map(tileForSymbol))
    };

    if (!isRectangularTileMap(map)) {
        throw new Error('Tile map rows must be rectangular and non-empty.');
    }

    return map;
};
