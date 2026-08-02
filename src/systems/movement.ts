import { GridPosition } from '../world/grid';
import { TileMap, isWalkableTile } from '../world/tileMap';

export type Direction = 'up' | 'down' | 'left' | 'right';

export interface MovementRequest {
    readonly from: GridPosition;
    readonly direction: Direction;
}

export interface MovementResult {
    readonly position: GridPosition;
    readonly facing: Direction;
    readonly moved: boolean;
    readonly blocked: boolean;
}

const directionOffsets: Record<Direction, GridPosition> = {
    up: { x: 0, y: -1 },
    down: { x: 0, y: 1 },
    left: { x: -1, y: 0 },
    right: { x: 1, y: 0 }
};

export const getAdjacentPosition = (position: GridPosition, direction: Direction): GridPosition => {
    const offset = directionOffsets[direction];

    return {
        x: position.x + offset.x,
        y: position.y + offset.y
    };
};

export const canOccupyTile = (position: GridPosition, map: TileMap): boolean => {
    return isWalkableTile(map, position);
};

export const attemptMove = (request: MovementRequest, map: TileMap): MovementResult => {
    const target = getAdjacentPosition(request.from, request.direction);

    if (!canOccupyTile(target, map)) {
        return {
            position: request.from,
            facing: request.direction,
            moved: false,
            blocked: true
        };
    }

    return {
        position: target,
        facing: request.direction,
        moved: true,
        blocked: false
    };
};
