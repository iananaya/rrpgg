import { EventDefinition } from '../systems/events';

export const testEvents: readonly EventDefinition[] = [
    {
        id: 'room-note',
        type: 'message',
        activation: 'enter',
        repeatable: false,
        title: 'Old Sign',
        message: 'The sign reads: keep moving one step at a time.'
    },
    {
        id: 'healing-spring',
        type: 'heal',
        activation: 'enter',
        repeatable: true,
        title: 'Healing Spring',
        message: 'The spring restores your health.'
    },
    {
        id: 'north-exit-test',
        type: 'transition-test',
        activation: 'interact',
        repeatable: true,
        title: 'Transition Test',
        message: 'A transition to another area would happen here.'
    }
];
