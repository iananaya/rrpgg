export interface GridPosition {
    readonly x: number;
    readonly y: number;
}

export interface PixelPosition {
    readonly x: number;
    readonly y: number;
}

export interface RoomBounds {
    readonly width: number;
    readonly height: number;
}

export const TILE_SIZE = 32;

export const gridToPixel = (
    position: GridPosition,
    tileSize: number,
    origin: PixelPosition
): PixelPosition => ({
    x: origin.x + position.x * tileSize + tileSize / 2,
    y: origin.y + position.y * tileSize + tileSize / 2
});

export const isBoundaryTile = (position: GridPosition, room: RoomBounds): boolean => {
    return position.x <= 0
        || position.y <= 0
        || position.x >= room.width - 1
        || position.y >= room.height - 1;
};
