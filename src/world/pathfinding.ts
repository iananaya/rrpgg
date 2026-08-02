import { GridPosition } from './grid';
import { TileMap, isWalkableTile } from './tileMap';

const positionKey = (position: GridPosition): string => `${position.x},${position.y}`;

const neighborsOf = (position: GridPosition): readonly GridPosition[] => [
    { x: position.x, y: position.y - 1 },
    { x: position.x, y: position.y + 1 },
    { x: position.x - 1, y: position.y },
    { x: position.x + 1, y: position.y }
];

export const findReachableTiles = (
    map: TileMap,
    start: GridPosition
): ReadonlySet<string> => {
    const visited = new Set<string>();

    if (!isWalkableTile(map, start)) {
        return visited;
    }

    const queue: GridPosition[] = [start];
    visited.add(positionKey(start));

    while (queue.length > 0) {
        const current = queue.shift();

        if (current === undefined) {
            continue;
        }

        for (const neighbor of neighborsOf(current)) {
            const key = positionKey(neighbor);

            if (visited.has(key) || !isWalkableTile(map, neighbor)) {
                continue;
            }

            visited.add(key);
            queue.push(neighbor);
        }
    }

    return visited;
};

export const isTileReachable = (
    map: TileMap,
    start: GridPosition,
    target: GridPosition
): boolean => {
    return findReachableTiles(map, start).has(positionKey(target));
};
