import { describe, expect, it } from 'vitest';
import { cavernHeart } from '../src/content/bosses';
import { trailSlime } from '../src/content/enemies';
import { basicSword, healingPotion } from '../src/content/items';
import { createInitialRuntimeState, RuntimeState } from '../src/state/runtimeState';
import { clampHealth, createCombatState, pushCombatLog, resolveCombatAction } from '../src/systems/combat';

const injuredState = (health: number, potionQuantity = 0): RuntimeState => ({
    ...createInitialRuntimeState(),
    currentRegionId: 'wilderness',
    playerPosition: { x: 11, y: 8 },
    facing: 'right',
    playerVitals: {
        currentHealth: health,
        maxHealth: 10
    },
    inventory: {
        equippedWeaponId: 'basic-sword',
        potionQuantity
    }
});

describe('turn-based combat', () => {
    it('uses equipped weapon damage for player attacks', () => {
        const combat = createCombatState('wilderness-battle', trailSlime);
        const result = resolveCombatAction('attack', injuredState(10), combat, trailSlime, basicSword, healingPotion);

        expect(result.combatState?.enemyHealth).toBe(trailSlime.maxHealth - basicSword.baseDamage);
    });

    it('counterattacks when the enemy survives', () => {
        const combat = createCombatState('wilderness-battle', trailSlime);
        const result = resolveCombatAction('attack', injuredState(10), combat, trailSlime, basicSword, healingPotion);

        expect(result.outcome).toBe('ongoing');
        expect(result.runtimeState.playerVitals.currentHealth).toBe(8);
    });

    it('attack returns ordered player attack then enemy attack effects', () => {
        const combat = createCombatState('wilderness-battle', trailSlime);
        const result = resolveCombatAction('attack', injuredState(10), combat, trailSlime, basicSword, healingPotion);

        expect(result.effects.map((effect) => effect.type)).toEqual(['playerAttack', 'enemyAttack']);
        expect(result.effects[0]?.combatState?.enemyHealth).toBe(3);
        expect(result.effects[0]?.runtimeState.playerVitals.currentHealth).toBe(10);
        expect(result.effects[1]?.runtimeState.playerVitals.currentHealth).toBe(8);
    });

    it('defeats the enemy without an enemy counterattack', () => {
        const combat = {
            ...createCombatState('wilderness-battle', trailSlime),
            enemyHealth: basicSword.baseDamage
        };
        const result = resolveCombatAction('attack', injuredState(10), combat, trailSlime, basicSword, healingPotion);

        expect(result.outcome).toBe('victory');
        expect(result.combatState).toBeNull();
        expect(result.runtimeState.playerVitals.currentHealth).toBe(10);
    });

    it('handles player defeat and resets to town with restored health', () => {
        const combat = createCombatState('wilderness-battle', trailSlime);
        const result = resolveCombatAction('attack', injuredState(2, 1), combat, trailSlime, basicSword, healingPotion);

        expect(result.outcome).toBe('defeat');
        expect(result.runtimeState.currentRegionId).toBe('town');
        expect(result.runtimeState.playerPosition).toEqual({ x: 2, y: 5 });
        expect(result.runtimeState.playerVitals.currentHealth).toBe(10);
        expect(result.runtimeState.inventory.potionQuantity).toBe(1);
    });

    it('uses a potion as a turn, then the enemy attacks', () => {
        const combat = createCombatState('wilderness-battle', trailSlime);
        const result = resolveCombatAction('use-potion', injuredState(4, 1), combat, trailSlime, basicSword, healingPotion);

        expect(result.outcome).toBe('ongoing');
        expect(result.runtimeState.inventory.potionQuantity).toBe(0);
        expect(result.runtimeState.playerVitals.currentHealth).toBe(6);
    });

    it('potion returns ordered healing then enemy attack effects', () => {
        const combat = createCombatState('wilderness-battle', trailSlime);
        const result = resolveCombatAction('use-potion', injuredState(4, 1), combat, trailSlime, basicSword, healingPotion);

        expect(result.effects.map((effect) => effect.type)).toEqual(['heal', 'enemyAttack']);
        expect(result.effects[0]?.runtimeState.playerVitals.currentHealth).toBe(8);
        expect(result.effects[0]?.runtimeState.inventory.potionQuantity).toBe(0);
        expect(result.effects[1]?.runtimeState.playerVitals.currentHealth).toBe(6);
    });

    it('invalid potion use produces no enemy attack', () => {
        const combat = createCombatState('wilderness-battle', trailSlime);
        const result = resolveCombatAction('use-potion', injuredState(4, 0), combat, trailSlime, basicSword, healingPotion);

        expect(result.outcome).toBe('ongoing');
        expect(result.effects.map((effect) => effect.type)).toEqual(['invalidPotion']);
        expect(result.runtimeState.playerVitals.currentHealth).toBe(4);
    });

    it('flees without consuming the battle event', () => {
        const combat = createCombatState('wilderness-battle', trailSlime);
        const result = resolveCombatAction('flee', injuredState(10), combat, trailSlime, basicSword, healingPotion);

        expect(result.outcome).toBe('flee');
        expect(result.combatState).toBeNull();
        expect(result.runtimeState.events.consumedEventIds.has('wilderness-battle')).toBe(false);
    });

    it('consumes the battle event after victory', () => {
        const combat = {
            ...createCombatState('wilderness-battle', trailSlime),
            enemyHealth: basicSword.baseDamage
        };
        const result = resolveCombatAction('attack', injuredState(10), combat, trailSlime, basicSword, healingPotion);

        expect(result.runtimeState.events.consumedEventIds.has('wilderness-battle')).toBe(true);
    });

    it('clamps health between zero and maximum', () => {
        expect(clampHealth(-5, 10)).toBe(0);
        expect(clampHealth(15, 10)).toBe(10);
    });

    it('killing blow omits enemy attack', () => {
        const combat = {
            ...createCombatState('wilderness-battle', trailSlime),
            enemyHealth: basicSword.baseDamage
        };
        const result = resolveCombatAction('attack', injuredState(10), combat, trailSlime, basicSword, healingPotion);

        expect(result.effects.map((effect) => effect.type)).toEqual(['playerAttack', 'victory']);
    });

    it('keeps newest combat queue message at the top', () => {
        expect(pushCombatLog(['third', 'fourth', 'fifth'], 'new')).toEqual(['new', 'third', 'fourth']);
    });

    it('wins the adventure when the boss is defeated', () => {
        const combat = {
            ...createCombatState('boss-battle', cavernHeart, { canFlee: false, isBoss: true }),
            enemyHealth: basicSword.baseDamage
        };
        const result = resolveCombatAction('attack', injuredState(10), combat, cavernHeart, basicSword, healingPotion);

        expect(result.outcome).toBe('adventure-victory');
        expect(result.runtimeState.run.adventureComplete).toBe(true);
        expect(result.runtimeState.events.consumedEventIds.has('boss-battle')).toBe(true);
    });

    it('does not allow fleeing from the boss', () => {
        const combat = createCombatState('boss-battle', cavernHeart, { canFlee: false, isBoss: true });
        const result = resolveCombatAction('flee', injuredState(10), combat, cavernHeart, basicSword, healingPotion);

        expect(result.outcome).toBe('ongoing');
        expect(result.combatState).not.toBeNull();
        expect(result.runtimeState.events.consumedEventIds.has('boss-battle')).toBe(false);
    });
});
