export type DamageType = 'physical';

export interface WeaponArchetype {
    readonly id: string;
    readonly displayName: string;
    readonly baseDamage: number;
    readonly damageType: DamageType;
    readonly description?: string;
}

export interface PotionArchetype {
    readonly id: string;
    readonly displayName: string;
    readonly healingAmount: number;
    readonly description?: string;
}

export const basicSword: WeaponArchetype = {
    id: 'basic-sword',
    displayName: 'Basic Sword',
    baseDamage: 3,
    damageType: 'physical',
    description: 'A plain melee weapon.'
};

export const healingPotion: PotionArchetype = {
    id: 'healing-potion',
    displayName: 'Healing Potion',
    healingAmount: 4,
    description: 'Restores a small amount of health.'
};

export const weaponArchetypes: readonly WeaponArchetype[] = [
    basicSword
];

export const potionArchetypes: readonly PotionArchetype[] = [
    healingPotion
];
