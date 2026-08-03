import { GameObjects, Input, Scene, Time } from 'phaser';
import { MovementInput } from '../input/MovementInput';
import { Direction, attemptMove } from '../../systems/movement';
import { bossArchetypes } from '../../content/bosses';
import { enemyArchetypes } from '../../content/enemies';
import { healingPotion, potionArchetypes, weaponArchetypes } from '../../content/items';
import { regions } from '../../content/regions';
import { testEvents } from '../../content/testEvents';
import { AdventureManifest, createGeneratedSeed, normalizeSeedInput } from '../../generation/adventureManifest';
import { generateAdventure, GenerationIssue, GeneratedAdventureDefinition } from '../../generation/adventurePipeline';
import { renderDungeonAscii } from '../../generation/dungeonGenerator';
import { renderWildernessAscii } from '../../generation/wildernessGenerator';
import { createInitialRuntimeState, RuntimeState } from '../../state/runtimeState';
import { EventActivation, executeEvent, getFacingTilePosition, getTileEventId, resolveEventForTile } from '../../systems/events';
import { createRunSummary, resetRuntimeState } from '../../systems/adventureState';
import { CombatAction, CombatEffect, CombatOutcome, CombatState, createCombatState, findEnemyById, resolveCombatAction } from '../../systems/combat';
import { CombatPresentationState, isActiveCombatRevealCallback, resolveCombatOutcomePresentation } from '../../systems/combatPresentation';
import { findPotionById, findWeaponById, usePotion } from '../../systems/inventory';
import { applyTransition } from '../../systems/transitions';
import { GridPosition, PixelPosition, TILE_SIZE, gridToPixel } from '../../world/grid';
import { RegionDefinition, RegionRegistry, getRegion } from '../../world/region';
import { Tile } from '../../world/tileMap';

const REGION_DEPTH = 0;
const PLAYER_DEPTH = 10;
const HUD_DEPTH = 20;
const PANEL_DEPTH = 30;
const COMBAT_EFFECT_DELAY_MS = 700;

export class GameScene extends Scene {
    private movementInput: MovementInput | null = null;
    private interactionKey: Input.Keyboard.Key | null = null;
    private inventoryKey: Input.Keyboard.Key | null = null;
    private attackKey: Input.Keyboard.Key | null = null;
    private combatPotionKey: Input.Keyboard.Key | null = null;
    private fleeKey: Input.Keyboard.Key | null = null;
    private restartKey: Input.Keyboard.Key | null = null;
    private dismissKeys: Input.Keyboard.Key[] = [];
    private usePotionKeys: Input.Keyboard.Key[] = [];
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
    private titleOverlayElement: HTMLDivElement | null = null;

    constructor() {
        super('GameScene');
    }

    create(): void {
        if (this.input.keyboard === null) {
            throw new Error('Keyboard input is required for this prototype.');
        }

        this.movementInput = new MovementInput(this.input.keyboard);
        this.interactionKey = this.input.keyboard.addKey(Input.Keyboard.KeyCodes.E);
        this.inventoryKey = this.input.keyboard.addKey(Input.Keyboard.KeyCodes.I);
        this.attackKey = this.input.keyboard.addKey(Input.Keyboard.KeyCodes.A);
        this.combatPotionKey = this.input.keyboard.addKey(Input.Keyboard.KeyCodes.P);
        this.fleeKey = this.input.keyboard.addKey(Input.Keyboard.KeyCodes.F);
        this.restartKey = this.input.keyboard.addKey(Input.Keyboard.KeyCodes.R);
        this.dismissKeys = [
            this.input.keyboard.addKey(Input.Keyboard.KeyCodes.ENTER),
            this.input.keyboard.addKey(Input.Keyboard.KeyCodes.SPACE),
            this.input.keyboard.addKey(Input.Keyboard.KeyCodes.ESC)
        ];
        this.usePotionKeys = [
            this.input.keyboard.addKey(Input.Keyboard.KeyCodes.ENTER),
            this.input.keyboard.addKey(Input.Keyboard.KeyCodes.SPACE)
        ];

        this.showTitleScreen();
    }

    update(_time: number, _delta: number): void {
        if (this.activeManifest === null) {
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
        }, this.getCurrentRegion().tileMap);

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

    private showTitleScreen(errorMessage = ''): void {
        this.titleOverlayElement?.remove();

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
        seedInput.maxLength = 64;
        seedInput.style.padding = '10px 12px';
        seedInput.style.fontSize = '16px';

        const button = document.createElement('button');
        button.textContent = 'New Game';
        button.style.padding = '10px 12px';
        button.style.fontSize = '16px';
        button.style.cursor = 'pointer';

        const hint = document.createElement('p');
        hint.textContent = 'Blank seed creates a new seed. Reusing a seed recreates the same manifest.';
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
            this.startNewGame(seedInput.value);
        };

        button.addEventListener('click', start);
        seedInput.addEventListener('keydown', (event) => {
            if (event.key === 'Enter') {
                start();
            }
        });

        panel.append(title, seedInput, button, hint, error);
        overlay.append(panel);
        parent.append(overlay);
        this.titleOverlayElement = overlay;
        seedInput.focus();
    }

    private startNewGame(seedInput: string): void {
        const trimmedSeed = seedInput.trim();
        const seed = trimmedSeed.length === 0 ? createGeneratedSeed() : trimmedSeed;
        const normalized = normalizeSeedInput(seed);

        if (!normalized.valid || normalized.seed === null) {
            this.showTitleScreen(normalized.error ?? 'Invalid seed.');
            return;
        }

        const generation = generateAdventure(normalized.seed);

        if (!generation.ok) {
            this.showGenerationFailureScreen(generation.issues);
            return;
        }

        this.activeAdventure = generation.adventure;
        this.activeManifest = generation.adventure.manifest;
        this.activeRegions = generation.adventure.regions;
        this.runtimeState = resetRuntimeState(generation.adventure.manifest);

        if (import.meta.env.DEV && new URLSearchParams(window.location.search).has('debugWilderness')) {
            console.info(renderWildernessAscii(generation.adventure.wilderness));
        }

        if (import.meta.env.DEV && new URLSearchParams(window.location.search).has('debugDungeon')) {
            console.info(renderDungeonAscii(generation.adventure.dungeon));
        }

        this.titleOverlayElement?.remove();
        this.titleOverlayElement = null;
        this.renderCurrentRegion();
        this.createPlayer();
        this.createHud();
        this.syncPlayerFromRuntimeState();
        this.tryEventAt(this.runtimeState.playerPosition, 'enter');
    }

    private showGenerationFailureScreen(issues: readonly GenerationIssue[]): void {
        const summary = issues.slice(0, 6).map((issue) => {
            const location = [
                issue.regionId,
                issue.coordinate === undefined ? null : `(${issue.coordinate.x},${issue.coordinate.y})`,
                issue.id
            ].filter((value) => value !== null && value !== undefined).join(' ');

            return `${issue.stage}/${issue.rule}${location.length === 0 ? '' : ` ${location}`}: ${issue.message}`;
        }).join('\n');

        this.showTitleScreen(summary.length === 0 ? 'Adventure generation failed.' : summary);
    }

    private renderCurrentRegion(): void {
        const region = this.getCurrentRegion();
        const roomOrigin = this.getRoomOrigin(region);

        this.cameras.main.setBackgroundColor(region.render.backgroundColor);
        this.regionLayer?.destroy();
        this.regionLayer = this.add.container(0, 0).setDepth(REGION_DEPTH);

        for (let y = 0; y < region.tileMap.height; y += 1) {
            for (let x = 0; x < region.tileMap.width; x += 1) {
                const tilePosition: GridPosition = { x, y };
                const tile = region.tileMap.tiles[y]?.[x];

                if (tile === undefined) {
                    continue;
                }

                const pixel = gridToPixel(tilePosition, TILE_SIZE, roomOrigin);

                this.regionLayer.add(this.add.rectangle(
                    pixel.x,
                    pixel.y,
                    TILE_SIZE,
                    TILE_SIZE,
                    this.getTileColor(tile, region)
                ));
            }
        }

        this.regionLayer.add(this.add.rectangle(
            roomOrigin.x + region.tileMap.width * TILE_SIZE / 2,
            roomOrigin.y + region.tileMap.height * TILE_SIZE / 2,
            region.tileMap.width * TILE_SIZE,
            region.tileMap.height * TILE_SIZE,
            0x000000,
            0
        ).setStrokeStyle(2, 0x9aa6b8));
    }

    private getTileColor(tile: Tile, region: RegionDefinition): number {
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
    }

    private createHud(): void {
        this.healthText?.destroy();
        this.healthText = this.add.text(24, 24, '', {
            fontFamily: 'Arial',
            fontSize: 18,
            color: '#ffffff'
        }).setDepth(HUD_DEPTH);
        this.renderHud();
    }

    private renderHud(): void {
        if (this.healthText === null) {
            return;
        }

        const vitals = this.runtimeState.playerVitals;
        const seed = this.activeManifest?.seed ?? 'none';
        this.healthText.setText(`${this.getCurrentRegionDisplayName()} | Health ${vitals.currentHealth}/${vitals.maxHealth} | Weapon ${this.getEquippedWeaponName()} | Potions ${this.runtimeState.inventory.potionQuantity} | Seed ${seed} | Move: Arrows/WASD | E: Interact | I: Inventory`);
    }

    private syncPlayerFromRuntimeState(): void {
        if (this.playerBody === null || this.facingMarker === null) {
            return;
        }

        const pixel = gridToPixel(
            this.runtimeState.playerPosition,
            TILE_SIZE,
            this.getRoomOrigin(this.getCurrentRegion())
        );

        this.playerBody.setPosition(pixel.x, pixel.y);
        this.playerBody.setDepth(PLAYER_DEPTH);
        this.facingMarker.setPosition(
            pixel.x + this.getFacingOffset(this.runtimeState.facing).x,
            pixel.y + this.getFacingOffset(this.runtimeState.facing).y
        );
        this.facingMarker.setDepth(PLAYER_DEPTH + 1);
    }

    private consumeInteractionInput(): boolean {
        if (this.interactionKey === null || !Input.Keyboard.JustDown(this.interactionKey)) {
            return false;
        }

        this.tryEventAt(getFacingTilePosition(this.runtimeState.playerPosition, this.runtimeState.facing), 'interact');
        return this.eventPanel !== null;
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

        const result = usePotion(this.runtimeState.inventory, this.runtimeState.playerVitals, healingPotion);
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
        const event = resolveEventForTile(
            getTileEventId(this.getCurrentRegion().tileMap, position),
            this.activeAdventure?.adventure.events ?? testEvents,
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
            this.syncPlayerFromRuntimeState();
        }

        this.renderHud();
        this.showEventPanel(result.title, result.message);
    }

    private startCombat(eventId: string, enemyId: string | undefined): void {
        if (enemyId === undefined) {
            this.showEventPanel('Battle Error', 'Battle event is missing an enemy.');
            return;
        }

        const boss = findEnemyById(bossArchetypes, enemyId);
        const enemy = boss ?? findEnemyById(enemyArchetypes, enemyId);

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

        const enemy = findEnemyById([...enemyArchetypes, ...bossArchetypes], this.combatState.enemyId);
        const weapon = findWeaponById(weaponArchetypes, this.runtimeState.inventory.equippedWeaponId);

        if (enemy === null || weapon === null) {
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
            healingPotion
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
        ]).setDepth(PANEL_DEPTH);
    }

    private showInventoryPanel(statusMessage = ''): void {
        this.inventoryPanel?.destroy();

        const width = 520;
        const height = 180;
        const x = 512;
        const y = 584;
        const weapon = findWeaponById(weaponArchetypes, this.runtimeState.inventory.equippedWeaponId);
        const potion = findPotionById(potionArchetypes, healingPotion.id);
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
        ]).setDepth(PANEL_DEPTH);
    }

    private closeInventoryPanel(): void {
        this.inventoryPanel?.destroy();
        this.inventoryPanel = null;
    }

    private showCombatPanel(): void {
        this.combatPanel?.destroy();

        if (this.combatState === null) {
            return;
        }

        const enemy = findEnemyById([...enemyArchetypes, ...bossArchetypes], this.combatState.enemyId);
        const weapon = findWeaponById(weaponArchetypes, this.runtimeState.inventory.equippedWeaponId);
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
        ]).setDepth(PANEL_DEPTH);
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
        this.syncPlayerFromRuntimeState();
        this.renderHud();
        this.showEventPanel('Defeat', presentation.message ?? 'You wake up back in town. Your inventory persists.');
    }

    private showVictoryPanel(): void {
        this.victoryPanel?.destroy();
        this.eventPanel?.destroy();
        this.eventPanel = null;

        const width = 650;
        const height = 260;
        const x = 512;
        const y = 520;
        const runSummary = createRunSummary(this.runtimeState);
        const summary = [
            'Adventure Complete',
            `Regions visited: ${runSummary.regionsVisited.join(', ')}`,
            `Regular enemies defeated: ${runSummary.regularEnemiesDefeated}`,
            `Potions used: ${runSummary.potionsUsed}`,
            `Remaining health: ${runSummary.remainingHealth}/${runSummary.maximumHealth}`,
            'Press R to restart the same seeded adventure.'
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
        ]).setDepth(PANEL_DEPTH);
    }

    private consumeVictoryInput(): void {
        if (this.restartKey === null || !Input.Keyboard.JustDown(this.restartKey)) {
            return;
        }

        this.restartAdventure();
    }

    private restartAdventure(): void {
        if (this.activeManifest === null) {
            return;
        }

        this.eventPanel?.destroy();
        this.inventoryPanel?.destroy();
        this.combatPanel?.destroy();
        this.victoryPanel?.destroy();
        this.eventPanel = null;
        this.inventoryPanel = null;
        this.combatPanel = null;
        this.victoryPanel = null;
        this.combatState = null;
        this.queuedCombatEffects = [];
        this.queuedCombatOutcome = null;
        this.combatInputLocked = false;
        this.combatPresentationState = 'inactive';
        this.combatSessionId += 1;
        this.cancelCombatEffectTimer();
        this.runtimeState = resetRuntimeState(this.activeManifest);
        this.renderCurrentRegion();
        this.syncPlayerFromRuntimeState();
        this.renderHud();
    }

    private getEquippedWeaponName(): string {
        return findWeaponById(weaponArchetypes, this.runtimeState.inventory.equippedWeaponId)?.displayName ?? 'Unknown';
    }

    private getCurrentRegion(): RegionDefinition {
        const region = getRegion(this.activeRegions, this.runtimeState.currentRegionId);

        if (region === null) {
            throw new Error(`Unknown current region: ${this.runtimeState.currentRegionId}`);
        }

        return region;
    }

    private getCurrentRegionDisplayName(): string {
        return this.activeManifest?.regions[this.runtimeState.currentRegionId].displayName
            ?? this.getCurrentRegion().displayName;
    }

    private getRoomOrigin(region: RegionDefinition): PixelPosition {
        return {
            x: (1024 - region.tileMap.width * TILE_SIZE) / 2,
            y: (768 - region.tileMap.height * TILE_SIZE) / 2
        };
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
