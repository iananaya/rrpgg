import { describe, expect, it } from 'vitest';
import {
    clampCameraScroll,
    getCameraBounds,
    getCameraScrollForTarget,
    getCenteredMapOffset,
    getMapPixelDimensions,
    getWorldViewportLayout,
    gridToWorldPixel,
    isMapLargerThanViewport
} from '../src/world/camera';
import { GridPosition } from '../src/world/grid';

const viewport = { width: 1024, height: 768 };

describe('world camera helpers', () => {
    it('calculates map pixel dimensions from tile dimensions', () => {
        expect(getMapPixelDimensions({ width: 40, height: 30 }, 32)).toEqual({
            width: 1280,
            height: 960
        });
    });

    it('detects larger, equal, and smaller maps relative to the viewport', () => {
        expect(isMapLargerThanViewport({ width: 1280, height: 960 }, viewport)).toEqual({
            x: true,
            y: true
        });
        expect(isMapLargerThanViewport(viewport, viewport)).toEqual({
            x: false,
            y: false
        });
        expect(isMapLargerThanViewport({ width: 512, height: 384 }, viewport)).toEqual({
            x: false,
            y: false
        });
    });

    it('centers maps that are smaller than the viewport', () => {
        expect(getCenteredMapOffset({ width: 512, height: 384 }, viewport)).toEqual({
            x: 256,
            y: 192
        });
    });

    it('keeps larger map origins at world zero', () => {
        expect(getCenteredMapOffset({ width: 1280, height: 960 }, viewport)).toEqual({
            x: 0,
            y: 0
        });
    });

    it('uses at least viewport-sized camera bounds', () => {
        expect(getCameraBounds({ width: 512, height: 384 }, viewport)).toEqual({
            x: 0,
            y: 0,
            width: 1024,
            height: 768
        });
        expect(getCameraBounds({ width: 1280, height: 960 }, viewport)).toEqual({
            x: 0,
            y: 0,
            width: 1280,
            height: 960
        });
    });

    it('clamps camera scroll inside bounds', () => {
        const bounds = { x: 0, y: 0, width: 1280, height: 960 };

        expect(clampCameraScroll({ x: -50, y: -20 }, viewport, bounds)).toEqual({
            x: 0,
            y: 0
        });
        expect(clampCameraScroll({ x: 400, y: 300 }, viewport, bounds)).toEqual({
            x: 256,
            y: 192
        });
    });

    it('centers the camera on a target when possible', () => {
        const layout = getWorldViewportLayout({ width: 40, height: 30 }, 32, viewport);

        expect(getCameraScrollForTarget({ x: 640, y: 480 }, layout)).toEqual({
            x: 128,
            y: 96
        });
    });

    it('clamps expected scroll near every edge', () => {
        const layout = getWorldViewportLayout({ width: 40, height: 30 }, 32, viewport);

        expect(getCameraScrollForTarget({ x: 32, y: 480 }, layout)).toEqual({
            x: 0,
            y: 96
        });
        expect(getCameraScrollForTarget({ x: 1248, y: 480 }, layout)).toEqual({
            x: 256,
            y: 96
        });
        expect(getCameraScrollForTarget({ x: 640, y: 32 }, layout)).toEqual({
            x: 128,
            y: 0
        });
        expect(getCameraScrollForTarget({ x: 640, y: 928 }, layout)).toEqual({
            x: 128,
            y: 192
        });
    });

    it('keeps camera scroll at zero for smaller centered maps', () => {
        const layout = getWorldViewportLayout({ width: 16, height: 12 }, 32, viewport);
        const target = gridToWorldPixel({ x: 8, y: 6 }, 32, layout);

        expect(layout.mapOffset).toEqual({ x: 256, y: 192 });
        expect(getCameraScrollForTarget(target, layout)).toEqual({ x: 0, y: 0 });
    });

    it('does not mutate tile coordinates while calculating world positions or scroll', () => {
        const layout = getWorldViewportLayout({ width: 40, height: 30 }, 32, viewport);
        const position: GridPosition = { x: 10, y: 12 };

        const world = gridToWorldPixel(position, 32, layout);
        getCameraScrollForTarget(world, layout);

        expect(position).toEqual({ x: 10, y: 12 });
    });
});
