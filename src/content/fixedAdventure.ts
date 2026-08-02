import { bossArchetypes } from './bosses';
import { enemyArchetypes } from './enemies';
import { healingPotion, potionArchetypes, weaponArchetypes } from './items';
import { regions, startingRegionId } from './regions';
import { testEvents } from './testEvents';
import { FixedAdventureDefinition } from '../systems/adventureValidation';
import { basicSword } from './items';

export const fixedAdventure: FixedAdventureDefinition = {
    regions,
    events: testEvents,
    enemies: enemyArchetypes,
    bosses: bossArchetypes,
    weapons: weaponArchetypes,
    potions: potionArchetypes,
    startingRegionId,
    startingEntryPointId: 'start',
    startingWeaponId: basicSword.id,
    potionId: healingPotion.id
};
