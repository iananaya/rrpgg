import { Cameras, GameObjects, Input, Scene, Time } from 'phaser';
import { MovementInput } from '../input/MovementInput';
import { Direction, attemptMove } from '../../systems/movement';
import { bossArchetypes } from '../../content/bosses';
import { enemyArchetypes } from '../../content/enemies';
import { healingPotion, potionArchetypes, weaponArchetypes } from '../../content/items';
import { regions } from '../../content/regions';
import { testEvents } from '../../content/testEvents';
import { AdventureManifest } from '../../generation/adventureManifest';
import { GenerationIssue, GeneratedAdventureDefinition } from '../../generation/adventurePipeline';
import { renderDungeonAscii } from '../../generation/dungeonGenerator';
import { calculateMinimapCameraFootprint, coarseToMinimapPosition, nextMinimapMode, refinedToCoarsePosition, MinimapMode, WildernessMinimapData } from '../../generation/wildernessMinimap';
import { getTerrainDescriptorAt } from '../../generation/terrainInterpreter';
import { WildernessZoneDefinition } from '../../generation/wildernessGenerator';
import { findContainingWildernessZone, renderWildernessAscii, renderWildernessCoarseAscii, renderWildernessHierarchySummary, renderWildernessZoneAscii, WILDERNESS_REFINEMENT_SCALE_FOR_MINIMAP } from '../../generation/wildernessGenerator';
import { createInitialRuntimeState, RuntimeState } from '../../state/runtimeState';
import { EventActivation, executeEvent, getFacingTilePosition, getTileEventId, resolveEventForTile } from '../../systems/events';
import { CombatAction, CombatEffect, CombatOutcome, CombatState, createCombatState, findEnemyById, resolveCombatAction } from '../../systems/combat';
import { CombatPresentationState, isActiveCombatRevealCallback, resolveCombatOutcomePresentation } from '../../systems/combatPresentation';
import { ActiveGameRun, StartGameResult, createVictoryRunSummary, formatElapsedTime, parseUrlSeed, replaySameSeed, startGeneratedGame, startNewSeedGame } from '../../systems/gameFlow';
import { parseUrlBiome } from '../../systems/gameFlow';
import { findPotionById, findWeaponById, usePotion } from '../../systems/inventory';
import { applyTransition } from '../../systems/transitions';
import { GridPosition, PixelPosition, TILE_SIZE } from '../../world/grid';
import { WorldViewportLayout, getCameraScrollForTarget, getExplorationCameraZoomForRegion, getVisibleTileCoverage, getWorldViewportLayout, getZoomedViewportDimensions, gridToWorldPixel } from '../../world/camera';
import { RegionDefinition, RegionRegistry, getRegion } from '../../world/region';
import { Tile, TileMap } from '../../world/tileMap';

const REGION_DEPTH = 0;
const PLAYER_DEPTH = 10;
const HUD_DEPTH = 20;
const PANEL_DEPTH = 30;
const COMBAT_EFFECT_DELAY_MS = 700;

const terrainVisuals: Readonly<Record<string, { readonly fill: number; readonly debugLabel: string }>> = {
    'forest-floor': { fill: 0x48634b, debugLabel: 'forest floor' },
    'woodland-trail': { fill: 0x7a6f4d, debugLabel: 'woodland trail' },
    'dense-grove': { fill: 0x243d2c, debugLabel: 'dense grove' },
    meadow: { fill: 0x6f8f5f, debugLabel: 'meadow' },
    'thicket-edge': { fill: 0x35533a, debugLabel: 'thicket edge' },
    'old-growth-clearing': { fill: 0x8a814f, debugLabel: 'old-growth clearing' },
    'rock-ground': { fill: 0x686d70, debugLabel: 'rock ground' },
    'ridge-path': { fill: 0x8a8170, debugLabel: 'ridge path' },
    'cliff-mass': { fill: 0x30343a, debugLabel: 'cliff mass' },
    'narrow-pass': { fill: 0x555a60, debugLabel: 'narrow pass' },
    plateau: { fill: 0x7d8587, debugLabel: 'plateau' },
    'scree-edge': { fill: 0x4c5157, debugLabel: 'scree edge' },
    overlook: { fill: 0x9a927d, debugLabel: 'overlook' }
};

export class GameScene extends Scene {
    private movementInput: MovementInput | null = null;
    private interactionKey: Input.Keyboard.Key | null = null;
    private inventoryKey: Input.Keyboard.Key | null = null;
    private minimapKey: Input.Keyboard.Key | null = null;
    private attackKey: Input.Keyboard.Key | null = null;
    private combatPotionKey: Input.Keyboard.Key | null = null;
    private fleeKey: Input.Keyboard.Key | null = null;
    private restartKey: Input.Keyboard.Key | null = null;
    private newAdventureKey: Input.Keyboard.Key | null = null;
    private titleKey: Input.Keyboard.Key | null = null;
    private debugKey: Input.Keyboard.Key | null = null;
    private debugCopySeedKey: Input.Keyboard.Key | null = null;
    private debugAsciiKey: Input.Keyboard.Key | null = null;
    private dismissKeys: Input.Keyboard.Key[] = [];
    private usePotionKeys: Input.Keyboard.Key[] = [];
    private activeRun: ActiveGameRun | null = null;
    private activeManifest: AdventureManifest | null = null;
    private activeAdventure: GeneratedAdventureDefinition | null = null;
    private activeRegions: RegionRegistry = regions;
    private runtimeState: RuntimeState = createInitialRuntimeState();
    private combatState: CombatState | null = null;
    private queuedCombatEffects: CombatEffect[] = [];
    private queuedCombatOutcome: CombatOutcome | null = null;
    private queuedCombatEnemyName = '';
    private combatInputLocked = false;
    private combatPresentationState: CombatPresentationState = 'inactive';
    private combatSessionId = 0;
    private combatEffectTimer: Time.TimerEvent | null = null;
    private regionLayer: GameObjects.Container | null = null;
    private playerBody: GameObjects.Rectangle | null = null;
    private facingMarker: GameObjects.Rectangle | null = null;
    private healthText: GameObjects.Text | null = null;
    private eventPanel: GameObjects.Container | null = null;
    private inventoryPanel: GameObjects.Container | null = null;
    private combatPanel: GameObjects.Container | null = null;
    private victoryPanel: GameObjects.Container | null = null;
    private debugPanel: GameObjects.Container | null = null;
    private minimapBase: GameObjects.Graphics | null = null;
    private minimapOverlay: GameObjects.Graphics | null = null;
    private minimapMode: MinimapMode = 'off';
    private minimapData: WildernessMinimapData | null = null;
    private worldCamera: Cameras.Scene2D.Camera | null = null;
    private uiCamera: Cameras.Scene2D.Camera | null = null;
    private titleOverlayElement: HTMLDivElement | null = null;
    private generationOverlayElement: HTMLDivElement | null = null;
    private currentWorldLayout: WorldViewportLayout | null = null;

    constructor() {
        super('GameScene');
    }

    create(): void {
        if (this.input.keyboard === null) {
            throw new Error('Keyboard input is required for this prototype.');
        }

        this.initializeCameras();
        this.movementInput = new MovementInput(this.input.keyboard);
        this.interactionKey = this.input.keyboard.addKey(Input.Keyboard.KeyCodes.E);
        this.inventoryKey = this.input.keyboard.addKey(Input.Keyboard.KeyCodes.I);
        this.minimapKey = this.input.keyboard.addKey(Input.Keyboard.KeyCodes.TAB);
        this.attackKey = this.input.keyboard.addKey(Input.Keyboard.KeyCodes.A);
        this.combatPotionKey = this.input.keyboard.addKey(Input.Keyboard.KeyCodes.P);
        this.fleeKey = this.input.keyboard.addKey(Input.Keyboard.KeyCodes.F);
        this.restartKey = this.input.keyboard.addKey(Input.Keyboard.KeyCodes.R);
        this.newAdventureKey = this.input.keyboard.addKey(Input.Keyboard.KeyCodes.N);
        this.titleKey = this.input.keyboard.addKey(Input.Keyboard.KeyCodes.T);

        if (import.meta.env.DEV) {
            this.debugKey = this.input.keyboard.addKey(Input.Keyboard.KeyCodes.F9);
            this.debugCopySeedKey = this.input.keyboard.addKey(Input.Keyboard.KeyCodes.C);
            this.debugAsciiKey = this.input.keyboard.addKey(Input.Keyboard.KeyCodes.M);
        }
        this.dismissKeys = [
            this.input.keyboard.addKey(Input.Keyboard.KeyCodes.ENTER),
            this.input.keyboard.addKey(Input.Keyboard.KeyCodes.SPACE),
            this.input.keyboard.addKey(Input.Keyboard.KeyCodes.ESC)
        ];
        this.usePotionKeys = [
            this.input.keyboard.addKey(Input.Keyboard.KeyCodes.ENTER),
            this.input.keyboard.addKey(Input.Keyboard.KeyCodes.SPACE)
        ];

        this.showTitleScreen('', parseUrlSeed(window.location.search) ?? '', parseUrlBiome(window.location.search) ?? '');
    }

    update(_time: number, _delta: number): void {
        if (this.activeManifest === null) {
            return;
        }

        if (import.meta.env.DEV && this.consumeDebugInput()) {
            return;
        }

        if (import.meta.env.DEV && this.consumeMinimapInput()) {
            return;
        }

        if (this.victoryPanel !== null) {
            this.consumeVictoryInput();
            return;
        }

        if (this.eventPanel !== null) {
            this.consumeDismissInput();
            return;
        }

        if (this.combatPanel !== null) {
            this.consumeCombatInput();
            return;
        }

        if (this.inventoryPanel !== null) {
            this.consumeInventoryInput();
            return;
        }

        if (this.consumeInventoryToggleInput()) {
            return;
        }

        if (this.consumeInteractionInput()) {
            return;
        }

        if (this.movementInput === null) {
            return;
        }

        const direction = this.movementInput.consumeDirection(_time);

        if (direction === null) {
            return;
        }

        const result = attemptMove({
            from: this.runtimeState.playerPosition,
            direction
        }, this.getCurrentTileMap());

        this.runtimeState = {
            ...this.runtimeState,
            playerPosition: result.position,
            facing: result.facing
        };
        this.syncPlayerFromRuntimeState();

        if (result.moved) {
            this.tryEventAt(this.runtimeState.playerPosition, 'enter');
        }
    }

    private showTitleScreen(errorMessage = '', seedValue = '', biomeValue = ''): void {
        this.clearActiveRunPresentation();
        this.titleOverlayElement?.remove();
        this.generationOverlayElement?.remove();
        this.generationOverlayElement = null;

        const parent = this.game.canvas.parentElement ?? document.body;
        parent.style.position = 'relative';
        const overlay = document.createElement('div');
        overlay.style.position = 'absolute';
        overlay.style.inset = '0';
        overlay.style.display = 'flex';
        overlay.style.alignItems = 'center';
        overlay.style.justifyContent = 'center';
        overlay.style.background = '#10151f';
        overlay.style.color = '#ffffff';
        overlay.style.fontFamily = 'Arial, sans-serif';
        overlay.style.zIndex = '10';

        const panel = document.createElement('div');
        panel.style.width = '360px';
        panel.style.display = 'grid';
        panel.style.gap = '12px';

        const title = document.createElement('h1');
        title.textContent = 'Procedural Micro-RPG';
        title.style.margin = '0';
        title.style.fontSize = '28px';

        const seedInput = document.createElement('input');
        seedInput.placeholder = 'Optional seed';
        seedInput.value = seedValue;
        seedInput.maxLength = 64;
        seedInput.style.padding = '10px 12px';
        seedInput.style.fontSize = '16px';

        const button = document.createElement('button');
        button.textContent = 'New Game';
        button.style.padding = '10px 12px';
        button.style.fontSize = '16px';
        button.style.cursor = 'pointer';

        const biomeSelect = document.createElement('select');
        for (const value of ['', 'forest', 'mountain']) {
            const option = document.createElement('option');
            option.value = value;
            option.textContent = value.length === 0 ? 'Seed chooses biome' : value;
            biomeSelect.append(option);
        }
        biomeSelect.value = biomeValue;
        biomeSelect.style.padding = '10px 12px';
        biomeSelect.style.fontSize = '16px';

        const hint = document.createElement('p');
        hint.textContent = 'Blank seed creates a new seed. Reusing a seed and biome recreates the same adventure.';
        hint.style.margin = '0';
        hint.style.color = '#d8dde8';
        hint.style.fontSize = '14px';

        const error = document.createElement('p');
        error.textContent = errorMessage;
        error.style.margin = '0';
        error.style.minHeight = '18px';
        error.style.color = '#ff9f9f';
        error.style.fontSize = '14px';
        error.style.whiteSpace = 'pre-wrap';

        const start = (): void => {
            this.requestNewGame(seedInput.value, biomeSelect.value);
        };

        button.addEventListener('click', start);
        seedInput.addEventListener('keydown', (event) => {
            if (event.key === 'Enter') {
                start();
            }
        });

        panel.append(title, seedInput, biomeSelect, button, hint, error);
        overlay.append(panel);
        parent.append(overlay);
        this.titleOverlayElement = overlay;
        seedInput.focus();
    }

    private requestNewGame(seedInput: string, biomeInput?: string | null): void {
        this.showGenerationStatus(seedInput.trim().length === 0 ? 'new seed' : seedInput.trim());

        window.setTimeout(() => {
            this.startNewGame(seedInput, biomeInput);
        }, 0);
    }

    private startNewGame(seedInput: string, biomeInput?: string | null): void {
        try {
            this.handleStartGameResult(startGeneratedGame(seedInput, Date.now(), undefined, biomeInput));
        } catch (error) {
            this.showTitleScreen(`Adventure generation failed unexpectedly.\n${error instanceof Error ? error.message : String(error)}`, seedInput, biomeInput ?? '');
        }
    }

    private handleStartGameResult(result: StartGameResult): void {
        if (!result.ok) {
            this.showGenerationFailureScreen(result.seed, result.friendlyMessage, result.diagnostics);
            return;
        }

        this.activateRun(result.run);
    }

    private activateRun(run: ActiveGameRun): void {
        this.clearActiveRunPresentation();
        this.activeRun = run;
        this.activeAdventure = run.adventure;
        this.activeManifest = run.adventure.manifest;
        this.activeRegions = run.adventure.regions;
        this.runtimeState = run.runtimeState;

        if (import.meta.env.DEV && new URLSearchParams(window.location.search).has('debugWilderness')) {
            console.info(renderWildernessAscii(run.adventure.wilderness));
        }

        if (import.meta.env.DEV && new URLSearchParams(window.location.search).has('debugDungeon')) {
            console.info(renderDungeonAscii(run.adventure.dungeon));
        }

        this.titleOverlayElement?.remove();
        this.titleOverlayElement = null;
        this.generationOverlayElement?.remove();
        this.generationOverlayElement = null;
        this.renderCurrentRegion();
        this.updateWorldCameraBounds();
        this.createPlayer();
        this.createHud();
        this.createMinimapForActiveAdventure();
        this.syncPlayerFromRuntimeState();
        this.tryEventAt(this.runtimeState.playerPosition, 'enter');
    }

    private showGenerationStatus(seedLabel: string): void {
        this.titleOverlayElement?.remove();
        this.titleOverlayElement = null;
        this.generationOverlayElement?.remove();

        const parent = this.game.canvas.parentElement ?? document.body;
        parent.style.position = 'relative';
        const overlay = document.createElement('div');
        overlay.style.position = 'absolute';
        overlay.style.inset = '0';
        overlay.style.display = 'flex';
        overlay.style.alignItems = 'center';
        overlay.style.justifyContent = 'center';
        overlay.style.background = '#10151f';
        overlay.style.color = '#ffffff';
        overlay.style.fontFamily = 'Arial, sans-serif';
        overlay.style.zIndex = '10';
        overlay.textContent = `Generating and validating adventure (${seedLabel})...`;
        parent.append(overlay);
        this.generationOverlayElement = overlay;
    }

    private showGenerationFailureScreen(seed: string, friendlyMessage: string, issues: readonly GenerationIssue[]): void {
        const diagnostics = issues.slice(0, 6).map((issue) => {
            const location = [
                issue.regionId,
                issue.coordinate === undefined ? null : `(${issue.coordinate.x},${issue.coordinate.y})`,
                issue.id
            ].filter((value) => value !== null && value !== undefined).join(' ');

            return `${issue.stage}/${issue.rule}${location.length === 0 ? '' : ` ${location}`}: ${issue.message}`;
        }).join('\n');
        const message = import.meta.env.DEV && diagnostics.length > 0
            ? `${friendlyMessage}\nSeed: ${seed}\n\nDiagnostics:\n${diagnostics}`
            : `${friendlyMessage}\nSeed: ${seed}`;

        this.showTitleScreen(message, seed);
    }

    private renderCurrentRegion(): void {
        const region = this.getCurrentRegion();
        const tileMap = this.getCurrentTileMap();
        const worldCamera = this.getWorldCamera();
        worldCamera.setZoom(this.getCameraZoomForCurrentRegion());
        const layout = this.getWorldLayout(tileMap);

        worldCamera.setBackgroundColor(region.render.backgroundColor);
        this.regionLayer?.destroy();
        this.regionLayer = this.add.container(0, 0).setDepth(REGION_DEPTH);
        this.showOnWorldCamera(this.regionLayer);

        for (let y = 0; y < tileMap.height; y += 1) {
            for (let x = 0; x < tileMap.width; x += 1) {
                const tilePosition: GridPosition = { x, y };
                const tile = tileMap.tiles[y]?.[x];

                if (tile === undefined) {
                    continue;
                }

                const pixel = gridToWorldPixel(tilePosition, TILE_SIZE, layout);

                this.regionLayer.add(this.add.rectangle(
                    pixel.x,
                    pixel.y,
                    TILE_SIZE,
                    TILE_SIZE,
                    this.getTileColor(tile, region, tilePosition)
                ));
            }
        }

        this.regionLayer.add(this.add.rectangle(
            layout.mapOffset.x + tileMap.width * TILE_SIZE / 2,
            layout.mapOffset.y + tileMap.height * TILE_SIZE / 2,
            tileMap.width * TILE_SIZE,
            tileMap.height * TILE_SIZE,
            0x000000,
            0
        ).setStrokeStyle(2, 0x9aa6b8));
    }

    private getTileColor(tile: Tile, region: RegionDefinition, position: GridPosition): number {
        if (region.id === 'wilderness' && this.activeAdventure !== null) {
            const descriptor = getTerrainDescriptorAt(this.activeAdventure.wildernessTerrain, position);

            if (descriptor !== null) {
                return terrainVisuals[descriptor.biomeTag]?.fill ?? region.render.floorColor;
            }
        }

        switch (tile.kind) {
            case 'floor':
                return tile.eventId === undefined ? region.render.floorColor : region.render.eventColor;
            case 'wall':
                return region.render.wallColor;
        }
    }

    private createPlayer(): void {
        this.playerBody?.destroy();
        this.facingMarker?.destroy();
        this.playerBody = this.add.rectangle(0, 0, TILE_SIZE - 8, TILE_SIZE - 8, 0xd9d36a)
            .setDepth(PLAYER_DEPTH);
        this.facingMarker = this.add.rectangle(0, 0, 8, 8, 0x2a2e38)
            .setDepth(PLAYER_DEPTH + 1);
        this.showOnWorldCamera([this.playerBody, this.facingMarker]);
    }

    private createHud(): void {
        this.healthText?.destroy();
        this.healthText = this.add.text(24, 24, '', {
            fontFamily: 'Arial',
            fontSize: 18,
            color: '#ffffff'
        }).setDepth(HUD_DEPTH).setScrollFactor(0);
        this.showOnUiCamera(this.healthText);
        this.renderHud();
    }

    private renderHud(): void {
        if (this.healthText === null) {
            return;
        }

        const vitals = this.runtimeState.playerVitals;
        const seed = this.activeManifest?.seed ?? 'none';
        const biome = this.activeManifest?.wildernessBiomeId ?? 'none';
        this.healthText.setText(`${this.getCurrentRegionDisplayName()} | Biome ${biome} | Health ${vitals.currentHealth}/${vitals.maxHealth} | Weapon ${this.getEquippedWeaponName()} | Potions ${this.runtimeState.inventory.potionQuantity} | Seed ${seed} | Move: Arrows/WASD | E: Interact | I: Inventory`);
    }

    private syncPlayerFromRuntimeState(): void {
        if (this.playerBody === null || this.facingMarker === null) {
            return;
        }

        const pixel = gridToWorldPixel(
            this.runtimeState.playerPosition,
            TILE_SIZE,
            this.getWorldLayout(this.getCurrentTileMap())
        );

        this.playerBody.setPosition(pixel.x, pixel.y);
        this.playerBody.setDepth(PLAYER_DEPTH);
        this.facingMarker.setPosition(
            pixel.x + this.getFacingOffset(this.runtimeState.facing).x,
            pixel.y + this.getFacingOffset(this.runtimeState.facing).y
        );
        this.facingMarker.setDepth(PLAYER_DEPTH + 1);
        this.syncCameraToPlayer();
        this.renderMinimapOverlay();
    }

    private consumeInteractionInput(): boolean {
        if (this.interactionKey === null || !Input.Keyboard.JustDown(this.interactionKey)) {
            return false;
        }

        this.tryEventAt(getFacingTilePosition(this.runtimeState.playerPosition, this.runtimeState.facing), 'interact');
        return this.eventPanel !== null;
    }

    private consumeMinimapInput(): boolean {
        if (this.minimapKey === null || !Input.Keyboard.JustDown(this.minimapKey)) {
            return false;
        }

        this.minimapMode = nextMinimapMode(this.minimapMode);
        this.renderMinimapBase();
        this.renderMinimapOverlay();
        return true;
    }

    private consumeDebugInput(): boolean {
        if (!import.meta.env.DEV) {
            return false;
        }

        if (this.debugPanel !== null) {
            if (this.debugKey !== null && Input.Keyboard.JustDown(this.debugKey)) {
                this.closeDebugPanel();
                return true;
            }

            if (this.debugCopySeedKey !== null && Input.Keyboard.JustDown(this.debugCopySeedKey)) {
                void navigator.clipboard?.writeText(this.activeManifest?.seed ?? '');
                return true;
            }

            if (this.debugAsciiKey !== null && Input.Keyboard.JustDown(this.debugAsciiKey)) {
                this.logAsciiMaps();
                return true;
            }

            return true;
        }

        if (this.debugKey !== null && Input.Keyboard.JustDown(this.debugKey)) {
            this.showDebugPanel();
            return true;
        }

        return false;
    }

    private consumeInventoryToggleInput(): boolean {
        if (this.inventoryKey === null || !Input.Keyboard.JustDown(this.inventoryKey)) {
            return false;
        }

        this.showInventoryPanel();
        return true;
    }

    private consumeInventoryInput(): void {
        if (
            this.inventoryKey !== null
            && Input.Keyboard.JustDown(this.inventoryKey)
        ) {
            this.closeInventoryPanel();
            return;
        }

        if (this.dismissKeys.some((key) => key.keyCode === Input.Keyboard.KeyCodes.ESC && Input.Keyboard.JustDown(key))) {
            this.closeInventoryPanel();
            return;
        }

        if (!this.usePotionKeys.some((key) => Input.Keyboard.JustDown(key))) {
            return;
        }

        const potion = this.getSelectedPotion();

        if (potion === null) {
            this.showInventoryPanel('Potion content could not be resolved.');
            return;
        }

        const result = usePotion(this.runtimeState.inventory, this.runtimeState.playerVitals, potion);
        this.runtimeState = {
            ...this.runtimeState,
            inventory: result.inventory,
            playerVitals: result.vitals
        };
        this.renderHud();
        this.showInventoryPanel(result.message);
    }

    private consumeDismissInput(): void {
        if (!this.dismissKeys.some((key) => Input.Keyboard.JustDown(key))) {
            return;
        }

        this.eventPanel?.destroy();
        this.eventPanel = null;
    }

    private tryEventAt(position: GridPosition, activation: EventActivation): void {
        const tileEventId = getTileEventId(this.getCurrentTileMap(), position);

        const event = resolveEventForTile(
            tileEventId,
            this.getActiveEvents(),
            activation,
            this.runtimeState
        );

        if (event === null) {
            return;
        }

        if (event.type === 'battle') {
            this.startCombat(event.id, event.enemyId);
            return;
        }

        const result = executeEvent(event, this.runtimeState);
        this.runtimeState = result.state;

        if (result.transition !== undefined) {
            const transition = applyTransition(this.runtimeState, result.transition, this.activeRegions);
            this.runtimeState = transition.state;

            if (transition.error !== null) {
                this.renderHud();
                this.showEventPanel('Transition Error', transition.error);
                return;
            }

            this.renderCurrentRegion();
            this.updateWorldCameraBounds();
            this.syncPlayerFromRuntimeState();
            this.renderMinimapBase();
            this.renderMinimapOverlay();
        }

        this.renderHud();
        this.showEventPanel(result.title, result.message);
        this.renderMinimapOverlay();
    }

    private startCombat(eventId: string, enemyId: string | undefined): void {
        if (enemyId === undefined) {
            this.showEventPanel('Battle Error', 'Battle event is missing an enemy.');
            return;
        }

        const boss = findEnemyById(this.getActiveBosses(), enemyId);
        const enemy = boss ?? findEnemyById(this.getActiveEnemies(), enemyId);

        if (enemy === null) {
            this.showEventPanel('Battle Error', `Unknown enemy: ${enemyId}`);
            return;
        }

        this.combatState = createCombatState(eventId, enemy, {
            canFlee: boss === null,
            isBoss: boss !== null
        });
        this.queuedCombatEffects = [];
        this.queuedCombatOutcome = null;
        this.queuedCombatEnemyName = '';
        this.combatInputLocked = false;
        this.combatPresentationState = 'awaiting-player';
        this.combatSessionId += 1;
        this.cancelCombatEffectTimer();
        this.showCombatPanel();
    }

    private consumeCombatInput(): void {
        if (this.combatPresentationState === 'revealing-effects') {
            return;
        }

        if (this.combatState === null) {
            this.closeCombatPanel();
            return;
        }

        if (this.combatInputLocked) {
            return;
        }

        if (this.attackKey !== null && Input.Keyboard.JustDown(this.attackKey)) {
            this.resolveCombatInput('attack');
            return;
        }

        if (this.combatPotionKey !== null && Input.Keyboard.JustDown(this.combatPotionKey)) {
            this.resolveCombatInput('use-potion');
            return;
        }

        if (this.fleeKey !== null && Input.Keyboard.JustDown(this.fleeKey)) {
            this.resolveCombatInput('flee');
        }
    }

    private resolveCombatInput(action: CombatAction): void {
        if (this.combatState === null) {
            return;
        }

        const enemy = findEnemyById([...this.getActiveEnemies(), ...this.getActiveBosses()], this.combatState.enemyId);
        const weapon = findWeaponById(this.getActiveWeapons(), this.runtimeState.inventory.equippedWeaponId);
        const potion = this.getSelectedPotion();

        if (enemy === null || weapon === null || potion === null) {
            this.closeCombatPanel();
            this.showEventPanel('Combat Error', 'Combat content could not be resolved.');
            return;
        }

        const result = resolveCombatAction(
            action,
            this.runtimeState,
            this.combatState,
            enemy,
            weapon,
            potion
        );

        if (result.outcome.type === 'fled') {
            this.runtimeState = result.runtimeState;
            this.renderHud();
            this.closeCombatPanel();
            return;
        }

        this.queuedCombatEffects = [...result.effects];
        this.queuedCombatOutcome = result.outcome;
        this.queuedCombatEnemyName = enemy.displayName;
        this.combatInputLocked = true;
        this.combatPresentationState = 'revealing-effects';
        this.revealNextCombatEffect(this.combatSessionId);
    }

    private showEventPanel(title: string, message: string): void {
        this.eventPanel?.destroy();

        const width = 640;
        const height = 150;
        const x = 512;
        const y = 612;
        const background = this.add.rectangle(0, 0, width, height, 0x10151f, 0.94)
            .setStrokeStyle(2, 0xd9d36a);
        const titleText = this.add.text(-width / 2 + 24, -height / 2 + 20, title, {
            fontFamily: 'Arial',
            fontSize: 22,
            color: '#ffffff'
        });
        const bodyText = this.add.text(-width / 2 + 24, -height / 2 + 56, `${message}\n\nPress Enter, Space, or Escape.`, {
            fontFamily: 'Arial',
            fontSize: 16,
            color: '#d8dde8',
            wordWrap: { width: width - 48 }
        });

        this.eventPanel = this.add.container(x, y, [
            background,
            titleText,
            bodyText
        ]).setDepth(PANEL_DEPTH).setScrollFactor(0);
        this.showOnUiCamera(this.eventPanel);
    }

    private showInventoryPanel(statusMessage = ''): void {
        this.inventoryPanel?.destroy();

        const width = 520;
        const height = 180;
        const x = 512;
        const y = 584;
        const weapon = findWeaponById(this.getActiveWeapons(), this.runtimeState.inventory.equippedWeaponId);
        const potion = this.getSelectedPotion();
        const vitals = this.runtimeState.playerVitals;
        const lines = [
            `Weapon: ${weapon?.displayName ?? 'Unknown weapon'}${weapon === null ? '' : ` (${weapon.baseDamage} ${weapon.damageType})`}`,
            `Potions: ${this.runtimeState.inventory.potionQuantity}${potion === null ? '' : ` (${potion.healingAmount} healing)`}`,
            `Health: ${vitals.currentHealth}/${vitals.maxHealth}`,
            statusMessage,
            'Enter/Space: Use potion | I/Escape: Close'
        ].filter((line) => line.length > 0);

        const background = this.add.rectangle(0, 0, width, height, 0x10151f, 0.96)
            .setStrokeStyle(2, 0xd9d36a);
        const titleText = this.add.text(-width / 2 + 24, -height / 2 + 20, 'Inventory', {
            fontFamily: 'Arial',
            fontSize: 22,
            color: '#ffffff'
        });
        const bodyText = this.add.text(-width / 2 + 24, -height / 2 + 58, lines.join('\n'), {
            fontFamily: 'Arial',
            fontSize: 16,
            color: '#d8dde8',
            wordWrap: { width: width - 48 }
        });

        this.inventoryPanel = this.add.container(x, y, [
            background,
            titleText,
            bodyText
        ]).setDepth(PANEL_DEPTH).setScrollFactor(0);
        this.showOnUiCamera(this.inventoryPanel);
    }

    private closeInventoryPanel(): void {
        this.inventoryPanel?.destroy();
        this.inventoryPanel = null;
    }

    private showDebugPanel(): void {
        if (!import.meta.env.DEV || this.activeAdventure === null || this.activeManifest === null) {
            return;
        }

        this.debugPanel?.destroy();
        const width = 700;
        const height = 500;
        const x = 512;
        const y = 384;
        const tileMap = this.getCurrentTileMap();
        const layout = this.getWorldLayout(tileMap);
        const camera = this.getWorldCamera();
        const playerWorld = this.playerBody === null
            ? gridToWorldPixel(this.runtimeState.playerPosition, TILE_SIZE, layout)
            : { x: Math.round(this.playerBody.x), y: Math.round(this.playerBody.y) };
        const wildernessTopology = this.activeAdventure.wilderness.metadata.topology;
        const wildernessAssembly = this.activeAdventure.wilderness.metadata.assembly;
        const wildernessSpatial = wildernessAssembly.spatial;
        const skeleton = this.activeAdventure.wilderness.graph.skeleton;
        const optionalConnections = this.activeAdventure.wilderness.graph.optionalConnectionMetadata;
        const refinement = wildernessAssembly.refinement;
        const cameraZoom = camera.zoom;
        const visibleTiles = getVisibleTileCoverage({ width: camera.width, height: camera.height }, TILE_SIZE, cameraZoom);
        const currentZone = this.getCurrentWildernessZone();
        const currentRegionContract = currentZone === null
            ? null
            : this.activeAdventure.wilderness.metadata.regionContracts.find((contract) => contract.id === currentZone.id) ?? null;
        const currentAnchor = currentZone === null
            ? undefined
            : skeleton.nodes.find((node) => node.id === currentZone.macroNodeId);
        const currentTerrain = this.runtimeState.currentRegionId === 'wilderness'
            ? getTerrainDescriptorAt(this.activeAdventure.wildernessTerrain, this.runtimeState.playerPosition)
            : null;
        const terrainMetadata = this.activeAdventure.wildernessTerrain.metadata;
        const entranceTransition = wildernessAssembly.boundaryTransitions.entrance;
        const exitTransition = wildernessAssembly.boundaryTransitions.exit;
        const entranceMarker = this.minimapData?.markers.find((marker) => marker.id === 'entrance');
        const exitMarker = this.minimapData?.markers.find((marker) => marker.id === 'exit');
        const playerCoarse = this.runtimeState.currentRegionId === 'wilderness'
            ? refinedToCoarsePosition(this.runtimeState.playerPosition, WILDERNESS_REFINEMENT_SCALE_FOR_MINIMAP)
            : null;
        const minimapFootprint = this.minimapData === null
            ? null
            : calculateMinimapCameraFootprint({
                scrollX: camera.scrollX,
                scrollY: camera.scrollY,
                viewportWidth: camera.width,
                viewportHeight: camera.height,
                zoom: camera.zoom,
                tileSize: TILE_SIZE,
                refinementScale: WILDERNESS_REFINEMENT_SCALE_FOR_MINIMAP,
                minimap: this.minimapData.dimensions,
                coarseWidth: this.minimapData.coarseWidth,
                coarseHeight: this.minimapData.coarseHeight
            });
        const lines = [
            `Seed: ${this.activeManifest.seed}`,
            `Title: ${this.activeManifest.title}`,
            `Region: ${this.runtimeState.currentRegionId}`,
            `Player: (${this.runtimeState.playerPosition.x},${this.runtimeState.playerPosition.y}) facing ${this.runtimeState.facing}`,
            `Player world: (${playerWorld.x},${playerWorld.y})`,
            `Map tiles: ${tileMap.width}x${tileMap.height}`,
            `Map pixels: ${layout.mapPixelDimensions.width}x${layout.mapPixelDimensions.height}`,
            `Viewport: ${layout.viewportDimensions.width}x${layout.viewportDimensions.height}`,
            `Camera scroll: (${Math.round(camera.scrollX)},${Math.round(camera.scrollY)})`,
            `Camera zoom: ${cameraZoom.toFixed(2)}, coverage ${visibleTiles.x.toFixed(1)}x${visibleTiles.y.toFixed(1)} tiles`,
            `Camera bounds: ${layout.cameraBounds.width}x${layout.cameraBounds.height}`,
            `Exceeds viewport: x=${layout.exceedsViewport.x ? 'yes' : 'no'}, y=${layout.exceedsViewport.y ? 'yes' : 'no'}`,
            `Validation: passed before run start`,
            `Biome: ${terrainMetadata.biomeId} (${terrainMetadata.biomeProfileVersion}), validation ${terrainMetadata.biomeValidationStatus}`,
            `Structure: ${this.activeAdventure.wilderness.metadata.structuralPlanId}, sig ${this.activeAdventure.wilderness.metadata.structuralSignature}`,
            `Realization: ${this.activeAdventure.wilderness.metadata.realizationId}`,
            `Anchors: start ${this.activeAdventure.wilderness.metadata.structuralPlan.startAnchorId}, exit ${this.activeAdventure.wilderness.metadata.structuralPlan.exitAnchorId}`,
            `Region contracts: ${this.activeAdventure.wilderness.metadata.regionContracts.length}, current ${currentRegionContract?.id ?? 'none'}`,
            currentRegionContract === null
                ? 'Region contract: none'
                : `Region contract: role ${currentRegionContract.role}, seed ${currentRegionContract.seedNamespace}, connectors ${currentRegionContract.connectors.length}, anchors ${currentRegionContract.assignedAnchors.join(',') || 'none'}`,
            `Current terrain: ${currentTerrain === null ? 'none' : `${currentTerrain.category}, ${currentTerrain.biomeTag}`}`,
            `Biome metrics: bottlenecks ${terrainMetadata.bottleneckCount}, vistas ${terrainMetadata.vistaCount}, plateaus/clearings ${terrainMetadata.plateauOrClearingCount}`,
            `Entrance transition: anchor ${entranceTransition.anchorId}, ${entranceTransition.edge}, coarse (${entranceTransition.coarseTile.x},${entranceTransition.coarseTile.y}), refined (${entranceTransition.refinedTile.x},${entranceTransition.refinedTile.y}), spawn (${entranceTransition.inwardSpawnTile.x},${entranceTransition.inwardSpawnTile.y}), facing ${entranceTransition.arrivalFacing}`,
            `Exit transition: anchor ${exitTransition.anchorId}, ${exitTransition.edge}, coarse (${exitTransition.coarseTile.x},${exitTransition.coarseTile.y}), refined (${exitTransition.refinedTile.x},${exitTransition.refinedTile.y}), spawn (${exitTransition.inwardSpawnTile.x},${exitTransition.inwardSpawnTile.y}), facing ${exitTransition.arrivalFacing}`,
            `Minimap transitions: entrance ${entranceMarker === undefined ? 'none' : `(${entranceMarker.minimapPosition.x},${entranceMarker.minimapPosition.y})`}, exit ${exitMarker === undefined ? 'none' : `(${exitMarker.minimapPosition.x},${exitMarker.minimapPosition.y})`}`,
            `Wilderness: attempt ${this.activeAdventure.wilderness.metadata.attemptCount}, coarse ${wildernessAssembly.coarseMapWidth}x${wildernessAssembly.coarseMapHeight}, refined ${refinement.refinedWidth}x${refinement.refinedHeight}`,
            `Skeleton: ${skeleton.style}, ${skeleton.metadata.entranceAnchor.edge}->${skeleton.metadata.exitAnchor.edge}, anchors ${skeleton.metadata.anchorCount}, optional ${skeleton.metadata.optionalAnchorCount}`,
            `Graph edges: required ${this.activeAdventure.wilderness.graph.requiredEdgeCount}, optional ${this.activeAdventure.wilderness.graph.optionalEdges.length}`,
            `Beat route: ${skeleton.metadata.criticalRouteBeatSequence.join(' -> ')}`,
            `Skeleton metrics: direct ${skeleton.metadata.entranceToExitDirectDistance}, route ${skeleton.metadata.estimatedCriticalRouteDistance}, spread ${skeleton.metadata.horizontalSpread}x${skeleton.metadata.verticalSpread}, turns ${skeleton.metadata.directionChangeCount}, collinear ${skeleton.metadata.collinearityScore.toFixed(2)}`,
            `Optional graph: candidates ${optionalConnections.candidateCount}, accepted ${optionalConnections.acceptedCount}, loops ${optionalConnections.loopCount}, shortcuts ${optionalConnections.shortcutCount}, crossroads ${optionalConnections.crossroadsCount}`,
            `Optional degree: avg ${optionalConnections.averageDegree.toFixed(2)}, max ${optionalConnections.maximumDegree}, bypass ${optionalConnections.requiredBeatBypassStatus}, shortest ${optionalConnections.shortestStartToExitBefore}->${optionalConnections.shortestStartToExitAfter}`,
            `Wild topology: critical ${wildernessTopology.criticalPathLength}, branches ${wildernessTopology.branchCount}, dead ends ${wildernessTopology.deadEndCount}, loops ${wildernessTopology.loopCount}`,
            `Wild zones: ${this.activeAdventure.wilderness.metadata.zones.zoneCount}, connectors ${this.activeAdventure.wilderness.metadata.zones.connectorCount}, derived ${currentZone?.id ?? 'none'}`,
            `Wild routes: ${wildernessSpatial.routeCount}, corridors ${wildernessAssembly.corridors.length}, bends ${wildernessSpatial.bendCount}, junctions ${wildernessSpatial.junctionCount}`,
            `Wild widths: avg ${wildernessSpatial.averageRouteWidth.toFixed(1)}, min ${wildernessSpatial.minRouteWidth}, max ${wildernessSpatial.maxRouteWidth}, longest straight ${wildernessSpatial.longestStraightRun}`,
            `Wild features: pockets ${wildernessSpatial.sidePocketCount}, blind spurs ${wildernessSpatial.blindSpurCount}, switchbacks ${wildernessSpatial.switchbackCount}, open ${(wildernessSpatial.openSpaceRatio * 100).toFixed(1)}%`,
            `Wild composition: rect ${wildernessSpatial.rectangularityScore.toFixed(3)}, edge ${wildernessSpatial.edgeIrregularity.toFixed(3)}, straight ${wildernessSpatial.boundaryStraightness}, isolated ${wildernessSpatial.isolatedObstacleCount}`,
            `Wild formations: ${wildernessSpatial.obstacleClusterCount}, avg ${wildernessSpatial.averageObstacleClusterSize.toFixed(1)}, routes ${wildernessSpatial.alternateLocalRouteCount}, conceal ${wildernessSpatial.concealmentOpportunityCount}, dead ${wildernessSpatial.meaningfulDeadEndCount}`,
            `Wild validation: spatial ${wildernessAssembly.spatialValidationStatus}, adjacency ${wildernessAssembly.physicalAdjacencyValidationStatus}`,
            `Refinement: visible straight ${refinement.largestVisibleStraight}, thresholds ${refinement.thresholdCount}, chambers ${refinement.microChamberCount}, subspaces ${refinement.subspaceCount}`,
            currentZone === null
                ? 'Zone detail: none'
                : `Zone detail: ${currentZone.role}, ${currentZone.motif}, ${currentZone.metadata.shapeStyle}, ${currentZone.metadata.width}x${currentZone.metadata.height}`,
            currentZone === null
                ? 'Zone macro: none'
                : `Zone macro: (${currentZone.metadata.macroPosition.x},${currentZone.metadata.macroPosition.y}), ${currentZone.metadata.criticalPath ? 'critical' : 'optional'}, junction ${currentZone.metadata.junctionStyle ?? 'none'}`,
            currentAnchor === undefined
                ? 'Current anchor: none'
                : `Current anchor: ${currentAnchor.id}, ${currentAnchor.beatRole}, ${currentAnchor.importance}, content ${currentAnchor.contentIntent ?? 'none'}`,
            this.minimapData === null
                ? `Minimap: ${this.minimapMode}, hidden`
                : `Minimap: ${this.minimapMode}, ${this.minimapData.dimensions.width}x${this.minimapData.dimensions.height}, player coarse ${playerCoarse === null ? 'outside' : `(${playerCoarse.x},${playerCoarse.y})`}`,
            minimapFootprint === null
                ? 'Minimap camera: none'
                : `Minimap camera: (${minimapFootprint.x.toFixed(1)},${minimapFootprint.y.toFixed(1)},${minimapFootprint.width.toFixed(1)},${minimapFootprint.height.toFixed(1)})`,
            `Dungeon: attempt ${this.activeAdventure.dungeon.metadata.attemptCount}, ${this.activeAdventure.dungeon.metadata.width}x${this.activeAdventure.dungeon.metadata.height}, rooms ${this.activeAdventure.dungeon.metadata.rooms.length}`,
            'Tab: Minimap | C: Copy seed | M: Log ASCII maps | F9: Close'
        ];
        const background = this.add.rectangle(0, 0, width, height, 0x10151f, 0.98)
            .setStrokeStyle(2, 0x8ab4f8);
        const titleText = this.add.text(-width / 2 + 24, -height / 2 + 20, 'Generation Debug', {
            fontFamily: 'Arial',
            fontSize: 22,
            color: '#ffffff'
        });
        const bodyText = this.add.text(-width / 2 + 24, -height / 2 + 58, lines.join('\n'), {
            fontFamily: 'Arial',
            fontSize: 16,
            color: '#d8dde8',
            wordWrap: { width: width - 48 }
        });

        this.debugPanel = this.add.container(x, y, [
            background,
            titleText,
            bodyText
        ]).setDepth(PANEL_DEPTH + 1).setScrollFactor(0);
        this.showOnUiCamera(this.debugPanel);
    }

    private closeDebugPanel(): void {
        this.debugPanel?.destroy();
        this.debugPanel = null;
        this.minimapBase = null;
        this.minimapOverlay = null;
        this.minimapData = null;
    }

    private createMinimapForActiveAdventure(): void {
        this.minimapData = this.activeAdventure === null || !import.meta.env.DEV
            ? null
            : this.activeAdventure.wildernessMinimapData;
        this.renderMinimapBase();
        this.renderMinimapOverlay();
    }

    private renderMinimapBase(): void {
        this.minimapBase?.destroy();
        this.minimapBase = null;

        if (!import.meta.env.DEV || this.minimapMode === 'off' || this.minimapData === null || this.runtimeState.currentRegionId !== 'wilderness') {
            return;
        }

        const origin = this.getMinimapOrigin();
        const graphics = this.add.graphics().setDepth(HUD_DEPTH + 2).setScrollFactor(0);
        graphics.fillStyle(0x0b0f16, 0.92);
        graphics.fillRect(origin.x - 6, origin.y - 6, this.minimapData.dimensions.width + 12, this.minimapData.dimensions.height + 12);
        graphics.lineStyle(1, 0xd8dde8, 0.9);
        graphics.strokeRect(origin.x - 6, origin.y - 6, this.minimapData.dimensions.width + 12, this.minimapData.dimensions.height + 12);

        graphics.fillStyle(0x1d2633, 1);
        graphics.fillRect(origin.x, origin.y, this.minimapData.dimensions.width, this.minimapData.dimensions.height);
        graphics.fillStyle(0x496057, 1);

        for (const tile of this.minimapData.walkable) {
            graphics.fillRect(origin.x + tile.x * this.minimapData.dimensions.scale, origin.y + tile.y * this.minimapData.dimensions.scale, this.minimapData.dimensions.scale, this.minimapData.dimensions.scale);
        }

        if (this.minimapMode === 'diagnostic') {
            for (const edge of this.minimapData.requiredEdges) {
                graphics.lineStyle(2, edge.kind === 'critical' ? 0xe8d47a : 0x8ab4f8, 0.9);
                graphics.lineBetween(origin.x + edge.from.x, origin.y + edge.from.y, origin.x + edge.to.x, origin.y + edge.to.y);
            }

            for (const edge of this.minimapData.optionalEdges) {
                graphics.lineStyle(1, 0x72d6c9, 0.85);
                graphics.lineBetween(origin.x + edge.from.x, origin.y + edge.from.y, origin.x + edge.to.x, origin.y + edge.to.y);
            }
        }

        const showEvents = this.minimapMode === 'events' || this.minimapMode === 'diagnostic';
        const showAnchors = this.minimapMode === 'diagnostic';

        for (const marker of this.minimapData.markers) {
            if (!showEvents && (marker.kind === 'enemy' || marker.kind === 'potion' || marker.kind === 'message')) {
                continue;
            }

            if (!showAnchors && (marker.kind === 'anchor' || marker.kind === 'junction')) {
                continue;
            }

            graphics.fillStyle(this.getMinimapMarkerColor(marker.kind), this.getMinimapMarkerAlpha(marker.id));
            const size = marker.kind === 'junction' ? 5 : marker.kind === 'anchor' ? 4 : 6;
            graphics.fillRect(origin.x + marker.minimapPosition.x - Math.floor(size / 2), origin.y + marker.minimapPosition.y - Math.floor(size / 2), size, size);
        }

        this.minimapBase = graphics;
        this.showOnUiCamera(graphics);
    }

    private renderMinimapOverlay(): void {
        this.minimapOverlay?.destroy();
        this.minimapOverlay = null;

        if (!import.meta.env.DEV || this.minimapMode === 'off' || this.minimapData === null || this.runtimeState.currentRegionId !== 'wilderness') {
            return;
        }

        const origin = this.getMinimapOrigin();
        const graphics = this.add.graphics().setDepth(HUD_DEPTH + 3).setScrollFactor(0);
        const coarsePlayer = refinedToCoarsePosition(this.runtimeState.playerPosition, WILDERNESS_REFINEMENT_SCALE_FOR_MINIMAP);
        const player = coarseToMinimapPosition(coarsePlayer, this.minimapData.dimensions);
        graphics.fillStyle(0xffffff, 1);
        graphics.fillCircle(origin.x + player.x, origin.y + player.y, 4);
        graphics.lineStyle(1, 0x10151f, 1);
        graphics.strokeCircle(origin.x + player.x, origin.y + player.y, 4);

        if (this.minimapMode === 'diagnostic') {
            const camera = this.getWorldCamera();
            const footprint = calculateMinimapCameraFootprint({
                scrollX: camera.scrollX,
                scrollY: camera.scrollY,
                viewportWidth: camera.width,
                viewportHeight: camera.height,
                zoom: camera.zoom,
                tileSize: TILE_SIZE,
                refinementScale: WILDERNESS_REFINEMENT_SCALE_FOR_MINIMAP,
                minimap: this.minimapData.dimensions,
                coarseWidth: this.minimapData.coarseWidth,
                coarseHeight: this.minimapData.coarseHeight
            });
            graphics.lineStyle(1, 0xffffff, 0.9);
            graphics.strokeRect(origin.x + footprint.x, origin.y + footprint.y, footprint.width, footprint.height);
        }

        this.minimapOverlay = graphics;
        this.showOnUiCamera(graphics);
    }

    private getMinimapOrigin(): PixelPosition {
        const uiCamera = this.getUiCamera();
        const dimensions = this.minimapData?.dimensions ?? { width: 0, height: 0, scale: 1 };

        return {
            x: uiCamera.width - dimensions.width - 24,
            y: 24
        };
    }

    private getMinimapMarkerColor(kind: string): number {
        switch (kind) {
            case 'entrance':
                return 0x8ab4f8;
            case 'exit':
                return 0xd9d36a;
            case 'enemy':
                return 0xd95f5f;
            case 'potion':
                return 0x72d68a;
            case 'message':
                return 0xd8dde8;
            case 'junction':
                return 0xffb86b;
            case 'anchor':
            default:
                return 0xb0b8c8;
        }
    }

    private getMinimapMarkerAlpha(id: string): number {
        if (id === 'enemy' && this.runtimeState.events.consumedEventIds.has('wilderness-battle')) {
            return 0.35;
        }

        if (id === 'potion' && this.runtimeState.events.consumedEventIds.has('wilderness-potion')) {
            return 0.35;
        }

        return 1;
    }

    private logAsciiMaps(): void {
        if (!import.meta.env.DEV || this.activeAdventure === null) {
            return;
        }

        console.info('Coarse Wilderness\n' + renderWildernessCoarseAscii(this.activeAdventure.wilderness));
        console.info('Refined Wilderness\n' + renderWildernessAscii(this.activeAdventure.wilderness));
        console.info('Wilderness hierarchy\n' + renderWildernessHierarchySummary(this.activeAdventure.wilderness));
        console.info(`Wilderness structure\nplan=${this.activeAdventure.wilderness.metadata.structuralPlanId}, signature=${this.activeAdventure.wilderness.metadata.structuralSignature}, realization=${this.activeAdventure.wilderness.metadata.realizationId}, plan=${JSON.stringify(this.activeAdventure.wilderness.metadata.structuralPlan)}`);
        console.info(`Wilderness region contracts\n${JSON.stringify(this.activeAdventure.wilderness.metadata.regionContracts)}`);
        console.info(`Wilderness transitions\n${JSON.stringify(this.activeAdventure.wilderness.metadata.assembly.boundaryTransitions)}`);
        console.info(`Biome profile and terrain\nbiome=${this.activeAdventure.wildernessTerrain.metadata.biomeId}, version=${this.activeAdventure.wildernessTerrain.metadata.biomeProfileVersion}, validation=${this.activeAdventure.wildernessTerrain.metadata.biomeValidationStatus}, tags=${JSON.stringify(this.activeAdventure.wildernessTerrain.metadata.terrainTagDistribution)}, categories=${JSON.stringify(this.activeAdventure.wildernessTerrain.metadata.terrainCategoryDistribution)}, landmarks=${JSON.stringify(this.activeAdventure.wildernessTerrain.metadata.landmarkIntents)}`);
        if (this.minimapData !== null) {
            console.info(`Wilderness minimap\nmode=${this.minimapMode}, size=${this.minimapData.dimensions.width}x${this.minimapData.dimensions.height}, scale=${this.minimapData.dimensions.scale}, walkable=${this.minimapData.walkable.length}, markers=${JSON.stringify(this.minimapData.markers)}, requiredEdges=${this.minimapData.requiredEdges.length}, optionalEdges=${this.minimapData.optionalEdges.length}, signature=${this.minimapData.staticSignature.slice(0, 240)}`);
        }
        const currentZone = this.getCurrentWildernessZone();

        if (currentZone !== null) {
            console.info('Current wilderness zone\n' + renderWildernessZoneAscii(currentZone));
        }

        console.info('Dungeon\n' + renderDungeonAscii(this.activeAdventure.dungeon));
    }

    private showCombatPanel(): void {
        this.combatPanel?.destroy();

        if (this.combatState === null) {
            return;
        }

        const enemy = findEnemyById([...this.getActiveEnemies(), ...this.getActiveBosses()], this.combatState.enemyId);
        const weapon = findWeaponById(this.getActiveWeapons(), this.runtimeState.inventory.equippedWeaponId);
        const width = 640;
        const height = 230;
        const x = 512;
        const y = 555;
        const lines = [
            `Enemy: ${enemy?.displayName ?? 'Unknown'} ${this.combatState.enemyHealth}/${enemy?.maxHealth ?? '?'}`,
            `Player Health: ${this.runtimeState.playerVitals.currentHealth}/${this.runtimeState.playerVitals.maxHealth}`,
            `Weapon: ${weapon?.displayName ?? 'Unknown'}`,
            `Potions: ${this.runtimeState.inventory.potionQuantity}`,
            this.combatState.canFlee ? 'A: Attack | P: Use potion | F: Flee' : 'A: Attack | P: Use potion | Flee unavailable',
            ...this.combatState.log.slice(0, 3)
        ];

        const background = this.add.rectangle(0, 0, width, height, 0x10151f, 0.97)
            .setStrokeStyle(2, 0xd95f5f);
        const titleText = this.add.text(-width / 2 + 24, -height / 2 + 20, 'Combat', {
            fontFamily: 'Arial',
            fontSize: 22,
            color: '#ffffff'
        });
        const bodyText = this.add.text(-width / 2 + 24, -height / 2 + 58, lines.join('\n'), {
            fontFamily: 'Arial',
            fontSize: 16,
            color: '#d8dde8',
            wordWrap: { width: width - 48 }
        });

        this.combatPanel = this.add.container(x, y, [
            background,
            titleText,
            bodyText
        ]).setDepth(PANEL_DEPTH).setScrollFactor(0);
        this.showOnUiCamera(this.combatPanel);
    }

    private closeCombatPanel(): void {
        this.combatSessionId += 1;
        this.cancelCombatEffectTimer();
        this.combatPanel?.destroy();
        this.combatPanel = null;
        this.combatState = null;
        this.queuedCombatEffects = [];
        this.queuedCombatOutcome = null;
        this.combatInputLocked = false;
        this.combatPresentationState = 'inactive';
    }

    private cancelCombatEffectTimer(): void {
        this.combatEffectTimer?.remove(false);
        this.combatEffectTimer = null;
    }

    private revealNextCombatEffect(sessionId: number): void {
        if (!isActiveCombatRevealCallback(sessionId, this.combatSessionId, this.combatPresentationState)) {
            return;
        }

        const effect = this.queuedCombatEffects.shift();

        if (effect === undefined) {
            this.finishCombatQueue(sessionId);
            return;
        }

        this.runtimeState = effect.runtimeState;
        this.combatState = effect.combatState;
        this.renderHud();

        if (this.combatState !== null) {
            this.showCombatPanel();
        }

        this.combatEffectTimer = this.time.delayedCall(COMBAT_EFFECT_DELAY_MS, () => {
            this.combatEffectTimer = null;
            this.revealNextCombatEffect(sessionId);
        });
    }

    private finishCombatQueue(sessionId: number): void {
        if (!isActiveCombatRevealCallback(sessionId, this.combatSessionId, this.combatPresentationState)) {
            return;
        }

        const outcome = this.queuedCombatOutcome;
        const enemyName = this.queuedCombatEnemyName;

        if (outcome === null) {
            this.closeCombatPanel();
            return;
        }

        const presentation = resolveCombatOutcomePresentation(outcome, enemyName);
        this.queuedCombatOutcome = null;
        this.queuedCombatEnemyName = '';

        if (!presentation.closesCombat) {
            this.combatInputLocked = false;
            this.combatPresentationState = 'awaiting-player';
            return;
        }

        this.closeCombatPanel();

        if (presentation.terminalPanel === 'none') {
            return;
        }

        if (presentation.terminalPanel === 'regular-victory-message') {
            this.showEventPanel('Victory', presentation.message ?? `${enemyName} is defeated.`);
            return;
        }

        if (presentation.terminalPanel === 'adventure-victory') {
            this.showVictoryPanel();
            return;
        }

        this.renderCurrentRegion();
        this.updateWorldCameraBounds();
        this.syncPlayerFromRuntimeState();
        this.renderHud();
        this.showEventPanel('Defeat', presentation.message ?? 'You wake up back in town. Your inventory persists.');
    }

    private showVictoryPanel(): void {
        this.victoryPanel?.destroy();
        this.debugPanel?.destroy();
        this.eventPanel?.destroy();
        this.eventPanel = null;

        const width = 700;
        const height = 330;
        const x = 512;
        const y = 500;
        const runSummary = this.activeRun === null
            ? createVictoryRunSummary({
                seed: this.activeManifest?.seed ?? 'unknown',
                adventure: this.activeAdventure as GeneratedAdventureDefinition,
                runtimeState: this.runtimeState,
                startedAtMs: Date.now()
            }, this.runtimeState, Date.now())
            : createVictoryRunSummary(this.activeRun, this.runtimeState, Date.now());
        const summary = [
            'Adventure Complete',
            `Seed: ${runSummary.seed ?? 'unknown'}`,
            `Title: ${runSummary.adventureTitle ?? 'Unknown Adventure'}`,
            `Biome: ${this.activeManifest?.wildernessBiomeId ?? 'unknown'}`,
            `Regions visited: ${runSummary.regionsVisited.join(', ')}`,
            `Enemy victories: ${runSummary.regularEnemiesDefeated}`,
            `Boss victory: ${runSummary.bossVictory ? 'yes' : 'no'}`,
            `Potions collected: ${runSummary.potionsCollected}`,
            `Potions used: ${runSummary.potionsUsed}`,
            `Final health: ${runSummary.remainingHealth}/${runSummary.maximumHealth}`,
            `Elapsed: ${formatElapsedTime(runSummary.elapsedMilliseconds ?? 0)}`,
            'R: Replay same seed | N: New adventure | T: Title'
        ];
        const background = this.add.rectangle(0, 0, width, height, 0x10151f, 0.98)
            .setStrokeStyle(2, 0xd9d36a);
        const titleText = this.add.text(-width / 2 + 24, -height / 2 + 22, 'Victory', {
            fontFamily: 'Arial',
            fontSize: 28,
            color: '#ffffff'
        });
        const bodyText = this.add.text(-width / 2 + 24, -height / 2 + 70, summary.join('\n'), {
            fontFamily: 'Arial',
            fontSize: 16,
            color: '#d8dde8',
            wordWrap: { width: width - 48 }
        });

        this.victoryPanel = this.add.container(x, y, [
            background,
            titleText,
            bodyText
        ]).setDepth(PANEL_DEPTH).setScrollFactor(0);
        this.showOnUiCamera(this.victoryPanel);
    }

    private consumeVictoryInput(): void {
        if (this.restartKey !== null && Input.Keyboard.JustDown(this.restartKey)) {
            this.replayCurrentSeed();
            return;
        }

        if (this.newAdventureKey !== null && Input.Keyboard.JustDown(this.newAdventureKey)) {
            this.generateNewAdventureFromVictory();
            return;
        }

        if (this.titleKey !== null && Input.Keyboard.JustDown(this.titleKey)) {
            this.returnToTitle();
        }
    }

    private replayCurrentSeed(): void {
        if (this.activeRun === null) {
            return;
        }

        this.handleStartGameResult(replaySameSeed(this.activeRun, Date.now()));
    }

    private generateNewAdventureFromVictory(): void {
        this.showGenerationStatus('new seed');
        window.setTimeout(() => {
            this.handleStartGameResult(startNewSeedGame(Date.now()));
        }, 0);
    }

    private returnToTitle(): void {
        this.showTitleScreen();
    }

    private clearActiveRunPresentation(): void {
        this.eventPanel?.destroy();
        this.inventoryPanel?.destroy();
        this.combatPanel?.destroy();
        this.victoryPanel?.destroy();
        this.debugPanel?.destroy();
        this.minimapBase?.destroy();
        this.minimapOverlay?.destroy();
        this.regionLayer?.destroy();
        this.playerBody?.destroy();
        this.facingMarker?.destroy();
        this.healthText?.destroy();
        this.eventPanel = null;
        this.inventoryPanel = null;
        this.combatPanel = null;
        this.victoryPanel = null;
        this.debugPanel = null;
        this.minimapBase = null;
        this.minimapOverlay = null;
        this.minimapData = null;
        this.regionLayer = null;
        this.playerBody = null;
        this.facingMarker = null;
        this.healthText = null;
        this.combatState = null;
        this.queuedCombatEffects = [];
        this.queuedCombatOutcome = null;
        this.combatInputLocked = false;
        this.combatPresentationState = 'inactive';
        this.combatSessionId += 1;
        this.cancelCombatEffectTimer();
        this.activeRun = null;
        this.activeManifest = null;
        this.activeAdventure = null;
        this.activeRegions = regions;
        this.runtimeState = createInitialRuntimeState();
        this.currentWorldLayout = null;
        const worldCamera = this.getWorldCamera();
        worldCamera.stopFollow();
        worldCamera.setZoom(1);
        worldCamera.setScroll(0, 0);
        worldCamera.setBounds(0, 0, worldCamera.width, worldCamera.height);
        const uiCamera = this.getUiCamera();
        uiCamera.setZoom(1);
        uiCamera.setScroll(0, 0);
    }

    private getEquippedWeaponName(): string {
        return findWeaponById(this.getActiveWeapons(), this.runtimeState.inventory.equippedWeaponId)?.displayName ?? 'Unknown';
    }

    private getCurrentRegion(): RegionDefinition {
        const region = getRegion(this.activeRegions, this.runtimeState.currentRegionId);

        if (region === null) {
            throw new Error(`Unknown current region: ${this.runtimeState.currentRegionId}`);
        }

        return region;
    }

    private getCurrentTileMap(): TileMap {
        return this.getCurrentRegion().tileMap;
    }

    private getCurrentRegionDisplayName(): string {
        return this.activeManifest?.regions[this.runtimeState.currentRegionId].displayName
            ?? this.getCurrentRegion().displayName;
    }

    private getCurrentWildernessZone(): WildernessZoneDefinition | null {
        if (this.runtimeState.currentRegionId !== 'wilderness' || this.activeAdventure === null) {
            return null;
        }

        return findContainingWildernessZone(this.activeAdventure.wilderness, this.runtimeState.playerPosition);
    }

    private getActiveEvents() {
        return this.activeAdventure?.adventure.events ?? testEvents;
    }

    private getActiveEnemies() {
        return this.activeAdventure?.adventure.enemies ?? enemyArchetypes;
    }

    private getActiveBosses() {
        return this.activeAdventure?.adventure.bosses ?? bossArchetypes;
    }

    private getActiveWeapons() {
        return this.activeAdventure?.adventure.weapons ?? weaponArchetypes;
    }

    private getActivePotions() {
        return this.activeAdventure?.adventure.potions ?? potionArchetypes;
    }

    private getSelectedPotion() {
        const potionId = this.activeManifest?.selectedPotionId ?? healingPotion.id;
        return findPotionById(this.getActivePotions(), potionId);
    }

    private getWorldLayout(tileMap: TileMap): WorldViewportLayout {
        const worldCamera = this.getWorldCamera();
        const zoom = worldCamera.zoom || 1;
        const layout = getWorldViewportLayout(
            tileMap,
            TILE_SIZE,
            getZoomedViewportDimensions({ width: worldCamera.width, height: worldCamera.height }, zoom)
        );

        this.currentWorldLayout = layout;
        return layout;
    }

    private getCameraZoomForCurrentRegion(): number {
        return getExplorationCameraZoomForRegion(this.runtimeState.currentRegionId);
    }

    private updateWorldCameraBounds(): void {
        const layout = this.getWorldLayout(this.getCurrentTileMap());
        this.getWorldCamera().setBounds(
            layout.cameraBounds.x,
            layout.cameraBounds.y,
            layout.cameraBounds.width,
            layout.cameraBounds.height
        );
    }

    private syncCameraToPlayer(): void {
        if (this.playerBody === null) {
            return;
        }

        const layout = this.currentWorldLayout ?? this.getWorldLayout(this.getCurrentTileMap());
        const worldCamera = this.getWorldCamera();
        worldCamera.setBounds(
            layout.cameraBounds.x,
            layout.cameraBounds.y,
            layout.cameraBounds.width,
            layout.cameraBounds.height
        );
        worldCamera.startFollow(this.playerBody, false, 1, 1);

        const scroll = getCameraScrollForTarget({
            x: this.playerBody.x,
            y: this.playerBody.y
        }, layout);
        worldCamera.setScroll(scroll.x, scroll.y);
    }

    private initializeCameras(): void {
        this.worldCamera = this.cameras.main;
        this.worldCamera.roundPixels = true;
        this.worldCamera.setZoom(1);
        this.worldCamera.setScroll(0, 0);

        if (this.uiCamera === null) {
            this.uiCamera = this.cameras.add(0, 0, this.worldCamera.width, this.worldCamera.height);
        } else {
            this.uiCamera.setViewport(0, 0, this.worldCamera.width, this.worldCamera.height);
        }

        this.uiCamera.roundPixels = true;
        this.uiCamera.setZoom(1);
        this.uiCamera.setScroll(0, 0);
    }

    private getWorldCamera(): Cameras.Scene2D.Camera {
        if (this.worldCamera === null) {
            this.initializeCameras();
        }

        return this.worldCamera as Cameras.Scene2D.Camera;
    }

    private getUiCamera(): Cameras.Scene2D.Camera {
        if (this.uiCamera === null) {
            this.initializeCameras();
        }

        return this.uiCamera as Cameras.Scene2D.Camera;
    }

    private showOnWorldCamera<T extends GameObjects.GameObject | GameObjects.GameObject[]>(object: T): T {
        this.getUiCamera().ignore(object);
        return object;
    }

    private showOnUiCamera<T extends GameObjects.GameObject | GameObjects.GameObject[]>(object: T): T {
        this.getWorldCamera().ignore(object);
        return object;
    }

    private getFacingOffset(direction: Direction): PixelPosition {
        const offset = TILE_SIZE / 2 - 8;

        switch (direction) {
            case 'up':
                return { x: 0, y: -offset };
            case 'down':
                return { x: 0, y: offset };
            case 'left':
                return { x: -offset, y: 0 };
            case 'right':
                return { x: offset, y: 0 };
        }
    }
}
