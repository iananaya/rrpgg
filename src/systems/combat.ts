import { EnemyArchetype } from '../content/enemies';
import { PotionArchetype, WeaponArchetype } from '../content/items';
import { RuntimeState } from '../state/runtimeState';
import { usePotion } from './inventory';

export type CombatAction = 'attack' | 'use-potion' | 'flee';
export type CombatOutcome = 'ongoing' | 'victory' | 'flee' | 'defeat';

export interface CombatState {
    readonly eventId: string;
    readonly enemyId: string;
    readonly enemyHealth: number;
    readonly log: readonly string[];
}

export interface CombatResolution {
    readonly runtimeState: RuntimeState;
    readonly combatState: CombatState | null;
    readonly outcome: CombatOutcome;
}

export const clampHealth = (health: number, maxHealth: number): number => {
    return Math.max(0, Math.min(maxHealth, health));
};

export const findEnemyById = (
    enemies: readonly EnemyArchetype[],
    enemyId: string
): EnemyArchetype | null => {
    return enemies.find((enemy) => enemy.id === enemyId) ?? null;
};

export const createCombatState = (eventId: string, enemy: EnemyArchetype): CombatState => ({
    eventId,
    enemyId: enemy.id,
    enemyHealth: enemy.maxHealth,
    log: [`${enemy.displayName} appears.`]
});

export const resolveCombatAction = (
    action: CombatAction,
    runtimeState: RuntimeState,
    combatState: CombatState,
    enemy: EnemyArchetype,
    weapon: WeaponArchetype,
    potion: PotionArchetype
): CombatResolution => {
    switch (action) {
        case 'attack':
            return resolveAttack(runtimeState, combatState, enemy, weapon);
        case 'use-potion':
            return resolvePotionTurn(runtimeState, combatState, enemy, potion);
        case 'flee':
            return {
                runtimeState,
                combatState: null,
                outcome: 'flee'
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
    enemy: EnemyArchetype,
    weapon: WeaponArchetype
): CombatResolution => {
    const enemyHealth = clampHealth(combatState.enemyHealth - weapon.baseDamage, enemy.maxHealth);
    const attackLog = `You hit ${enemy.displayName} for ${weapon.baseDamage}.`;

    if (enemyHealth <= 0) {
        return {
            runtimeState: consumeBattleEvent(runtimeState, combatState.eventId),
            combatState: null,
            outcome: 'victory'
        };
    }

    return enemyCounterattack(runtimeState, {
        ...combatState,
        enemyHealth,
        log: [attackLog]
    }, enemy);
};

const resolvePotionTurn = (
    runtimeState: RuntimeState,
    combatState: CombatState,
    enemy: EnemyArchetype,
    potion: PotionArchetype
): CombatResolution => {
    const potionResult = usePotion(runtimeState.inventory, runtimeState.playerVitals, potion);

    if (!potionResult.used) {
        return {
            runtimeState,
            combatState: {
                ...combatState,
                log: [potionResult.message]
            },
            outcome: 'ongoing'
        };
    }

    return enemyCounterattack({
        ...runtimeState,
        inventory: potionResult.inventory,
        playerVitals: potionResult.vitals
    }, {
        ...combatState,
        log: [potionResult.message]
    }, enemy);
};

const enemyCounterattack = (
    runtimeState: RuntimeState,
    combatState: CombatState,
    enemy: EnemyArchetype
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
    const log = [
        ...combatState.log,
        `${enemy.displayName} hits you for ${enemy.attackDamage}.`
    ];

    if (currentHealth <= 0) {
        return {
            runtimeState: resetAfterDefeat(damagedState),
            combatState: null,
            outcome: 'defeat'
        };
    }

    return {
        runtimeState: damagedState,
        combatState: {
            ...combatState,
            log
        },
        outcome: 'ongoing'
    };
};

const consumeBattleEvent = (state: RuntimeState, eventId: string): RuntimeState => ({
    ...state,
    events: {
        consumedEventIds: new Set([...state.events.consumedEventIds, eventId])
    }
});
