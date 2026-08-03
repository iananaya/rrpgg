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
    readonly potionsCollected: number;
    readonly potionsUsed: number;
    readonly adventureComplete: boolean;
}

export interface RuntimeState {
    readonly manifestId: string;
    readonly currentRegionId: RegionId;
    readonly playerPosition: GridPosition;
    readonly facing: Direction;
    readonly playerVitals: PlayerVitals;
    readonly inventory: PlayerInventory;
    readonly events: EventRuntimeState;
    readonly run: RunState;
}

export interface InitialRuntimeOptions {
    readonly currentRegionId?: RegionId;
    readonly playerPosition?: GridPosition;
    readonly facing?: Direction;
    readonly equippedWeaponId?: string;
}

export const createInitialRuntimeState = (
    manifestId = 'fixed-dev',
    options: InitialRuntimeOptions = {}
): RuntimeState => ({
    manifestId,
    currentRegionId: options.currentRegionId ?? 'town',
    playerPosition: options.playerPosition ?? {
        x: 2,
        y: 5
    },
    facing: options.facing ?? 'right',
    playerVitals: {
        currentHealth: 6,
        maxHealth: 10
    },
    inventory: {
        equippedWeaponId: options.equippedWeaponId ?? 'basic-sword',
        potionQuantity: 0
    },
    events: {
        consumedEventIds: new Set()
    },
    run: {
        visitedRegionIds: new Set([options.currentRegionId ?? 'town']),
        regularEnemiesDefeated: 0,
        potionsCollected: 0,
        potionsUsed: 0,
        adventureComplete: false
    }
});
