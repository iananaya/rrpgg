import { createGeneratedSeed, normalizeSeedInput } from '../generation/adventureManifest';
import { generateAdventure, GeneratedAdventureDefinition, GenerationIssue } from '../generation/adventurePipeline';
import { BiomeId, resolveBiomeId } from '../generation/biomeProfiles';
import { createInitialRuntimeState, RuntimeState } from '../state/runtimeState';
import { createRunSummary, RunSummary } from './adventureState';

export interface ActiveGameRun {
    readonly seed: string;
    readonly adventure: GeneratedAdventureDefinition;
    readonly runtimeState: RuntimeState;
    readonly startedAtMs: number;
}

export type StartGameResult =
    | { readonly ok: true; readonly run: ActiveGameRun }
    | {
        readonly ok: false;
        readonly seed: string;
        readonly friendlyMessage: string;
        readonly diagnostics: readonly GenerationIssue[];
    };

export const parseUrlSeed = (search: string): string | null => {
    const seed = new URLSearchParams(search).get('seed');

    if (seed === null || seed.trim().length === 0) {
        return null;
    }

    return seed;
};

export const parseUrlBiome = (search: string): BiomeId | null => {
    const biome = new URLSearchParams(search).get('biome');

    if (biome === null || biome.trim().length === 0) {
        return null;
    }

    const resolved = resolveBiomeId(biome, 'url-biome');
    return resolved.ok ? resolved.biomeId : null;
};

export const startGeneratedGame = (
    seedInput: string,
    nowMs: number,
    generatedSeed = createGeneratedSeed(),
    biomeInput?: string | null
): StartGameResult => {
    const seed = seedInput.trim().length === 0 ? generatedSeed : seedInput.trim();
    const normalized = normalizeSeedInput(seed);

    if (!normalized.valid || normalized.seed === null) {
        return {
            ok: false,
            seed,
            friendlyMessage: normalized.error ?? 'Seed is invalid.',
            diagnostics: []
        };
    }

    const biome = resolveBiomeId(biomeInput, normalized.seed);

    if (!biome.ok) {
        return {
            ok: false,
            seed: normalized.seed,
            friendlyMessage: biome.error ?? 'Biome is invalid.',
            diagnostics: []
        };
    }

    const generation = generateAdventure(normalized.seed, biome.biomeId);

    if (!generation.ok) {
        return {
            ok: false,
            seed: normalized.seed,
            friendlyMessage: 'Adventure generation failed. Try again or use a different seed.',
            diagnostics: generation.issues
        };
    }

    return {
        ok: true,
        run: {
            seed: normalized.seed,
            adventure: generation.adventure,
            runtimeState: createInitialRuntimeState(generation.adventure.manifest.adventureId, {
                currentRegionId: generation.adventure.manifest.playerStart.regionId,
                playerPosition: generation.adventure.manifest.playerStart.position,
                facing: generation.adventure.manifest.playerStart.facing,
                equippedWeaponId: generation.adventure.manifest.selectedWeaponId
            }),
            startedAtMs: nowMs
        }
    };
};

export const replaySameSeed = (
    currentRun: ActiveGameRun,
    nowMs: number
): StartGameResult => startGeneratedGame(currentRun.seed, nowMs, currentRun.seed, currentRun.adventure.manifest.wildernessBiomeId);

export const startNewSeedGame = (
    nowMs: number,
    generatedSeed = createGeneratedSeed(),
    biomeInput?: string | null
): StartGameResult => startGeneratedGame('', nowMs, generatedSeed, biomeInput);

export const createVictoryRunSummary = (
    run: ActiveGameRun,
    finalState: RuntimeState,
    completedAtMs: number
): RunSummary => ({
    ...createRunSummary(finalState),
    seed: run.seed,
    adventureTitle: run.adventure.manifest.title,
    elapsedMilliseconds: Math.max(0, completedAtMs - run.startedAtMs)
});

export const formatElapsedTime = (milliseconds: number): string => {
    const totalSeconds = Math.floor(milliseconds / 1000);
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;

    return `${minutes}:${seconds.toString().padStart(2, '0')}`;
};
