import { RegionRegistry } from '../world/region';
import { createTileMapFromRows } from '../world/tileMap';

export const regions: RegionRegistry = {
    town: {
        id: 'town',
        displayName: 'Town',
        tileMap: createTileMapFromRows([
            '################',
            '#..............#',
            '#...##.........#',
            '#...##.........#',
            '#..............#',
            '#..............#',
            '#..............#',
            '#..............#',
            '#..............#',
            '#..............#',
            '#..............#',
            '################'
        ], new Map([
            ['3,3', 'town-heal'],
            ['14,5', 'town-to-wilderness']
        ])),
        entryPoints: {
            start: { position: { x: 2, y: 5 }, facing: 'right' },
            fromWilderness: { position: { x: 13, y: 5 }, facing: 'left' }
        },
        render: {
            backgroundColor: 0x151a16,
            floorColor: 0x7f7b55,
            wallColor: 0x4b4a3f,
            eventColor: 0x9a915f
        }
    },
    wilderness: {
        id: 'wilderness',
        displayName: 'Wilderness',
        tileMap: createTileMapFromRows([
            '################',
            '#..............#',
            '#..#.......#...#',
            '#..#.......#...#',
            '#..............#',
            '#..............#',
            '#.....####.....#',
            '#..............#',
            '#...#..........#',
            '#...#..........#',
            '#..............#',
            '################'
        ], new Map([
            ['1,5', 'wilderness-to-town'],
            ['6,2', 'wilderness-warning'],
            ['9,8', 'wilderness-potion'],
            ['11,8', 'wilderness-battle'],
            ['14,5', 'wilderness-to-dungeon']
        ])),
        entryPoints: {
            fromTown: { position: { x: 2, y: 5 }, facing: 'right' },
            fromDungeon: { position: { x: 13, y: 5 }, facing: 'left' }
        },
        render: {
            backgroundColor: 0x101817,
            floorColor: 0x3f734d,
            wallColor: 0x254536,
            eventColor: 0x5b8f55
        }
    },
    dungeon: {
        id: 'dungeon',
        displayName: 'Dungeon',
        tileMap: createTileMapFromRows([
            '################',
            '#..............#',
            '#.####.........#',
            '#..............#',
            '#.........####.#',
            '#..............#',
            '#.....###......#',
            '#..............#',
            '#..####........#',
            '#..............#',
            '#..............#',
            '################'
        ], new Map([
            ['1,5', 'dungeon-to-wilderness'],
            ['8,3', 'dungeon-warning'],
            ['14,9', 'dungeon-to-boss']
        ])),
        entryPoints: {
            fromWilderness: { position: { x: 2, y: 5 }, facing: 'right' }
        },
        render: {
            backgroundColor: 0x121116,
            floorColor: 0x55515f,
            wallColor: 0x302f3a,
            eventColor: 0x716a84
        }
    },
    'boss-room': {
        id: 'boss-room',
        displayName: 'Boss Room',
        tileMap: createTileMapFromRows([
            '################',
            '#..............#',
            '#..............#',
            '#....######....#',
            '#....#....#....#',
            '#....#....#....#',
            '#....######....#',
            '#..............#',
            '#......##......#',
            '#..............#',
            '#..............#',
            '################'
        ], new Map([
            ['8,5', 'boss-placeholder']
        ])),
        entryPoints: {
            fromDungeon: { position: { x: 2, y: 9 }, facing: 'right' }
        },
        render: {
            backgroundColor: 0x1b1114,
            floorColor: 0x6f4e5c,
            wallColor: 0x3c2630,
            eventColor: 0x9a5f67
        }
    }
};

export const startingRegionId = 'town';
