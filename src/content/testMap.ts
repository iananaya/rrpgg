import { createTileMapFromRows } from '../world/tileMap';

const eventRefs = new Map<string, string>([
    ['3,2', 'room-note'],
    ['4,8', 'healing-spring'],
    ['11,2', 'north-exit-test']
]);

export const testRoomMap = createTileMapFromRows([
    '################',
    '#..............#',
    '#..............#',
    '#..............#',
    '#.....###......#',
    '#.....###......#',
    '#.....###......#',
    '#..............#',
    '#..............#',
    '#..............#',
    '#..............#',
    '################'
], eventRefs);
