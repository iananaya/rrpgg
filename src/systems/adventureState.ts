import { createInitialRuntimeState, RuntimeState } from '../state/runtimeState';
import { AdventureManifest } from '../generation/adventureManifest';

export interface RunSummary {
    readonly seed?: string;
    readonly adventureTitle?: string;
    readonly regionsVisited: readonly string[];
    readonly regularEnemiesDefeated: number;
    readonly bossVictory: boolean;
    readonly potionsCollected: number;
    readonly potionsUsed: number;
    readonly remainingHealth: number;
    readonly maximumHealth: number;
    readonly elapsedMilliseconds?: number;
}

export const isAdventureComplete = (state: RuntimeState): boolean => {
    return state.run.adventureComplete;
};

export const createRunSummary = (state: RuntimeState): RunSummary => ({
    regionsVisited: [...state.run.visitedRegionIds],
    regularEnemiesDefeated: state.run.regularEnemiesDefeated,
    bossVictory: state.run.adventureComplete,
    potionsCollected: state.run.potionsCollected,
    potionsUsed: state.run.potionsUsed,
    remainingHealth: state.playerVitals.currentHealth,
    maximumHealth: state.playerVitals.maxHealth
});

export const resetRuntimeState = (manifest?: AdventureManifest): RuntimeState => {
    if (manifest === undefined) {
        return createInitialRuntimeState();
    }

    return createInitialRuntimeState(manifest.adventureId, {
        currentRegionId: manifest.playerStart.regionId,
        playerPosition: manifest.playerStart.position,
        facing: manifest.playerStart.facing,
        equippedWeaponId: manifest.selectedWeaponId
    });
};
