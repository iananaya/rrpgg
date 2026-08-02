import { RuntimeState } from '../state/runtimeState';
import { RegionRegistry, getRegion, isValidEntryCoordinate } from '../world/region';
import { TransitionTarget } from './events';

export interface TransitionResult {
    readonly state: RuntimeState;
    readonly error: string | null;
}

export const applyTransition = (
    state: RuntimeState,
    target: TransitionTarget,
    regions: RegionRegistry
): TransitionResult => {
    const destination = getRegion(regions, target.destinationRegionId);

    if (destination === null) {
        return {
            state,
            error: `Unknown destination region: ${target.destinationRegionId}`
        };
    }

    const entryPoint = destination.entryPoints[target.destinationEntryPointId];

    if (entryPoint === undefined) {
        return {
            state,
            error: `Unknown entry point: ${target.destinationEntryPointId}`
        };
    }

    if (!isValidEntryCoordinate(destination, entryPoint.position)) {
        return {
            state,
            error: `Entry point is not walkable: ${target.destinationEntryPointId}`
        };
    }

    return {
        state: {
            ...state,
            currentRegionId: destination.id,
            playerPosition: entryPoint.position,
            facing: target.destinationFacing,
            run: {
                ...state.run,
                visitedRegionIds: new Set([...state.run.visitedRegionIds, destination.id])
            }
        },
        error: null
    };
};
