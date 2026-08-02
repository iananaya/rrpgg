import { describe, expect, it } from 'vitest';
import { regions } from '../src/content/regions';
import { testEvents } from '../src/content/testEvents';
import { createInitialRuntimeState } from '../src/state/runtimeState';
import { executeEvent, findEventById, TransitionTarget } from '../src/systems/events';
import { applyTransition } from '../src/systems/transitions';
import { getRegion, isValidEntryCoordinate, RegionDefinition, RegionId } from '../src/world/region';

const transitionById = (eventId: string): TransitionTarget => {
    const event = findEventById(testEvents, eventId);

    if (event?.transition === undefined) {
        throw new Error(`Expected transition event: ${eventId}`);
    }

    return event.transition;
};

describe('region transitions', () => {
    it('looks up valid destination regions', () => {
        expect(getRegion(regions, 'town')?.displayName).toBe('Town');
        expect(getRegion(regions, transitionById('town-to-wilderness').destinationRegionId)?.id)
            .toBe('wilderness');
    });

    it('handles invalid destinations without changing state', () => {
        const state = createInitialRuntimeState();
        const result = applyTransition(state, {
            destinationRegionId: 'missing' as RegionId,
            destinationEntryPointId: 'start',
            destinationFacing: 'right'
        }, regions);

        expect(result.error).not.toBeNull();
        expect(result.state).toBe(state);
    });

    it('validates entry coordinates', () => {
        expect(isValidEntryCoordinate(regions.town, regions.town.entryPoints.start.position)).toBe(true);
        expect(isValidEntryCoordinate(regions.town, { x: 0, y: 0 })).toBe(false);
    });

    it('updates transition state', () => {
        const sourceState = {
            ...createInitialRuntimeState(),
            playerPosition: { x: 14, y: 5 }
        };
        const result = applyTransition(sourceState, transitionById('town-to-wilderness'), regions);

        expect(result.error).toBeNull();
        expect(result.state.currentRegionId).toBe('wilderness');
        expect(result.state.playerPosition).toEqual(regions.wilderness.entryPoints.fromTown.position);
        expect(result.state.facing).toBe('right');
        expect(result.state.playerPosition).not.toEqual(sourceState.playerPosition);
    });

    it.each([
        ['town-to-wilderness', regions.wilderness, 'fromTown'],
        ['wilderness-to-town', regions.town, 'fromWilderness'],
        ['wilderness-to-dungeon', regions.dungeon, 'fromWilderness'],
        ['dungeon-to-wilderness', regions.wilderness, 'fromDungeon'],
        ['dungeon-to-boss', regions['boss-room'], 'fromDungeon']
    ] as const)('moves %s to its defined destination coordinate', (_eventId, destinationRegion, entryPointId) => {
        const result = applyTransition(createInitialRuntimeState(), transitionById(_eventId), regions);
        const entryPoint = destinationRegion.entryPoints[entryPointId];

        expect(entryPoint).toBeDefined();
        expect(result.error).toBeNull();
        expect(result.state.currentRegionId).toBe(destinationRegion.id);
        expect(result.state.playerPosition).toEqual(entryPoint?.position);
        expect(result.state.facing).toBe(transitionById(_eventId).destinationFacing);
        expect(isValidEntryCoordinate(destinationRegion as RegionDefinition, result.state.playerPosition)).toBe(true);
    });

    it('preserves health across transitions', () => {
        const state = {
            ...createInitialRuntimeState(),
            playerVitals: {
                currentHealth: 3,
                maxHealth: 10
            }
        };
        const result = applyTransition(state, transitionById('town-to-wilderness'), regions);

        expect(result.state.playerVitals).toEqual({
            currentHealth: 3,
            maxHealth: 10
        });
    });

    it('preserves consumed events across transitions', () => {
        const event = findEventById(testEvents, 'wilderness-warning');

        if (event === null) {
            throw new Error('Expected wilderness-warning event.');
        }

        const consumed = executeEvent(event, createInitialRuntimeState()).state;
        const result = applyTransition(consumed, transitionById('town-to-wilderness'), regions);

        expect(result.state.events.consumedEventIds.has('wilderness-warning')).toBe(true);
    });

    it('can reach all four fixed regions through transition definitions', () => {
        const visited = new Set<RegionId>(['town']);
        const route = [
            'town-to-wilderness',
            'wilderness-to-dungeon',
            'dungeon-to-boss'
        ];
        const finalState = route.reduce((state, eventId) => {
            const result = applyTransition(state, transitionById(eventId), regions);

            if (result.error !== null) {
                throw new Error(result.error);
            }

            visited.add(result.state.currentRegionId);
            return result.state;
        }, createInitialRuntimeState());

        expect(finalState.currentRegionId).toBe('boss-room');
        expect([...visited].sort()).toEqual(['boss-room', 'dungeon', 'town', 'wilderness']);
    });
});
