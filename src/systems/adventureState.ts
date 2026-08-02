import { createInitialRuntimeState, RuntimeState } from '../state/runtimeState';

export interface RunSummary {
    readonly regionsVisited: readonly string[];
    readonly regularEnemiesDefeated: number;
    readonly potionsUsed: number;
    readonly remainingHealth: number;
    readonly maximumHealth: number;
}

export const isAdventureComplete = (state: RuntimeState): boolean => {
    return state.run.adventureComplete;
};

export const createRunSummary = (state: RuntimeState): RunSummary => ({
    regionsVisited: [...state.run.visitedRegionIds],
    regularEnemiesDefeated: state.run.regularEnemiesDefeated,
    potionsUsed: state.run.potionsUsed,
    remainingHealth: state.playerVitals.currentHealth,
    maximumHealth: state.playerVitals.maxHealth
});

export const resetRuntimeState = (): RuntimeState => createInitialRuntimeState();
