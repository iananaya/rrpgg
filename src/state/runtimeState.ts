import { Direction } from '../systems/movement';
import { GridPosition } from '../world/grid';
import { RegionId } from '../world/region';

export interface PlayerVitals {
    readonly currentHealth: number;
    readonly maxHealth: number;
}

export interface EventRuntimeState {
    readonly consumedEventIds: ReadonlySet<string>;
}

export interface RuntimeState {
    readonly currentRegionId: RegionId;
    readonly playerPosition: GridPosition;
    readonly facing: Direction;
    readonly playerVitals: PlayerVitals;
    readonly events: EventRuntimeState;
}

export const createInitialRuntimeState = (): RuntimeState => ({
    currentRegionId: 'town',
    playerPosition: {
        x: 2,
        y: 5
    },
    facing: 'right',
    playerVitals: {
        currentHealth: 6,
        maxHealth: 10
    },
    events: {
        consumedEventIds: new Set()
    }
});
