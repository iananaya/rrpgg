import { describe, expect, it } from 'vitest';
import { cavernHeart } from '../src/content/bosses';
import { trailSlime } from '../src/content/enemies';
import { basicSword, healingPotion } from '../src/content/items';
import { createInitialRuntimeState, RuntimeState } from '../src/state/runtimeState';
import { clampHealth, createCombatState, pushCombatLog, resolveCombatAction } from '../src/systems/combat';
import { clearCombatPresentationQueue, isActiveCombatRevealCallback, resolveCombatOutcomePresentation } from '../src/systems/combatPresentation';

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

        expect(result.outcome).toEqual({ type: 'continue' });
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

        expect(result.outcome).toEqual({ type: 'enemy-defeated' });
        expect(result.combatState).toBeNull();
        expect(result.runtimeState.playerVitals.currentHealth).toBe(10);
    });

    it('handles player defeat and resets to town with restored health', () => {
        const combat = createCombatState('wilderness-battle', trailSlime);
        const result = resolveCombatAction('attack', injuredState(2, 1), combat, trailSlime, basicSword, healingPotion);

        expect(result.outcome).toEqual({ type: 'player-defeated' });
        expect(result.runtimeState.currentRegionId).toBe('town');
        expect(result.runtimeState.playerPosition).toEqual({ x: 2, y: 5 });
        expect(result.runtimeState.playerVitals.currentHealth).toBe(10);
        expect(result.runtimeState.inventory.potionQuantity).toBe(1);
    });

    it('uses a potion as a turn, then the enemy attacks', () => {
        const combat = createCombatState('wilderness-battle', trailSlime);
        const result = resolveCombatAction('use-potion', injuredState(4, 1), combat, trailSlime, basicSword, healingPotion);

        expect(result.outcome).toEqual({ type: 'continue' });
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

        expect(result.outcome).toEqual({ type: 'continue' });
        expect(result.effects.map((effect) => effect.type)).toEqual(['invalidPotion']);
        expect(result.runtimeState.playerVitals.currentHealth).toBe(4);
    });

    it('regular enemy flee returns explicit fled without consuming the battle event', () => {
        const combat = createCombatState('wilderness-battle', trailSlime);
        const result = resolveCombatAction('flee', injuredState(10), combat, trailSlime, basicSword, healingPotion);

        expect(result.outcome).toEqual({ type: 'fled' });
        expect(result.combatState).toBeNull();
        expect(result.runtimeState.events.consumedEventIds.has('wilderness-battle')).toBe(false);
    });

    it('flee preserves overworld state and inventory', () => {
        const state = injuredState(7, 1);
        const combat = createCombatState('wilderness-battle', trailSlime);
        const result = resolveCombatAction('flee', state, combat, trailSlime, basicSword, healingPotion);

        expect(result.runtimeState.playerVitals).toEqual(state.playerVitals);
        expect(result.runtimeState.inventory).toEqual(state.inventory);
        expect(result.runtimeState.currentRegionId).toBe(state.currentRegionId);
        expect(result.runtimeState.playerPosition).toEqual(state.playerPosition);
        expect(result.runtimeState.facing).toBe(state.facing);
        expect(result.runtimeState.events.consumedEventIds.has('wilderness-battle')).toBe(false);
        expect(result.runtimeState.run.adventureComplete).toBe(false);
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

        expect(result.outcome).toEqual({ type: 'adventure-victory' });
        expect(result.runtimeState.run.adventureComplete).toBe(true);
        expect(result.runtimeState.events.consumedEventIds.has('boss-battle')).toBe(true);
    });

    it('does not allow fleeing from the boss', () => {
        const combat = createCombatState('boss-battle', cavernHeart, { canFlee: false, isBoss: true });
        const result = resolveCombatAction('flee', injuredState(10), combat, cavernHeart, basicSword, healingPotion);

        expect(result.outcome).toEqual({ type: 'continue' });
        expect(result.combatState).not.toBeNull();
        expect(result.runtimeState.events.consumedEventIds.has('boss-battle')).toBe(false);
    });

    it('re-entering combat after flee starts the enemy at full health', () => {
        const firstCombat = createCombatState('wilderness-battle', trailSlime);
        const fled = resolveCombatAction('flee', injuredState(10), firstCombat, trailSlime, basicSword, healingPotion);
        const secondCombat = createCombatState('wilderness-battle', trailSlime);

        expect(fled.outcome).toEqual({ type: 'fled' });
        expect(secondCombat.enemyHealth).toBe(trailSlime.maxHealth);
    });

    it('maps fled presentation to combat close without a terminal panel', () => {
        expect(resolveCombatOutcomePresentation({ type: 'fled' }, trailSlime.displayName)).toEqual({
            closesCombat: true,
            terminalPanel: 'none',
            message: null
        });
    });

    it('maps player defeat presentation to the defeat flow', () => {
        expect(resolveCombatOutcomePresentation({ type: 'player-defeated' }, trailSlime.displayName).terminalPanel)
            .toBe('defeat');
    });

    it('maps regular enemy defeat presentation without falling through to defeat', () => {
        expect(resolveCombatOutcomePresentation({ type: 'enemy-defeated' }, trailSlime.displayName)).toEqual({
            closesCombat: true,
            terminalPanel: 'regular-victory-message',
            message: 'Trail Slime is defeated.'
        });
    });

    it('maps adventure victory presentation to the victory flow', () => {
        expect(resolveCombatOutcomePresentation({ type: 'adventure-victory' }, cavernHeart.displayName).terminalPanel)
            .toBe('adventure-victory');
    });

    it('maps continue presentation to an open combat overlay', () => {
        expect(resolveCombatOutcomePresentation({ type: 'continue' }, trailSlime.displayName)).toEqual({
            closesCombat: false,
            terminalPanel: 'none',
            message: null
        });
    });

    it('clears combat presentation queue state after flee', () => {
        expect(clearCombatPresentationQueue()).toEqual({
            presentationState: 'inactive',
            pendingEffects: [],
            pendingLogMessages: [],
            inputLocked: false
        });
    });

    it('rejects stale reveal callbacks after combat has been closed', () => {
        expect(isActiveCombatRevealCallback(1, 2, 'revealing-effects')).toBe(false);
        expect(isActiveCombatRevealCallback(2, 2, 'inactive')).toBe(false);
        expect(isActiveCombatRevealCallback(2, 2, 'revealing-effects')).toBe(true);
    });
});
