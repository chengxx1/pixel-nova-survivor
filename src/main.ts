import './styles/main.css';
import { RetroAudioEngine } from './game/audio';
import { PixelNovaEngine } from './game/engine';
import { getSpriteBank } from './game/sprites';
import type { GameDebugSnapshot, HudSnapshot, UpgradeChoice } from './game/types';
import { parseSavePayload, type SavePayload, ytSdk } from './sdk/ytgame';

declare global {
  interface Window {
    __gameDebug?: () => GameDebugSnapshot;
  }
}

function formatTime(sec: number): string {
  const total = Math.max(0, Math.floor(sec));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function requireEl<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing required DOM element #${id}`);
  return el as T;
}

async function bootstrap(): Promise<void> {
  const canvas = requireEl<HTMLCanvasElement>('game-canvas');
  const hudRoot = requireEl<HTMLElement>('hud-root');

  // HUD Elements
  const elScore = requireEl<HTMLElement>('hud-score');
  const elBest = requireEl<HTMLElement>('hud-best');
  const elWave = requireEl<HTMLElement>('hud-wave');
  const elTimer = requireEl<HTMLElement>('hud-timer');
  const elHpText = requireEl<HTMLElement>('hud-hp-text');
  const elHpFill = requireEl<HTMLElement>('hud-hp-fill');
  const elLevel = requireEl<HTMLElement>('hud-level');
  const elXpText = requireEl<HTMLElement>('hud-xp-text');
  const elXpFill = requireEl<HTMLElement>('hud-xp-fill');
  const elAudioStatus = requireEl<HTMLElement>('hud-audio-status');
  const btnBgm = requireEl<HTMLButtonElement>('btn-bgm');
  const btnPause = requireEl<HTMLButtonElement>('btn-pause');
  const elBossBar = requireEl<HTMLElement>('hud-boss-bar');
  const elBossName = requireEl<HTMLElement>('hud-boss-name');
  const elBossHp = requireEl<HTMLElement>('hud-boss-hp');
  const elBossFill = requireEl<HTMLElement>('hud-boss-fill');
  const elBanner = requireEl<HTMLElement>('hud-banner');

  // Weapon Dock Elements
  const elWIconPlasma = requireEl<HTMLImageElement>('w-icon-plasma');
  const elWIconOrbit = requireEl<HTMLImageElement>('w-icon-orbit');
  const elWIconNova = requireEl<HTMLImageElement>('w-icon-nova');
  const elWIconChain = requireEl<HTMLImageElement>('w-icon-chain');
  const elWLvPlasma = requireEl<HTMLElement>('w-lv-plasma');
  const elWLvOrbit = requireEl<HTMLElement>('w-lv-orbit');
  const elWLvNova = requireEl<HTMLElement>('w-lv-nova');
  const elWLvChain = requireEl<HTMLElement>('w-lv-chain');
  const elWCdPlasma = requireEl<HTMLElement>('w-cd-plasma');
  const elWCdOrbit = requireEl<HTMLElement>('w-cd-orbit');
  const elWCdNova = requireEl<HTMLElement>('w-cd-nova');
  const elWCdChain = requireEl<HTMLElement>('w-cd-chain');

  // Overlays & Controls
  const overlayTitle = requireEl<HTMLElement>('overlay-title');
  const elTitleBest = requireEl<HTMLElement>('title-best-value');
  const btnPlay = requireEl<HTMLButtonElement>('btn-play');

  const overlayLevelUp = requireEl<HTMLElement>('overlay-levelup');
  const elLevelUpBadge = requireEl<HTMLElement>('levelup-badge');
  const elUpgradeGrid = requireEl<HTMLElement>('upgrade-grid');

  const overlayPause = requireEl<HTMLElement>('overlay-pause');
  const elPauseKicker = requireEl<HTMLElement>('pause-kicker');
  const elPauseTitle = requireEl<HTMLElement>('pause-title');
  const elPauseSubtext = requireEl<HTMLElement>('pause-subtext');
  const elPauseActions = requireEl<HTMLElement>('pause-actions');
  const btnResume = requireEl<HTMLButtonElement>('btn-resume');
  const btnPauseRestart = requireEl<HTMLButtonElement>('btn-pause-restart');

  const overlayGameOver = requireEl<HTMLElement>('overlay-gameover');
  const elNewBest = requireEl<HTMLElement>('gameover-newbest');
  const elFinalScore = requireEl<HTMLElement>('final-score');
  const elFinalBest = requireEl<HTMLElement>('final-best');
  const elFinalTime = requireEl<HTMLElement>('final-time');
  const elFinalKills = requireEl<HTMLElement>('final-kills');
  const btnReplay = requireEl<HTMLButtonElement>('btn-replay');

  // Populate crisp procedural pixel-art weapon dock icons
  const sprites = getSpriteBank();
  elWIconPlasma.src = sprites.icons.iconPlasma;
  elWIconOrbit.src = sprites.icons.iconOrbit;
  elWIconNova.src = sprites.icons.iconNova;
  elWIconChain.src = sprites.icons.iconChain;

  // Step 1: Read initial YouTube Playables audio status BEFORE starting audio
  const audio = new RetroAudioEngine();
  const syncAudioUi = (): void => {
    const hostEnabled = audio.isHostAudioEnabled();
    elAudioStatus.textContent = hostEnabled ? 'SFX ON' : 'MUTED';
    elAudioStatus.classList.toggle('is-muted', !hostEnabled);

    const bgmOn = hostEnabled && audio.isBgmPreferred();
    btnBgm.textContent = bgmOn ? 'BGM ON' : 'BGM OFF';
    btnBgm.classList.toggle('is-active', bgmOn);
    btnBgm.disabled = !hostEnabled;
  };

  audio.setHostAudioEnabled(ytSdk.isAudioEnabled());
  syncAudioUi();

  // Persistent save state (NEVER call ytSdk.saveData before ytSdk.loadData resolves!)
  let saveReady = false;
  let lastSentScore = 0;
  let saveState: SavePayload = {
    bestScore: 0,
    bestLevel: 1,
    bestSurvivalSec: 0,
    gamesPlayed: 0,
  };

  const persistSave = async (): Promise<void> => {
    if (!saveReady) return;
    await ytSdk.saveData(JSON.stringify(saveState));
  };

  const submitBestScore = (candidate: number): void => {
    const clean = Math.max(0, Math.floor(candidate));
    if (clean > 0 && clean > lastSentScore) {
      lastSentScore = clean;
      void ytSdk.sendScore(clean);
    }
  };

  let renderedChoicesSignature = '';
  const renderLevelUpCards = (choices: UpgradeChoice[]): void => {
    const sig = choices.map((c) => `${c.id}:${c.nextLevel}`).join('|');
    if (sig === renderedChoicesSignature) return;
    renderedChoicesSignature = sig;
    elUpgradeGrid.innerHTML = '';

    choices.forEach((choice, idx) => {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'upgrade-card';
      card.dataset.testid = `upgrade-card-${idx}`;
      card.style.setProperty('--card-accent', choice.accent);

      const lvText = choice.id === 'repair' ? 'HEAL' : `LV ${choice.nextLevel}`;
      card.innerHTML = `
        <span class="upgrade-key">${idx + 1}</span>
        <span class="upgrade-lv-pill">${lvText}</span>
        <img class="upgrade-icon" src="${sprites.icons[choice.iconKey]}" alt="${choice.title}" />
        <div class="upgrade-card-body">
          <span class="upgrade-tag">${choice.tag}</span>
          <span class="upgrade-title">${choice.title}</span>
          <span class="upgrade-desc">${choice.desc}</span>
        </div>
      `;
      card.addEventListener('click', () => {
        engine.selectUpgrade(idx);
      });
      elUpgradeGrid.appendChild(card);
    });
  };

  const syncHud = (hud: HudSnapshot): void => {
    hudRoot.dataset.layout = hud.layoutMode;

    elScore.textContent = String(hud.score);
    elBest.textContent = String(hud.bestScore);
    elTitleBest.textContent = String(hud.bestScore);
    elWave.textContent = `W${hud.wave}`;
    elTimer.textContent = formatTime(hud.elapsedSec);

    // Vitals
    elHpText.textContent = `${hud.hp}/${hud.maxHp}`;
    const hpPct = hud.maxHp > 0 ? Math.max(0, Math.min(100, (hud.hp / hud.maxHp) * 100)) : 0;
    elHpFill.style.width = `${hpPct}%`;
    elHpFill.classList.toggle('is-warn', hpPct <= 55 && hpPct > 28);
    elHpFill.classList.toggle('is-low', hpPct <= 28);

    elLevel.textContent = `LV ${hud.level}`;
    elXpText.textContent = `${hud.xp}/${hud.xpToNext}`;
    const xpPct = hud.xpToNext > 0 ? Math.max(0, Math.min(100, (hud.xp / hud.xpToNext) * 100)) : 0;
    elXpFill.style.width = `${xpPct}%`;

    // Boss Bar
    if (hud.bossName && hud.bossMaxHp > 0) {
      elBossBar.hidden = false;
      elBossName.textContent = hud.bossName;
      elBossHp.textContent = `${hud.bossHp}/${hud.bossMaxHp}`;
      elBossFill.style.width = `${Math.max(0, Math.min(100, (hud.bossHp / hud.bossMaxHp) * 100))}%`;
    } else {
      elBossBar.hidden = true;
    }

    // Event Banner
    if (hud.bannerText && hud.phase === 'playing') {
      elBanner.hidden = false;
      elBanner.textContent = hud.bannerText;
      elBanner.classList.toggle('is-gold', hud.bannerAccent === 'gold');
      elBanner.classList.toggle('is-danger', hud.bannerAccent === 'danger');
    } else {
      elBanner.hidden = true;
    }

    // Weapon Dock
    elWLvPlasma.textContent = `Lv${hud.weapons.plasma}`;
    elWLvOrbit.textContent = `Lv${hud.weapons.orbit}`;
    elWLvNova.textContent = `Lv${hud.weapons.nova}`;
    elWLvChain.textContent = `Lv${hud.weapons.chain}`;
    elWCdPlasma.style.width = `${Math.round(hud.cooldownPct.plasma * 100)}%`;
    elWCdOrbit.style.width = `${Math.round(hud.cooldownPct.orbit * 100)}%`;
    elWCdNova.style.width = `${Math.round(hud.cooldownPct.nova * 100)}%`;
    elWCdChain.style.width = `${Math.round(hud.cooldownPct.chain * 100)}%`;

    // Pause button state
    btnPause.disabled = hud.pausedByHost || (hud.phase !== 'playing' && hud.phase !== 'paused');

    // Overlays
    const showHostPause = hud.pausedByHost;
    const showManualPause = !hud.pausedByHost && hud.phase === 'paused';

    overlayTitle.classList.toggle('is-open', !showHostPause && hud.phase === 'title');
    overlayLevelUp.classList.toggle('is-open', !showHostPause && hud.phase === 'levelup');
    overlayPause.classList.toggle('is-open', showHostPause || showManualPause);
    overlayGameOver.classList.toggle('is-open', !showHostPause && hud.phase === 'gameover');

    if (hud.phase === 'levelup') {
      elLevelUpBadge.textContent = `LV ${hud.level}`;
      renderLevelUpCards(hud.levelUpChoices);
    } else {
      renderedChoicesSignature = '';
    }

    // Host pause strictly hides & disables BOTH Resume and Restart buttons
    if (showHostPause) {
      elPauseKicker.textContent = 'YOUTUBE PLAYABLES';
      elPauseTitle.innerHTML = 'PAUSED <span>BY HOST</span>';
      elPauseSubtext.textContent = 'Paused by YouTube Playables';
      elPauseActions.hidden = true;
      btnResume.hidden = true;
      btnResume.disabled = true;
      btnPauseRestart.hidden = true;
      btnPauseRestart.disabled = true;
    } else {
      elPauseKicker.textContent = 'PAUSED';
      elPauseTitle.innerHTML = 'SYSTEM <span>HOLD</span>';
      elPauseSubtext.textContent = 'Simulation paused — thrusters locked';
      elPauseActions.hidden = false;
      btnResume.hidden = false;
      btnResume.disabled = false;
      btnPauseRestart.hidden = false;
      btnPauseRestart.disabled = false;
    }

    if (hud.phase === 'gameover') {
      elFinalScore.textContent = String(hud.score);
      elFinalBest.textContent = String(hud.bestScore);
      elFinalTime.textContent = formatTime(hud.elapsedSec);
      elFinalKills.textContent = String(hud.kills);
      elNewBest.hidden = !hud.isNewBest;
    }
  };

  // Instantiate core engine
  const engine = new PixelNovaEngine(canvas, audio, {
    onHudUpdate: syncHud,
    onScoreMilestone: (score, bestScore, level, elapsedSec) => {
      const nextBest = Math.max(saveState.bestScore, bestScore, score);
      saveState.bestScore = nextBest;
      saveState.bestLevel = Math.max(saveState.bestLevel, level);
      saveState.bestSurvivalSec = Math.max(saveState.bestSurvivalSec, Math.floor(elapsedSec));
      void persistSave();
      submitBestScore(saveState.bestScore);
    },
    onGameOver: (score, bestScore, level, elapsedSec) => {
      saveState.gamesPlayed += 1;
      saveState.bestScore = Math.max(saveState.bestScore, bestScore, score);
      saveState.bestLevel = Math.max(saveState.bestLevel, level);
      saveState.bestSurvivalSec = Math.max(saveState.bestSurvivalSec, Math.floor(elapsedSec));
      void persistSave();
      submitBestScore(saveState.bestScore);
    },
  });

  // Step 2: Render first frame immediately & notify YouTube Playables firstFrameReady()
  engine.renderImmediateFirstFrame();
  ytSdk.firstFrameReady();

  // Step 3: Subscribe to official YouTube Playables system events (NO visibilitychange pause!)
  ytSdk.onAudioEnabledChange((enabled) => {
    audio.setHostAudioEnabled(enabled);
    syncAudioUi();
  });

  ytSdk.onPause(() => {
    engine.setHostPaused(true);
    const snap = engine.getDebugSnapshot();
    if (snap.bestScore > saveState.bestScore || snap.score > saveState.bestScore) {
      saveState.bestScore = Math.max(saveState.bestScore, snap.bestScore, snap.score);
      saveState.bestLevel = Math.max(saveState.bestLevel, snap.level);
      saveState.bestSurvivalSec = Math.max(saveState.bestSurvivalSec, Math.floor(snap.elapsedSec));
    }
    void persistSave();
    if (saveState.bestScore > 0) {
      submitBestScore(saveState.bestScore);
    }
  });

  ytSdk.onResume(() => {
    engine.setHostPaused(false);
    syncAudioUi();
  });

  // Step 4: Await cloud/local save loadData() BEFORE marking ready or enabling saveData()
  const rawSaved = await ytSdk.loadData();
  saveState = parseSavePayload(rawSaved);
  saveReady = true;
  engine.setSavedBestScore(saveState.bestScore);

  const blurFocused = (): void => {
    const active = document.activeElement;
    if (active instanceof HTMLElement) {
      active.blur();
    }
  };

  // Step 5: Wire interactive UI buttons & keyboard shortcuts
  btnPlay.addEventListener('click', () => {
    if (engine.isHostPaused()) return;
    blurFocused();
    engine.startNewRun();
  });

  btnReplay.addEventListener('click', () => {
    if (engine.isHostPaused()) return;
    blurFocused();
    engine.restartGame();
  });

  btnPause.addEventListener('click', () => {
    if (engine.isHostPaused()) return;
    blurFocused();
    engine.toggleManualPause();
  });

  btnResume.addEventListener('click', () => {
    if (engine.isHostPaused()) return;
    blurFocused();
    engine.resumeFromManualPause();
  });

  btnPauseRestart.addEventListener('click', () => {
    if (engine.isHostPaused()) return;
    blurFocused();
    engine.restartGame();
  });

  btnBgm.addEventListener('click', () => {
    blurFocused();
    if (!audio.isHostAudioEnabled()) return;
    audio.toggleBgm();
    syncAudioUi();
  });

  window.addEventListener('keydown', (e) => {
    if (e.repeat || engine.isHostPaused()) return;
    const phase = engine.getPhase();

    if (phase === 'title' && (e.code === 'Space' || e.code === 'Enter')) {
      e.preventDefault();
      blurFocused();
      engine.startNewRun();
      return;
    }

    if (phase === 'gameover' && (e.code === 'Space' || e.code === 'Enter')) {
      e.preventDefault();
      blurFocused();
      engine.restartGame();
      return;
    }

    if (phase === 'levelup') {
      if (e.key === '1' || e.code === 'Digit1') {
        e.preventDefault();
        blurFocused();
        engine.selectUpgrade(0);
      } else if (e.key === '2' || e.code === 'Digit2') {
        e.preventDefault();
        blurFocused();
        engine.selectUpgrade(1);
      } else if (e.key === '3' || e.code === 'Digit3') {
        e.preventDefault();
        blurFocused();
        engine.selectUpgrade(2);
      }
      return;
    }

    if ((phase === 'playing' || phase === 'paused') && (e.code === 'KeyP' || e.code === 'Escape')) {
      e.preventDefault();
      blurFocused();
      engine.toggleManualPause();
    }
  });

  window.addEventListener('resize', () => {
    engine.handleResize();
  });

  // Expose debug snapshot contract for automated QA & Playwright verification
  window.__gameDebug = () => engine.getDebugSnapshot();

  // Start simulation loop & notify YouTube Playables gameReady()
  engine.startLoop();
  ytSdk.gameReady();
}

void bootstrap();
