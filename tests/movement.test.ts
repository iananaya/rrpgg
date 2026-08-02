import { describe, expect, it } from 'vitest';
import { attemptMove } from '../src/systems/movement';
import { GridPosition, RoomBounds, gridToPixel } from '../src/world/grid';

const room: RoomBounds = {
    width: 5,
    height: 5
};

describe('grid movement', () => {
    it('moves into an open tile', () => {
        const result = attemptMove({
            from: { x: 2, y: 2 },
            direction: 'right'
        }, room);

        expect(result).toEqual({
            position: { x: 3, y: 2 },
            facing: 'right',
            moved: true,
            blocked: false
        });
    });

    it.each([
        ['top', { x: 2, y: 1 }, 'up'],
        ['bottom', { x: 2, y: 3 }, 'down'],
        ['left', { x: 1, y: 2 }, 'left'],
        ['right', { x: 3, y: 2 }, 'right']
    ] as const)('rejects movement at the %s boundary', (_boundary, from, direction) => {
        const result = attemptMove({
            from,
            direction
        }, room);

        expect(result.position).toEqual(from);
        expect(result.facing).toBe(direction);
        expect(result.moved).toBe(false);
        expect(result.blocked).toBe(true);
    });

    it('converts grid coordinates to centered pixel coordinates', () => {
        const position: GridPosition = { x: 2, y: 3 };

        expect(gridToPixel(position, 32, { x: 10, y: 20 })).toEqual({
            x: 90,
            y: 132
        });
    });

    it('assigns facing direction even when movement is blocked', () => {
        const result = attemptMove({
            from: { x: 1, y: 2 },
            direction: 'left'
        }, room);

        expect(result.facing).toBe('left');
    });
});
