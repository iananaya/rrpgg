import { PotionArchetype, WeaponArchetype } from '../content/items';
import { RuntimeState } from '../state/runtimeState';
import { usePotion } from './inventory';

export type CombatAction = 'attack' | 'use-potion' | 'flee';
export type CombatOutcome =
    | { readonly type: 'continue' }
    | { readonly type: 'fled' }
    | { readonly type: 'enemy-defeated' }
    | { readonly type: 'player-defeated' }
    | { readonly type: 'adventure-victory' };

export interface CombatantArchetype {
    readonly id: string;
    readonly displayName: string;
    readonly maxHealth: number;
    readonly attackDamage: number;
}

export interface CombatState {
    readonly eventId: string;
    readonly enemyId: string;
    readonly enemyHealth: number;
    readonly canFlee: boolean;
    readonly isBoss: boolean;
    readonly log: readonly string[];
}

export type CombatEffectType = 'playerAttack' | 'heal' | 'invalidPotion' | 'enemyAttack' | 'victory' | 'adventureVictory' | 'flee' | 'defeat';

export interface CombatEffect {
    readonly type: CombatEffectType;
    readonly message: string;
    readonly runtimeState: RuntimeState;
    readonly combatState: CombatState | null;
}

export interface CombatResolution {
    readonly runtimeState: RuntimeState;
    readonly combatState: CombatState | null;
    readonly outcome: CombatOutcome;
    readonly effects: readonly CombatEffect[];
}

export const clampHealth = (health: number, maxHealth: number): number => {
    return Math.max(0, Math.min(maxHealth, health));
};

export const findEnemyById = (
    enemies: readonly CombatantArchetype[],
    enemyId: string
): CombatantArchetype | null => {
    return enemies.find((enemy) => enemy.id === enemyId) ?? null;
};

export const createCombatState = (
    eventId: string,
    enemy: CombatantArchetype,
    options: { readonly canFlee?: boolean; readonly isBoss?: boolean } = {}
): CombatState => ({
    eventId,
    enemyId: enemy.id,
    enemyHealth: enemy.maxHealth,
    canFlee: options.canFlee ?? true,
    isBoss: options.isBoss ?? false,
    log: [`${enemy.displayName} appears.`]
});

export const resolveCombatAction = (
    action: CombatAction,
    runtimeState: RuntimeState,
    combatState: CombatState,
    enemy: CombatantArchetype,
    weapon: WeaponArchetype,
    potion: PotionArchetype
): CombatResolution => {
    switch (action) {
        case 'attack':
            return resolveAttack(runtimeState, combatState, enemy, weapon);
        case 'use-potion':
            return resolvePotionTurn(runtimeState, combatState, enemy, potion);
        case 'flee':
            if (!combatState.canFlee) {
                const nextCombatState = {
                    ...combatState,
                    log: pushCombatLog(combatState.log, 'You cannot flee this battle.')
                };

                return {
                    runtimeState,
                    combatState: nextCombatState,
                    outcome: { type: 'continue' },
                    effects: [{
                        type: 'flee',
                        message: 'You cannot flee this battle.',
                        runtimeState,
                        combatState: nextCombatState
                    }]
                };
            }

            return {
                runtimeState,
                combatState: null,
                outcome: { type: 'fled' },
                effects: [{
                    type: 'flee',
                    message: 'You escape the battle.',
                    runtimeState,
                    combatState: null
                }]
            };
    }
};

export const resetAfterDefeat = (state: RuntimeState): RuntimeState => ({
    ...state,
    currentRegionId: 'town',
    playerPosition: { x: 2, y: 5 },
    facing: 'right',
    playerVitals: {
        ...state.playerVitals,
        currentHealth: state.playerVitals.maxHealth
    }
});

const resolveAttack = (
    runtimeState: RuntimeState,
    combatState: CombatState,
    enemy: CombatantArchetype,
    weapon: WeaponArchetype
): CombatResolution => {
    const enemyHealth = clampHealth(combatState.enemyHealth - weapon.baseDamage, enemy.maxHealth);
    const attackLog = `You hit ${enemy.displayName} for ${weapon.baseDamage}.`;
    const afterAttackCombatState: CombatState = {
        ...combatState,
        enemyHealth,
        log: pushCombatLog(combatState.log, attackLog)
    };
    const attackEffect: CombatEffect = {
        type: 'playerAttack',
        message: attackLog,
        runtimeState,
        combatState: afterAttackCombatState
    };

    if (enemyHealth <= 0) {
        const defeatMessage = `${enemy.displayName} is defeated.`;
        const defeatedCombatState = {
            ...afterAttackCombatState,
            log: pushCombatLog(afterAttackCombatState.log, defeatMessage)
        };
        const victoryState = recordCombatVictory(
            consumeBattleEvent(runtimeState, combatState.eventId),
            combatState
        );
        const victoryType = combatState.isBoss ? 'adventureVictory' : 'victory';

        return {
            runtimeState: victoryState,
            combatState: null,
            outcome: {
                type: combatState.isBoss ? 'adventure-victory' : 'enemy-defeated'
            },
            effects: [
                attackEffect,
                {
                    type: victoryType,
                    message: defeatMessage,
                    runtimeState: victoryState,
                    combatState: defeatedCombatState
                }
            ]
        };
    }

    return enemyCounterattack(runtimeState, afterAttackCombatState, enemy, [attackEffect]);
};

const resolvePotionTurn = (
    runtimeState: RuntimeState,
    combatState: CombatState,
    enemy: CombatantArchetype,
    potion: PotionArchetype
): CombatResolution => {
    const potionResult = usePotion(runtimeState.inventory, runtimeState.playerVitals, potion);

    if (!potionResult.used) {
        const nextCombatState = {
            ...combatState,
            log: pushCombatLog(combatState.log, potionResult.message)
        };

        return {
            runtimeState,
            combatState: nextCombatState,
            outcome: { type: 'continue' },
            effects: [{
                type: 'invalidPotion',
                message: potionResult.message,
                runtimeState,
                combatState: nextCombatState
            }]
        };
    }

    const healedState: RuntimeState = {
        ...runtimeState,
        inventory: potionResult.inventory,
        playerVitals: potionResult.vitals,
        run: {
            ...runtimeState.run,
            potionsUsed: runtimeState.run.potionsUsed + 1
        }
    };
    const healedCombatState = {
        ...combatState,
        log: pushCombatLog(combatState.log, potionResult.message)
    };
    const healEffect: CombatEffect = {
        type: 'heal',
        message: potionResult.message,
        runtimeState: healedState,
        combatState: healedCombatState
    };

    return enemyCounterattack(healedState, healedCombatState, enemy, [healEffect]);
};

const enemyCounterattack = (
    runtimeState: RuntimeState,
    combatState: CombatState,
    enemy: CombatantArchetype,
    previousEffects: readonly CombatEffect[]
): CombatResolution => {
    const currentHealth = clampHealth(
        runtimeState.playerVitals.currentHealth - enemy.attackDamage,
        runtimeState.playerVitals.maxHealth
    );
    const damagedState: RuntimeState = {
        ...runtimeState,
        playerVitals: {
            ...runtimeState.playerVitals,
            currentHealth
        }
    };
    const message = `${enemy.displayName} hits you for ${enemy.attackDamage}.`;
    const nextCombatState = {
        ...combatState,
        log: pushCombatLog(combatState.log, message)
    };
    const enemyEffect: CombatEffect = {
        type: 'enemyAttack',
        message,
        runtimeState: damagedState,
        combatState: nextCombatState
    };

    if (currentHealth <= 0) {
        const resetState = resetAfterDefeat(damagedState);

        return {
            runtimeState: resetState,
            combatState: null,
            outcome: { type: 'player-defeated' },
            effects: [
                ...previousEffects,
                enemyEffect,
                {
                    type: 'defeat',
                    message: 'You wake up back in town. Your inventory persists.',
                    runtimeState: resetState,
                    combatState: null
                }
            ]
        };
    }

    return {
        runtimeState: damagedState,
        combatState: nextCombatState,
        outcome: { type: 'continue' },
        effects: [
            ...previousEffects,
            enemyEffect
        ]
    };
};

const consumeBattleEvent = (state: RuntimeState, eventId: string): RuntimeState => ({
    ...state,
    events: {
        consumedEventIds: new Set([...state.events.consumedEventIds, eventId])
    }
});

const recordCombatVictory = (state: RuntimeState, combatState: CombatState): RuntimeState => {
    if (combatState.isBoss) {
        return {
            ...state,
            run: {
                ...state.run,
                adventureComplete: true
            }
        };
    }

    return {
        ...state,
        run: {
            ...state.run,
            regularEnemiesDefeated: state.run.regularEnemiesDefeated + 1
        }
    };
};

export const pushCombatLog = (
    log: readonly string[],
    message: string,
    maxMessages = 3
): readonly string[] => {
    return [message, ...log].slice(0, maxMessages);
};
