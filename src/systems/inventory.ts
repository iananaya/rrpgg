import { PotionArchetype, WeaponArchetype } from '../content/items';
import { PlayerInventory, PlayerVitals } from '../state/runtimeState';

export interface PotionUseResult {
    readonly inventory: PlayerInventory;
    readonly vitals: PlayerVitals;
    readonly used: boolean;
    readonly message: string;
}

export const findWeaponById = (
    weapons: readonly WeaponArchetype[],
    weaponId: string
): WeaponArchetype | null => {
    return weapons.find((weapon) => weapon.id === weaponId) ?? null;
};

export const findPotionById = (
    potions: readonly PotionArchetype[],
    potionId: string
): PotionArchetype | null => {
    return potions.find((potion) => potion.id === potionId) ?? null;
};

export const addPotion = (inventory: PlayerInventory, quantity: number): PlayerInventory => ({
    ...inventory,
    potionQuantity: inventory.potionQuantity + Math.max(0, quantity)
});

export const usePotion = (
    inventory: PlayerInventory,
    vitals: PlayerVitals,
    potion: PotionArchetype
): PotionUseResult => {
    if (inventory.potionQuantity <= 0) {
        return {
            inventory,
            vitals,
            used: false,
            message: 'No potions available.'
        };
    }

    if (vitals.currentHealth >= vitals.maxHealth) {
        return {
            inventory,
            vitals,
            used: false,
            message: 'Health is already full.'
        };
    }

    const nextHealth = Math.min(vitals.maxHealth, vitals.currentHealth + potion.healingAmount);

    return {
        inventory: {
            ...inventory,
            potionQuantity: inventory.potionQuantity - 1
        },
        vitals: {
            ...vitals,
            currentHealth: nextHealth
        },
        used: true,
        message: `${potion.displayName} restored ${nextHealth - vitals.currentHealth} health.`
    };
};
