export interface GridPosition {
    readonly x: number;
    readonly y: number;
}

export interface PixelPosition {
    readonly x: number;
    readonly y: number;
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
