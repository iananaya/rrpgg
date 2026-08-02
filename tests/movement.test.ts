import { describe, expect, it } from 'vitest';
import { testRoomMap } from '../src/content/testMap';
import { attemptMove } from '../src/systems/movement';
import { GridPosition, gridToPixel } from '../src/world/grid';
import { TileMap, createTileMapFromRows, getTile, isRectangularTileMap, isWalkableTile } from '../src/world/tileMap';

const invalidMap: TileMap = {
    width: 3,
    height: 2,
    tiles: [
        [
            { kind: 'floor', walkable: true },
            { kind: 'floor', walkable: true },
            { kind: 'floor', walkable: true }
        ],
        [
            { kind: 'floor', walkable: true },
            { kind: 'floor', walkable: true }
        ]
    ]
};

describe('tile map utilities', () => {
    it('validates rectangular maps', () => {
        expect(isRectangularTileMap(testRoomMap)).toBe(true);
        expect(isRectangularTileMap(invalidMap)).toBe(false);
    });

    it('retrieves tiles safely', () => {
        expect(getTile(testRoomMap, { x: 1, y: 1 })?.kind).toBe('floor');
        expect(getTile(testRoomMap, { x: -1, y: 1 })).toBeNull();
        expect(getTile(testRoomMap, { x: testRoomMap.width, y: 1 })).toBeNull();
    });

    it('identifies walkable floor', () => {
        expect(isWalkableTile(testRoomMap, { x: 1, y: 1 })).toBe(true);
    });

    it('identifies blocked walls', () => {
        expect(isWalkableTile(testRoomMap, { x: 0, y: 0 })).toBe(false);
    });

    it('converts grid coordinates to centered pixel coordinates', () => {
        const position: GridPosition = { x: 2, y: 3 };

        expect(gridToPixel(position, 32, { x: 10, y: 20 })).toEqual({
            x: 90,
            y: 132
        });
    });
});

describe('tile-map movement', () => {
    it('moves into an open tile', () => {
        const result = attemptMove({
            from: { x: 1, y: 1 },
            direction: 'right'
        }, testRoomMap);

        expect(result).toEqual({
            position: { x: 2, y: 1 },
            facing: 'right',
            moved: true,
            blocked: false
        });
    });

    it('blocks out-of-bounds movement', () => {
        const result = attemptMove({
            from: { x: 0, y: 0 },
            direction: 'left'
        }, testRoomMap);

        expect(result.position).toEqual({ x: 0, y: 0 });
        expect(result.facing).toBe('left');
        expect(result.moved).toBe(false);
        expect(result.blocked).toBe(true);
    });

    it('blocks movement into an interior obstacle', () => {
        const result = attemptMove({
            from: { x: 5, y: 4 },
            direction: 'right'
        }, testRoomMap);

        expect(result.position).toEqual({ x: 5, y: 4 });
        expect(result.facing).toBe('right');
        expect(result.moved).toBe(false);
        expect(result.blocked).toBe(true);
    });

    it('allows a valid walkable route around the obstacle', () => {
        const route = ['down', 'down', 'down', 'right', 'right', 'right', 'right', 'up'] as const;
        const result = route.reduce(
            (position, direction) => attemptMove({ from: position, direction }, testRoomMap).position,
            { x: 5, y: 4 }
        );

        expect(result).toEqual({ x: 9, y: 6 });
    });

    it('assigns facing direction even when movement is blocked', () => {
        const result = attemptMove({
            from: { x: 5, y: 4 },
            direction: 'right'
        }, testRoomMap);

        expect(result.facing).toBe('right');
    });

    it('can create a map from hand-authored rows', () => {
        const map = createTileMapFromRows([
            '###',
            '#.#',
            '###'
        ]);

        expect(map.width).toBe(3);
        expect(map.height).toBe(3);
        expect(isWalkableTile(map, { x: 1, y: 1 })).toBe(true);
    });
});
