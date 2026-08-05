import { PixelPosition, GridPosition, gridToPixel } from './grid';
import { TileMap } from './tileMap';

export interface PixelDimensions {
    readonly width: number;
    readonly height: number;
}

export interface CameraBounds {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
}

export interface WorldViewportLayout {
    readonly mapPixelDimensions: PixelDimensions;
    readonly viewportDimensions: PixelDimensions;
    readonly mapOffset: PixelPosition;
    readonly cameraBounds: CameraBounds;
    readonly exceedsViewport: {
        readonly x: boolean;
        readonly y: boolean;
    };
}

export const EXPLORATION_CAMERA_ZOOM = 1.6;

export const getExplorationCameraZoomForRegion = (_regionId: string): number => {
    return EXPLORATION_CAMERA_ZOOM;
};

export const getZoomedViewportDimensions = (
    viewport: PixelDimensions,
    zoom: number
): PixelDimensions => ({
    width: viewport.width / zoom,
    height: viewport.height / zoom
});

export const getVisibleTileCoverage = (
    viewport: PixelDimensions,
    tileSize: number,
    zoom: number
): { readonly x: number; readonly y: number } => ({
    x: viewport.width / zoom / tileSize,
    y: viewport.height / zoom / tileSize
});

export const getMapPixelDimensions = (
    map: Pick<TileMap, 'width' | 'height'>,
    tileSize: number
): PixelDimensions => ({
    width: map.width * tileSize,
    height: map.height * tileSize
});

export const isMapLargerThanViewport = (
    mapPixels: PixelDimensions,
    viewport: PixelDimensions
): { readonly x: boolean; readonly y: boolean } => ({
    x: mapPixels.width > viewport.width,
    y: mapPixels.height > viewport.height
});

export const getCenteredMapOffset = (
    mapPixels: PixelDimensions,
    viewport: PixelDimensions
): PixelPosition => ({
    x: Math.max(0, (viewport.width - mapPixels.width) / 2),
    y: Math.max(0, (viewport.height - mapPixels.height) / 2)
});

export const getCameraBounds = (
    mapPixels: PixelDimensions,
    viewport: PixelDimensions
): CameraBounds => ({
    x: 0,
    y: 0,
    width: Math.max(mapPixels.width, viewport.width),
    height: Math.max(mapPixels.height, viewport.height)
});

export const getWorldViewportLayout = (
    map: Pick<TileMap, 'width' | 'height'>,
    tileSize: number,
    viewport: PixelDimensions
): WorldViewportLayout => {
    const mapPixelDimensions = getMapPixelDimensions(map, tileSize);

    return {
        mapPixelDimensions,
        viewportDimensions: viewport,
        mapOffset: getCenteredMapOffset(mapPixelDimensions, viewport),
        cameraBounds: getCameraBounds(mapPixelDimensions, viewport),
        exceedsViewport: isMapLargerThanViewport(mapPixelDimensions, viewport)
    };
};

export const gridToWorldPixel = (
    position: GridPosition,
    tileSize: number,
    layout: Pick<WorldViewportLayout, 'mapOffset'>
): PixelPosition => {
    return gridToPixel(position, tileSize, layout.mapOffset);
};

export const clampCameraScroll = (
    desiredScroll: PixelPosition,
    viewport: PixelDimensions,
    bounds: CameraBounds
): PixelPosition => ({
    x: clamp(desiredScroll.x, bounds.x, bounds.x + bounds.width - viewport.width),
    y: clamp(desiredScroll.y, bounds.y, bounds.y + bounds.height - viewport.height)
});

export const getCameraScrollForTarget = (
    targetWorldPosition: PixelPosition,
    layout: WorldViewportLayout
): PixelPosition => {
    return clampCameraScroll({
        x: targetWorldPosition.x - layout.viewportDimensions.width / 2,
        y: targetWorldPosition.y - layout.viewportDimensions.height / 2
    }, layout.viewportDimensions, layout.cameraBounds);
};

const clamp = (value: number, min: number, max: number): number => {
    if (max <= min) {
        return min;
    }

    return Math.max(min, Math.min(max, value));
};
