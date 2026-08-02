import { Direction } from '../systems/movement';
import { GridPosition } from './grid';
import { TileMap, isWalkableTile } from './tileMap';

export type RegionId = 'town' | 'wilderness' | 'dungeon' | 'boss-room';

export interface RegionEntryPoint {
    readonly position: GridPosition;
    readonly facing: Direction;
}

export interface RegionRenderMetadata {
    readonly backgroundColor: number;
    readonly floorColor: number;
    readonly wallColor: number;
    readonly eventColor: number;
}

export interface RegionDefinition {
    readonly id: RegionId;
    readonly displayName: string;
    readonly tileMap: TileMap;
    readonly entryPoints: Readonly<Record<string, RegionEntryPoint>>;
    readonly render: RegionRenderMetadata;
}

export type RegionRegistry = Readonly<Record<RegionId, RegionDefinition>>;

export const getRegion = (
    registry: RegionRegistry,
    regionId: RegionId
): RegionDefinition | null => {
    return registry[regionId] ?? null;
};

export const isValidEntryCoordinate = (
    region: RegionDefinition,
    position: GridPosition
): boolean => {
    return isWalkableTile(region.tileMap, position);
};
