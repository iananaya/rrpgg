import { CombatEffect, CombatOutcome } from './combat';

export type CombatPresentationState = 'inactive' | 'awaiting-player' | 'revealing-effects';
export type CombatTerminalPanel = 'none' | 'regular-victory-message' | 'defeat' | 'adventure-victory';

export interface CombatOutcomePresentation {
    readonly closesCombat: boolean;
    readonly terminalPanel: CombatTerminalPanel;
    readonly message: string | null;
}

export interface CombatPresentationQueueState {
    readonly presentationState: CombatPresentationState;
    readonly pendingEffects: readonly CombatEffect[];
    readonly pendingLogMessages: readonly string[];
    readonly inputLocked: boolean;
}

export const resolveCombatOutcomePresentation = (
    outcome: CombatOutcome,
    enemyName: string
): CombatOutcomePresentation => {
    switch (outcome.type) {
        case 'continue':
            return {
                closesCombat: false,
                terminalPanel: 'none',
                message: null
            };
        case 'fled':
            return {
                closesCombat: true,
                terminalPanel: 'none',
                message: null
            };
        case 'enemy-defeated':
            return {
                closesCombat: true,
                terminalPanel: 'regular-victory-message',
                message: `${enemyName} is defeated.`
            };
        case 'player-defeated':
            return {
                closesCombat: true,
                terminalPanel: 'defeat',
                message: 'You wake up back in town. Your inventory persists.'
            };
        case 'adventure-victory':
            return {
                closesCombat: true,
                terminalPanel: 'adventure-victory',
                message: null
            };
        default:
            return assertNever(outcome);
    }
};

export const clearCombatPresentationQueue = (): CombatPresentationQueueState => ({
    presentationState: 'inactive',
    pendingEffects: [],
    pendingLogMessages: [],
    inputLocked: false
});

export const isActiveCombatRevealCallback = (
    callbackSessionId: number,
    activeSessionId: number,
    presentationState: CombatPresentationState
): boolean => {
    return callbackSessionId === activeSessionId && presentationState === 'revealing-effects';
};

const assertNever = (value: never): never => {
    throw new Error(`Unhandled combat outcome: ${JSON.stringify(value)}`);
};
