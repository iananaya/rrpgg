import { describe, expect, it } from 'vitest';
import { basicSword, healingPotion, potionArchetypes, weaponArchetypes } from '../src/content/items';
import { createInitialRuntimeState } from '../src/state/runtimeState';
import { addPotion, findPotionById, findWeaponById, usePotion } from '../src/systems/inventory';

describe('item definitions', () => {
    it('looks up valid items', () => {
        expect(findWeaponById(weaponArchetypes, 'basic-sword')).toEqual(basicSword);
        expect(findPotionById(potionArchetypes, 'healing-potion')).toEqual(healingPotion);
    });

    it('rejects invalid item IDs', () => {
        expect(findWeaponById(weaponArchetypes, 'missing-weapon')).toBeNull();
        expect(findPotionById(potionArchetypes, 'missing-potion')).toBeNull();
    });

    it('resolves the equipped weapon by ID', () => {
        const state = createInitialRuntimeState();

        expect(findWeaponById(weaponArchetypes, state.inventory.equippedWeaponId)?.displayName)
            .toBe('Basic Sword');
    });
});

describe('inventory rules', () => {
    it('adds a potion pickup', () => {
        expect(addPotion(createInitialRuntimeState().inventory, 1).potionQuantity).toBe(1);
    });

    it('consumes a potion', () => {
        const state = createInitialRuntimeState();
        const result = usePotion(
            { ...state.inventory, potionQuantity: 1 },
            { currentHealth: 6, maxHealth: 10 },
            healingPotion
        );

        expect(result.used).toBe(true);
        expect(result.inventory.potionQuantity).toBe(0);
        expect(result.vitals.currentHealth).toBe(10);
    });

    it('does not heal beyond maximum health', () => {
        const state = createInitialRuntimeState();
        const result = usePotion(
            { ...state.inventory, potionQuantity: 1 },
            { currentHealth: 8, maxHealth: 10 },
            healingPotion
        );

        expect(result.vitals.currentHealth).toBe(10);
    });

    it('does not make potion quantity negative', () => {
        const state = createInitialRuntimeState();
        const result = usePotion(state.inventory, state.playerVitals, healingPotion);

        expect(result.used).toBe(false);
        expect(result.inventory.potionQuantity).toBe(0);
    });

    it('cannot use a potion at full health', () => {
        const state = createInitialRuntimeState();
        const result = usePotion(
            { ...state.inventory, potionQuantity: 1 },
            { currentHealth: 10, maxHealth: 10 },
            healingPotion
        );

        expect(result.used).toBe(false);
        expect(result.inventory.potionQuantity).toBe(1);
        expect(result.vitals.currentHealth).toBe(10);
    });
});
