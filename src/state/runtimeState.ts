import { Direction } from '../systems/movement';
import { GridPosition } from '../world/grid';
import { RegionId } from '../world/region';

export interface PlayerInventory {
    readonly equippedWeaponId: string;
    readonly potionQuantity: number;
}

export interface PlayerVitals {
    readonly currentHealth: number;
    readonly maxHealth: number;
}

export interface EventRuntimeState {
    readonly consumedEventIds: ReadonlySet<string>;
}

export interface RunState {
    readonly visitedRegionIds: ReadonlySet<RegionId>;
    readonly regularEnemiesDefeated: number;
    readonly potionsUsed: number;
    readonly adventureComplete: boolean;
}

export interface RuntimeState {
    readonly currentRegionId: RegionId;
    readonly playerPosition: GridPosition;
    readonly facing: Direction;
    readonly playerVitals: PlayerVitals;
    readonly inventory: PlayerInventory;
    readonly events: EventRuntimeState;
    readonly run: RunState;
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
    inventory: {
        equippedWeaponId: 'basic-sword',
        potionQuantity: 0
    },
    events: {
        consumedEventIds: new Set()
    },
    run: {
        visitedRegionIds: new Set(['town']),
        regularEnemiesDefeated: 0,
        potionsUsed: 0,
        adventureComplete: false
    }
});
