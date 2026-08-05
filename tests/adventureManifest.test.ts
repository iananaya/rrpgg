import { describe, expect, it } from 'vitest';
import {
    AdventureManifest,
    generateFixedAdventureManifest,
    getDeterministicManifestFields,
    normalizeSeedInput,
    resolveSeedForNewGame,
    validateAdventureManifest
} from '../src/generation/adventureManifest';
import { createInitialRuntimeState } from '../src/state/runtimeState';

describe('adventure manifest', () => {
    it('generates identical deterministic manifest fields for the same seed', () => {
        const first = generateFixedAdventureManifest('same-seed', '2026-01-01T00:00:00.000Z');
        const second = generateFixedAdventureManifest('same-seed', '2026-02-01T00:00:00.000Z');

        expect(getDeterministicManifestFields(first)).toEqual(getDeterministicManifestFields(second));
        expect(first.creationMetadata.createdAt).not.toBe(second.creationMetadata.createdAt);
    });

    it('allows different seeds to produce different cosmetic manifest fields', () => {
        const first = getDeterministicManifestFields(generateFixedAdventureManifest('alpha-seed'));
        const second = getDeterministicManifestFields(generateFixedAdventureManifest('omega-seed'));

        expect({
            id: first.adventureId,
            title: first.title,
            names: first.regions,
            cosmeticVariant: first.cosmeticVariant,
            eventMessageVariant: first.eventMessageVariant
        }).not.toEqual({
            id: second.adventureId,
            title: second.title,
            names: second.regions,
            cosmeticVariant: second.cosmeticVariant,
            eventMessageVariant: second.eventMessageVariant
        });
    });

    it('keeps runtime mutations separate from the manifest', () => {
        const manifest = generateFixedAdventureManifest('immutable-run');
        const before = getDeterministicManifestFields(manifest);
        const runtimeState = {
            ...createInitialRuntimeState(manifest.adventureId),
            playerVitals: {
                currentHealth: 1,
                maxHealth: 10
            },
            inventory: {
                equippedWeaponId: manifest.selectedWeaponId,
                potionQuantity: 3
            }
        };

        expect(runtimeState.manifestId).toBe(manifest.adventureId);
        expect(getDeterministicManifestFields(manifest)).toEqual(before);
    });

    it('handles blank seeds by generating a replacement seed for a new game', () => {
        expect(resolveSeedForNewGame('   ', 'generated-seed')).toBe('generated-seed');
    });

    it('rejects invalid manual seed input', () => {
        expect(normalizeSeedInput('bad\nseed')).toEqual({
            valid: false,
            seed: null,
            error: 'Seed may only contain printable ASCII characters.'
        });
    });

    it('validates a generated manifest schema', () => {
        expect(validateAdventureManifest(generateFixedAdventureManifest('valid-manifest'))).toEqual({
            valid: true,
            errors: []
        });
    });

    it('stores deterministic wilderness biome selection', () => {
        const forest = generateFixedAdventureManifest('biome-manifest', '2026-01-01T00:00:00.000Z', 'forest');
        const mountain = generateFixedAdventureManifest('biome-manifest', '2026-01-01T00:00:00.000Z', 'mountain');

        expect(forest.wildernessBiomeId).toBe('forest');
        expect(mountain.wildernessBiomeId).toBe('mountain');
        expect(forest.structuralPlanId).toBe(mountain.structuralPlanId);
        expect(forest.wildernessRealizationId).not.toBe(mountain.wildernessRealizationId);
        expect(generateFixedAdventureManifest('biome-auto').wildernessBiomeId).toBe(generateFixedAdventureManifest('biome-auto').wildernessBiomeId);
    });

    it('rejects invalid biome input', () => {
        expect(() => generateFixedAdventureManifest('bad-biome', '2026-01-01T00:00:00.000Z', 'swamp')).toThrow('Unknown biome');
    });

    it('rejects an invalid manifest schema', () => {
        const manifest: AdventureManifest = {
            ...generateFixedAdventureManifest('invalid-manifest'),
            selectedBossId: 'missing-boss'
        };

        expect(validateAdventureManifest(manifest).errors).toContain('Manifest references unknown boss: missing-boss');
    });
});
