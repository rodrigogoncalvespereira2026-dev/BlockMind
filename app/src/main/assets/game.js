/* ============================================================
   Block Mind — lógica do jogo
   ============================================================ */
(function () {
  'use strict';

  /* ------------------ Constantes ------------------ */

  var SIZE = 8;
  var LS_SETTINGS = 'blockmind.settings.v1';
  var LS_STATS = 'blockmind.stats.v1';
  var LS_DAILY = 'blockmind.daily.v1';

  /* Paleta medida no ícone oficial do Block Blast (11.1.8): vermelho, laranja,
     amarelo, verde, ciano, azul, violeta e rosa. */
  var COLORS = ['#d72217', '#e58a0a', '#ffc815', '#20b130', '#12a9bd', '#2f55e8', '#7c3fd8', '#f0448f'];

  var GLOW = {
    '#d72217': 'rgba(215, 34, 23, 0.5)',
    '#e58a0a': 'rgba(229, 138, 10, 0.5)',
    '#ffc815': 'rgba(255, 200, 21, 0.45)',
    '#20b130': 'rgba(32, 177, 48, 0.5)',
    '#12a9bd': 'rgba(18, 169, 189, 0.5)',
    '#2f55e8': 'rgba(47, 85, 232, 0.55)',
    '#7c3fd8': 'rgba(124, 63, 216, 0.55)',
    '#f0448f': 'rgba(240, 68, 143, 0.5)'
  };

  var SHAPE_DEFS = [
    '#',
    '##',
    '#|#',
    '###',
    '#|#|#',
    '##|##',
    '####',
    '#|#|#|#',
    '###|#..',
    '###|..#',
    '#..|###',
    '..#|###',
    '##|#.',
    '##|.#',
    '#.|##',
    '.#|##',
    '###|.#.',
    '.#.|###',
    '.#|##|#.',
    '##.|.##',
    '#.|##|.#',
    '.#.|###|.#.',
    '##|#.|##',
    '###|#.#',
    '##|.#|.#'
  ];

  var SHAPES = SHAPE_DEFS.map(function (def) {
    var rows = def.split('|');
    var cells = [];
    var width = 0;
    for (var r = 0; r < rows.length; r++) {
      width = Math.max(width, rows[r].length);
      for (var c = 0; c < rows[r].length; c++) {
        if (rows[r].charAt(c) === '#') cells.push([r, c]);
      }
    }
    return { cells: cells, w: width, h: rows.length };
  });

  /* ------------------ Preferências guardadas ------------------ */

  var DEFAULT_SETTINGS = { sound: true, music: true, vibration: true, theme: 'neon' };
  var DEFAULT_STATS = { best: 0, games: 0, lines: 0, combo: 0, pieces: 0, points: 0 };
  var DEFAULT_DAILY = { date: '', games: 0, lines: 0, points: 0, streak: 0, lastDate: '' };

  function loadJSON(key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      if (!raw) return Object.assign({}, fallback);
      var parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return Object.assign({}, fallback);
      return Object.assign({}, fallback, parsed);
    } catch (err) {
      return Object.assign({}, fallback);
    }
  }

  function saveJSON(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (err) { /* sem persistência */ }
  }

  var settings = loadJSON(LS_SETTINGS, DEFAULT_SETTINGS);
  var stats = loadJSON(LS_STATS, DEFAULT_STATS);
  var daily = loadJSON(LS_DAILY, DEFAULT_DAILY);

  ['sound', 'music', 'vibration'].forEach(function (key) {
    settings[key] = settings[key] !== false;
  });
  Object.keys(DEFAULT_STATS).forEach(function (key) {
    var value = Number(stats[key]);
    stats[key] = Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
  });
  ['games', 'lines', 'points', 'streak'].forEach(function (key) {
    var value = Number(daily[key]);
    daily[key] = Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
  });
  if (typeof daily.date !== 'string') daily.date = '';
  if (typeof daily.lastDate !== 'string') daily.lastDate = '';

  /* ------------------ Elementos ------------------ */

  var boardEl = document.getElementById('board');
  var boardWrapEl = document.getElementById('board-wrap');
  var boardFrameEl = document.getElementById('board-frame');
  var trayEl = document.getElementById('tray');
  var fxLayerEl = document.getElementById('fx-layer');
  var comboChipEl = document.getElementById('combo-chip');
  var comboChipTextEl = document.getElementById('combo-chip-text');
  var gameScoreEl = document.getElementById('game-score');
  var gameBestEl = document.getElementById('game-best');
  var menuBestEl = document.getElementById('menu-best');
  var pauseOverlay = document.getElementById('pause-overlay');
  var confirmOverlay = document.getElementById('confirm-overlay');
  var overScoreEl = document.getElementById('over-score');
  var overRecordEl = document.getElementById('over-record');
  var overMetaEl = document.getElementById('over-meta');

  var cellEls = [];
  (function buildBoard() {
    for (var i = 0; i < SIZE * SIZE; i++) {
      var cell = document.createElement('div');
      cell.className = 'cell';
      boardEl.appendChild(cell);
      cellEls.push(cell);
    }
  })();

  /* ------------------ Estado ------------------ */

  var state = {
    screen: 'menu',
    board: new Array(SIZE * SIZE).fill(null),
    pieces: [null, null, null],
    score: 0,
    lines: 0,
    bestCombo: 0,
    blocks: 0,
    busy: false,
    paused: false,
    over: false
  };

  var drag = null;
  var ghostEl = null;
  var rafId = 0;
  var pendingMove = null;
  var hintEl = null;
  var hintRow = -1;
  var hintCol = -1;

  /* ------------------ Utilitários ------------------ */

  function fmt(value) {
    return Number(value).toLocaleString('pt-PT');
  }

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function vibrate(pattern) {
    if (!settings.vibration) return;
    if (typeof navigator.vibrate === 'function') {
      try { navigator.vibrate(pattern); } catch (err) { /* ignorar */ }
    }
  }

  /* ------------------ Áudio ------------------ */

  var audioCtx = null;
  var musicTimer = null;
  var musicStep = 0;
  var MELODY = [220, null, 329.63, 261.63, 293.66, null, 392, 261.63,
                220, null, 293.66, 329.63, 261.63, null, 392, 440];

  function ensureAudio() {
    if (!audioCtx) {
      var Ctor = window.AudioContext || window.webkitAudioContext;
      if (!Ctor) return null;
      try { audioCtx = new Ctor(); } catch (err) { return null; }
    }
    if (audioCtx.state === 'suspended') audioCtx.resume().catch(function () {});
    return audioCtx;
  }

  /* Sons reais do Block Blast (0,17 s colocar, 0,69 s limpar, 0,23 s combo).
     Vêm em base64 no sfx.js e são descodificados para o mesmo AudioContext. */
  var SFX_KEYS = ['place', 'clear', 'combo'];
  var sfxBuffers = {};
  var sfxLoading = false;

  function base64ToBuffer(base64) {
    var binary = window.atob(base64);
    var len = binary.length;
    var bytes = new Uint8Array(len);
    for (var i = 0; i < len; i++) bytes[i] = binary.charCodeAt(i);
    return bytes.buffer;
  }

  function loadSfx() {
    if (sfxLoading || !window.BlockMindSfx) return;
    var ctx = ensureAudio();
    if (!ctx || typeof ctx.decodeAudioData !== 'function' || typeof window.atob !== 'function') return;
    sfxLoading = true;
    SFX_KEYS.forEach(function (key) {
      var data = window.BlockMindSfx[key];
      if (!data) return;
      try {
        var decoded = ctx.decodeAudioData(base64ToBuffer(data));
        if (decoded && typeof decoded.then === 'function') {
          decoded.then(function (buffer) {
            sfxBuffers[key] = buffer;
          }, function () { /* fica o som sintetizado */ });
        }
      } catch (err) { /* fica o som sintetizado */ }
    });
  }

  function playSample(key, options) {
    if (!settings.sound) return false;
    var buffer = sfxBuffers[key];
    if (!buffer) { loadSfx(); return false; }
    var ctx = ensureAudio();
    if (!ctx) return false;
    var opts = options || {};
    var src = ctx.createBufferSource();
    src.buffer = buffer;
    if (opts.rate) src.playbackRate.value = opts.rate;
    var gain = ctx.createGain();
    gain.gain.value = opts.vol == null ? 0.6 : opts.vol;
    src.connect(gain).connect(ctx.destination);
    src.start(ctx.currentTime + (opts.delay || 0));
    return true;
  }

  function tone(freq, options) {
    if (!settings.sound) return;
    var opts = options || {};
    var ctx = ensureAudio();
    if (!ctx) return;
    var dur = opts.dur || 0.14;
    var vol = opts.vol || 0.13;
    var delay = opts.delay || 0;
    var type = opts.type || 'triangle';
    var start = ctx.currentTime + delay;

    var osc = ctx.createOscillator();
    var gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(vol, start + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    osc.connect(gain).connect(ctx.destination);
    osc.start(start);
    osc.stop(start + dur + 0.03);
  }

  function playPlace() {
    if (playSample('place', { vol: 0.7 })) return;
    tone(523.25, { dur: 0.1, vol: 0.08 });
  }

  function playClear(count) {
    if (playSample('clear', { vol: 0.75, rate: 1 + Math.min(count - 1, 3) * 0.05 })) {
      if (count > 1) playSample('combo', { vol: 0.6, delay: 0.03 });
      return;
    }
    var notes = [587.33, 739.99, 880, 1174.66];
    var total = Math.min(notes.length, 1 + count);
    for (var i = 0; i < total; i++) {
      tone(notes[i], { dur: 0.22, vol: 0.1, delay: i * 0.07, type: 'sine' });
    }
  }

  function playGameOver() {
    var notes = [440, 349.23, 293.66, 220];
    for (var i = 0; i < notes.length; i++) {
      tone(notes[i], { dur: 0.3, vol: 0.1, delay: i * 0.13, type: 'sine' });
    }
  }

  function musicShouldPlay() {
    return settings.music && state.screen === 'game' && !state.paused && !state.over;
  }

  function musicTick() {
    if (!musicShouldPlay()) return;
    if (!audioCtx || audioCtx.state !== 'running') return;
    var note = MELODY[musicStep % MELODY.length];
    musicStep++;
    if (note === null) return;
    var ctx = audioCtx;
    var start = ctx.currentTime;
    var osc = ctx.createOscillator();
    var gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(note, start);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(0.035, start + 0.08);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.55);
    osc.connect(gain).connect(ctx.destination);
    osc.start(start);
    osc.stop(start + 0.6);
  }

  function syncMusic() {
    if (!musicTimer) musicTimer = window.setInterval(musicTick, 330);
    if (!musicShouldPlay()) musicStep = 0;
  }

  function unlockAudio() { ensureAudio(); loadSfx(); }

  /* ------------------ Navegação ------------------ */

  function showScreen(name) {
    state.screen = name;
    document.body.classList.toggle('is-playing', name === 'game');
    var screens = document.querySelectorAll('.screen');
    for (var i = 0; i < screens.length; i++) {
      screens[i].classList.toggle('is-active', screens[i].id === 'screen-' + name);
    }
    if (name === 'menu') {
      updateBestUI();
      updateDailyBadge();
    }
    if (name === 'stats') renderStats();
    if (name === 'challenges') renderChallenges();
    if (name === 'themes') renderThemes();
    if (name === 'daily') renderDaily();
    if (name === 'game') requestAnimationFrame(fitBoard);
    syncMusic();
  }

  function updateBestUI() {
    menuBestEl.textContent = fmt(stats.best);
    gameBestEl.textContent = fmt(stats.best);
  }

  /** Média de pontos por partida (0 quando ainda não acabou nenhuma). */
  function averageScore() {
    return stats.games > 0 ? Math.round(stats.points / stats.games) : 0;
  }

  function renderStats() {
    document.getElementById('stat-best').textContent = fmt(stats.best);
    document.getElementById('stat-games').textContent = fmt(stats.games);
    document.getElementById('stat-lines').textContent = fmt(stats.lines);
    document.getElementById('stat-combo').textContent = stats.combo > 0 ? '×' + fmt(stats.combo) : '—';
    document.getElementById('stat-pieces').textContent = fmt(stats.pieces);
    document.getElementById('stat-avg').textContent = fmt(averageScore());
  }

  function updateScore() {
    gameScoreEl.textContent = fmt(state.score);
    gameBestEl.textContent = fmt(Math.max(stats.best, state.score));
  }

  /* ------------------ Desafios e missões ------------------ */

  var CHALLENGES = [
    { label: 'Jogador persistente', hint: 'Termina 10 partidas', target: 10, stat: 'games' },
    { label: 'Mestre das linhas', hint: 'Limpa 50 linhas', target: 50, stat: 'lines' },
    { label: 'Combo especial', hint: 'Limpa 3 linhas na mesma jogada', target: 3, stat: 'combo' },
    { label: 'Mestre dos blocos', hint: 'Coloca 300 blocos', target: 300, stat: 'pieces' },
    { label: 'Pontuação de elite', hint: 'Chega aos 5000 pontos', target: 5000, stat: 'best' }
  ];

  var DAILY_MISSIONS = [
    { label: 'Joga uma partida', hint: '1 partida hoje', target: 1, stat: 'games' },
    { label: 'Limpa linhas', hint: '6 linhas hoje', target: 6, stat: 'lines' },
    { label: 'Faz pontos', hint: '300 pontos hoje', target: 300, stat: 'points' }
  ];

  function renderTaskList(container, items) {
    container.innerHTML = '';
    var done = 0;

    items.forEach(function (item) {
      var value = Math.min(item.value, item.target);
      var complete = item.value >= item.target;
      if (complete) done += 1;

      var task = document.createElement('div');
      task.className = 'task' + (complete ? ' is-done' : '');

      var head = document.createElement('div');
      head.className = 'task-head';
      var title = document.createElement('span');
      title.textContent = item.label;
      var amount = document.createElement('span');
      amount.className = 'task-value';
      amount.textContent = complete ? 'Concluído' : fmt(value) + ' / ' + fmt(item.target);
      head.appendChild(title);
      head.appendChild(amount);

      var hint = document.createElement('p');
      hint.className = 'task-hint';
      hint.textContent = item.hint;

      var bar = document.createElement('div');
      bar.className = 'task-bar';
      var fill = document.createElement('div');
      fill.className = 'task-fill';
      fill.style.width = Math.round((value / item.target) * 100) + '%';
      bar.appendChild(fill);

      task.appendChild(head);
      task.appendChild(hint);
      task.appendChild(bar);
      container.appendChild(task);
    });

    return done;
  }

  function renderChallenges() {
    var items = CHALLENGES.map(function (item) {
      return { label: item.label, hint: item.hint, target: item.target, value: stats[item.stat] };
    });
    var done = renderTaskList(document.getElementById('challenges-list'), items);
    document.getElementById('challenges-summary').textContent = done + ' de ' + items.length + ' concluídos';
  }

  function todayKey(offsetDays) {
    var date = new Date();
    if (offsetDays) date.setDate(date.getDate() + offsetDays);
    var local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
    return local.toISOString().slice(0, 10);
  }

  /** Repõe as missões quando muda o dia; a sequência fica guardada. */
  function rollDaily() {
    var key = todayKey();
    if (daily.date === key) return;
    daily.date = key;
    daily.games = 0;
    daily.lines = 0;
    daily.points = 0;
    saveJSON(LS_DAILY, daily);
  }

  function registerGameStart() {
    rollDaily();
    if (daily.games === 0) {
      daily.streak = daily.lastDate === todayKey(-1) ? daily.streak + 1 : 1;
      daily.lastDate = daily.date;
    }
    daily.games += 1;
    saveJSON(LS_DAILY, daily);
  }

  function addDaily(points, lines) {
    rollDaily();
    daily.points += points;
    daily.lines += lines;
    saveJSON(LS_DAILY, daily);
  }

  function dailyAllDone() {
    return DAILY_MISSIONS.every(function (item) { return daily[item.stat] >= item.target; });
  }

  function updateDailyBadge() {
    rollDaily();
    var badge = document.getElementById('daily-indicator');
    if (badge) badge.hidden = dailyAllDone();
  }

  function renderDaily() {
    rollDaily();
    var items = DAILY_MISSIONS.map(function (item) {
      return { label: item.label, hint: item.hint, target: item.target, value: daily[item.stat] };
    });
    renderTaskList(document.getElementById('daily-list'), items);

    var streakText = 'Ainda sem jogos hoje';
    if (daily.streak > 1) streakText = daily.streak + ' dias seguidos a jogar';
    else if (daily.streak === 1) streakText = 'Primeiro dia da sequência';
    document.getElementById('daily-streak').textContent = streakText;
    updateDailyBadge();
  }

  /* ------------------ Temas ------------------ */

  var THEMES = [
    { key: 'neon', name: 'Neon azul', swatch: 'linear-gradient(140deg, #1b3170, #5b8cff 55%, #a97bf5)' },
    { key: 'roxo', name: 'Galáxia roxa', swatch: 'linear-gradient(140deg, #2a1658, #a97bf5 55%, #ff7aa8)' },
    { key: 'verde', name: 'Matrix verde', swatch: 'linear-gradient(140deg, #0b3b2a, #4ad9a5 55%, #7ff0ff)' },
    { key: 'ouro', name: 'Ouro', swatch: 'linear-gradient(140deg, #3a2508, #ffc94a 55%, #ffe9a8)' }
  ];

  function applyTheme() {
    var key = settings.theme || 'neon';
    if (key === 'neon') document.documentElement.removeAttribute('data-theme');
    else document.documentElement.setAttribute('data-theme', key);
  }

  function renderThemes() {
    var grid = document.getElementById('theme-grid');
    var current = settings.theme || 'neon';
    grid.innerHTML = '';

    THEMES.forEach(function (theme) {
      var button = document.createElement('button');
      button.type = 'button';
      button.className = 'theme-choice';
      button.setAttribute('aria-pressed', theme.key === current ? 'true' : 'false');

      var swatch = document.createElement('span');
      swatch.className = 'theme-swatch';
      swatch.style.background = theme.swatch;

      var label = document.createElement('span');
      label.textContent = theme.name;

      var check = document.createElement('span');
      check.className = 'theme-check';
      check.textContent = theme.key === current ? 'Em uso' : 'Escolher';

      button.appendChild(swatch);
      button.appendChild(label);
      button.appendChild(check);
      button.addEventListener('click', function () {
        settings.theme = theme.key;
        saveJSON(LS_SETTINGS, settings);
        applyTheme();
        renderThemes();
      });
      grid.appendChild(button);
    });
  }

  /* ------------------ Tabuleiro ------------------ */

  function renderBoard(popped) {
    for (var i = 0; i < cellEls.length; i++) {
      var el = cellEls[i];
      var color = state.board[i];
      el.className = color ? 'cell filled' : 'cell';
      if (color) {
        el.style.setProperty('--c', color);
        el.style.setProperty('--cg', GLOW[color] || 'transparent');
      }
      if (popped && popped.indexOf(i) !== -1) {
        el.classList.add('pop');
        (function (node) {
          window.setTimeout(function () { node.classList.remove('pop'); }, 300);
        })(el);
      }
    }
  }

  function canPlace(piece, row, col) {
    for (var k = 0; k < piece.cells.length; k++) {
      var r = row + piece.cells[k][0];
      var c = col + piece.cells[k][1];
      if (r < 0 || r >= SIZE || c < 0 || c >= SIZE) return false;
      if (state.board[r * SIZE + c] !== null) return false;
    }
    return true;
  }

  function hasAnyMove() {
    for (var i = 0; i < state.pieces.length; i++) {
      var piece = state.pieces[i];
      if (!piece) continue;
      for (var row = 0; row <= SIZE - piece.h; row++) {
        for (var col = 0; col <= SIZE - piece.w; col++) {
          if (canPlace(piece, row, col)) return true;
        }
      }
    }
    return false;
  }

  function findLines() {
    var rows = [];
    var cols = [];
    var r, c;

    for (r = 0; r < SIZE; r++) {
      var rowFull = true;
      for (c = 0; c < SIZE; c++) {
        if (state.board[r * SIZE + c] === null) { rowFull = false; break; }
      }
      if (rowFull) rows.push(r);
    }

    for (c = 0; c < SIZE; c++) {
      var colFull = true;
      for (r = 0; r < SIZE; r++) {
        if (state.board[r * SIZE + c] === null) { colFull = false; break; }
      }
      if (colFull) cols.push(c);
    }

    var lookups = Object.create(null);
    rows.forEach(function (row) {
      for (var cc = 0; cc < SIZE; cc++) lookups[row * SIZE + cc] = true;
    });
    cols.forEach(function (col) {
      for (var rr = 0; rr < SIZE; rr++) lookups[rr * SIZE + col] = true;
    });

    return { rows: rows, cols: cols, cells: Object.keys(lookups).map(Number) };
  }

  var previewMarked = [];

  /** Células das linhas/colunas que fechariam se a peça caísse em (row, col). */
  function previewClears(piece, row, col) {
    var occ = state.board.slice();
    var k, r, c;

    for (k = 0; k < piece.cells.length; k++) {
      occ[(row + piece.cells[k][0]) * SIZE + (col + piece.cells[k][1])] = true;
    }

    var cells = [];
    var lines = 0;

    for (r = 0; r < SIZE; r++) {
      var rowFull = true;
      for (c = 0; c < SIZE; c++) {
        if (!occ[r * SIZE + c]) { rowFull = false; break; }
      }
      if (rowFull) {
        lines++;
        for (c = 0; c < SIZE; c++) cells.push(r * SIZE + c);
      }
    }
    for (c = 0; c < SIZE; c++) {
      var colFull = true;
      for (r = 0; r < SIZE; r++) {
        if (!occ[r * SIZE + c]) { colFull = false; break; }
      }
      if (colFull) {
        lines++;
        for (r = 0; r < SIZE; r++) cells.push(r * SIZE + c);
      }
    }

    return { cells: cells, count: lines };
  }

  function clearPreviewMarks() {
    for (var i = 0; i < previewMarked.length; i++) {
      var el = cellEls[previewMarked[i]];
      el.classList.remove('will-clear');
      el.style.removeProperty('--pv');
    }
    previewMarked.length = 0;
  }

  /* A linha que vai desaparecer já fica com a cor da peça que tens na mão
     (como no Block Blast), antes de a largares. */
  function showPreviewColour(piece, preview) {
    clearPreviewMarks();
    if (!preview) return;

    for (var i = 0; i < preview.cells.length; i++) {
      var at = preview.cells[i];
      if (!state.board[at]) continue;  // as células da própria peça vêem-se no fantasma
      var el = cellEls[at];
      el.style.setProperty('--pv', piece.color);
      el.classList.add('will-clear');
      previewMarked.push(at);
    }
  }

  /* Aviso "vais limpar N linhas / COMBO ×N" enquanto arrastas. */
  function updateComboChip(count) {
    if (!comboChipEl) return;

    if (!count) {
      comboChipEl.hidden = true;
      return;
    }

    if (comboChipTextEl) {
      comboChipTextEl.textContent = count > 1
        ? 'Combo ×' + count
        : 'Vai limpar 1 linha';
    }
    comboChipEl.classList.toggle('is-combo', count > 1);
    comboChipEl.hidden = false;
  }

  /* ------------------ Ecrã de jogo ------------------ */

  function fitBoard() {
    if (state.screen !== 'game') return;
    var rect = boardWrapEl.getBoundingClientRect();
    var size = Math.floor(Math.min(rect.width, rect.height));
    if (!size || size < 120) return;
    boardFrameEl.style.width = size + 'px';
    boardFrameEl.style.height = size + 'px';
  }

  function weightOf(shape) {
    if (shape.cells.length <= 3) return 3;
    if (shape.cells.length === 4) return 2;
    return 1;
  }

  function randomPiece() {
    var total = 0;
    var i;
    for (i = 0; i < SHAPES.length; i++) total += weightOf(SHAPES[i]);

    var pick = SHAPES[0];
    var roll = Math.random() * total;
    for (i = 0; i < SHAPES.length; i++) {
      roll -= weightOf(SHAPES[i]);
      if (roll <= 0) { pick = SHAPES[i]; break; }
    }

    return {
      cells: pick.cells,
      w: pick.w,
      h: pick.h,
      color: COLORS[Math.floor(Math.random() * COLORS.length)]
    };
  }

  function buildPieceNode(piece, cellPx) {
    var node = document.createElement('div');
    node.className = 'piece-grid';
    var size = cellPx ? cellPx + 'px' : 'var(--tcell)';
    node.style.gridTemplateColumns = 'repeat(' + piece.w + ', ' + size + ')';
    node.style.gridTemplateRows = 'repeat(' + piece.h + ', ' + size + ')';
    node.style.setProperty('--c', piece.color);
    node.style.setProperty('--cg', GLOW[piece.color] || 'transparent');

    for (var r = 0; r < piece.h; r++) {
      for (var c = 0; c < piece.w; c++) {
        var filled = false;
        for (var k = 0; k < piece.cells.length; k++) {
          if (piece.cells[k][0] === r && piece.cells[k][1] === c) { filled = true; break; }
        }
        var cell = document.createElement('div');
        cell.className = filled ? 'pcell' : 'pcell-empty';
        node.appendChild(cell);
      }
    }
    return node;
  }

  function renderTray(animate) {
    trayEl.innerHTML = '';
    for (var i = 0; i < state.pieces.length; i++) {
      var piece = state.pieces[i];
      var slot = document.createElement('div');
      slot.className = 'slot';

      slot.dataset.index = String(i);
      slot.addEventListener('pointerdown', onPiecePointerDown);

      if (piece) {
        var node = buildPieceNode(piece, 0);
        node.classList.add('piece');
        if (animate) node.classList.add('is-new');
        node.style.animationDelay = (i * 65) + 'ms';
        slot.appendChild(node);
      }
      trayEl.appendChild(slot);
    }
  }

  function refillPieces() {
    state.pieces = [randomPiece(), randomPiece(), randomPiece()];
    renderTray(true);
  }

  function startGame() {
    state.board = new Array(SIZE * SIZE).fill(null);
    state.score = 0;
    state.lines = 0;
    state.bestCombo = 0;
    state.blocks = 0;
    state.busy = false;
    state.paused = false;
    state.over = false;
    pauseOverlay.hidden = true;
    confirmOverlay.hidden = true;
    if (drag) endDrag(false);
    if (fxLayerEl) {
      var leftovers = fxLayerEl.querySelectorAll('.beam, .spark, .score-pop');
      for (var f = 0; f < leftovers.length; f++) {
        if (leftovers[f].parentNode) leftovers[f].parentNode.removeChild(leftovers[f]);
      }
    }

    registerGameStart();
    refillPieces();
    renderBoard();
    updateScore();
    showScreen('game');
    requestAnimationFrame(function () { fitBoard(); requestAnimationFrame(fitBoard); });
    unlockAudio();
  }

  /* ------------------ Arrastar ------------------ */

  function onPiecePointerDown(event) {
    if (drag || state.busy || state.paused || state.over || event.button > 0) return;
    var slot = event.currentTarget;
    var index = Number(slot.dataset.index);
    var piece = state.pieces[index];
    var pieceEl = slot.querySelector('.piece');
    if (!piece || !pieceEl) return;

    event.preventDefault();

    var pieceRect = pieceEl.getBoundingClientRect();
    var boardRect = boardEl.getBoundingClientRect();
    var cell = boardRect.width / SIZE;

    drag = {
      pointerId: event.pointerId,
      index: index,
      piece: piece,
      pieceEl: pieceEl,
      boardRect: boardRect,
      cell: cell,
      fx: clamp((event.clientX - pieceRect.left) / pieceRect.width, 0, 1),
      fy: clamp((event.clientY - pieceRect.top) / pieceRect.height, 0, 1),
      lift: event.pointerType === 'mouse' ? 0 : cell * 1.15,
      row: null,
      col: null,
      gx: null,
      gy: null,
      valid: false
    };

    ghostEl = buildPieceNode(piece, cell);
    ghostEl.classList.add('ghost');

    // Uma camada de aviso dentro de cada bloco: o vermelho acompanha o formato
    // da peça em vez de ser um retângulo por cima do espaço todo.
    var filled = ghostEl.querySelectorAll('.pcell');
    for (var f = 0; f < filled.length; f++) {
      var tint = document.createElement('span');
      tint.className = 'pcell-tint';
      filled[f].appendChild(tint);
    }

    document.body.appendChild(ghostEl);

    // Sombra de ajuda: aparece no sítio livre mais próximo onde a peça cabe
    // quando a posição debaixo do dedo está ocupada.
    hintEl = buildPieceNode(piece, cell);
    hintEl.classList.add('ghost', 'ghost--hint');
    hintEl.style.display = 'none';
    document.body.appendChild(hintEl);
    hintRow = -1;
    hintCol = -1;

    drag.pieceEl.classList.add('is-dragging');
    boardEl.classList.add('is-dragging');

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);

    moveGhostAt(event.clientX, event.clientY);
  }

  function moveGhostAt(clientX, clientY) {
    if (!drag || !ghostEl) return;
    var d = drag;
    var ghostWidth = d.piece.w * d.cell;
    var ghostHeight = d.piece.h * d.cell;

    var freeX = clientX - d.fx * ghostWidth;
    var freeY = clientY - d.fy * ghostHeight - d.lift;

    var col = Math.round((freeX - d.boardRect.left) / d.cell);
    var row = Math.round((freeY - d.boardRect.top) / d.cell);

    // Sobre o tabuleiro o fantasma encaixa na grelha, na mesma posição da
    // pré-visualização: uma peça alinhada em vez de duas desalinhadas.
    var overBoard = row > -d.piece.h && row < SIZE && col > -d.piece.w && col < SIZE;

    // Sobre o tabuleiro a peça anda com o dedo em vez de saltar de célula em
    // célula: fica presa à célula certa, mas com uma folga de 0,3 célula. O
    // movimento é contínuo (não há paragens a cada fronteira) e a peça nunca
    // aparece desalinhada da grelha. O fantasma é uma camada promovida, por
    // isso o WebView limita-se a deslocá-la no compositor.
    var snapX = d.boardRect.left + col * d.cell;
    var snapY = d.boardRect.top + row * d.cell;
    var slack = d.cell * 0.3;
    var gx = overBoard ? snapX + clamp(freeX - snapX, -slack, slack) : freeX;
    var gy = overBoard ? snapY + clamp(freeY - snapY, -slack, slack) : freeY;

    if (d.gx === null || Math.abs(gx - d.gx) > 0.3 || Math.abs(gy - d.gy) > 0.3) {
      ghostEl.style.transform = 'translate3d(' + gx.toFixed(1) + 'px, ' + gy.toFixed(1) + 'px, 0)';
      d.gx = gx;
      d.gy = gy;
    }

    if (row !== d.row || col !== d.col) {
      d.row = row;
      d.col = col;
      d.valid = overBoard && canPlace(d.piece, row, col);
      // Aviso de encaixe inválido sem mexer no desenho dos blocos: só a
      // opacidade das camadas de aviso muda.
      ghostEl.classList.toggle('ghost--bad', overBoard && !d.valid);

      var preview = d.valid ? previewClears(d.piece, row, col) : null;
      showPreviewColour(d.piece, preview);
      updateComboChip(preview ? preview.count : 0);
      showPlacementHint(overBoard && !d.valid ? nearestSpot(d.piece, row, col) : null);
    }
  }

  /** O sítio livre mais próximo onde a peça cabe. */
  function nearestSpot(piece, row, col) {
    var best = null;
    var bestDist = Infinity;

    for (var r = 0; r <= SIZE - piece.h; r++) {
      for (var c = 0; c <= SIZE - piece.w; c++) {
        if (!canPlace(piece, r, c)) continue;
        var dist = Math.abs(r - row) + Math.abs(c - col);
        if (dist < bestDist) {
          bestDist = dist;
          best = { row: r, col: c };
        }
      }
    }

    return best;
  }

  /* Mostra/refresca a sombra do sítio livre mais próximo. */
  function showPlacementHint(spot) {
    if (!hintEl || !drag) return;

    if (!spot) {
      if (hintEl.style.display !== 'none') hintEl.style.display = 'none';
      hintRow = -1;
      hintCol = -1;
      return;
    }

    if (hintEl.style.display === 'none') hintEl.style.display = 'grid';

    if (spot.row === hintRow && spot.col === hintCol) return;
    hintRow = spot.row;
    hintCol = spot.col;

    var x = Math.round(drag.boardRect.left + spot.col * drag.cell);
    var y = Math.round(drag.boardRect.top + spot.row * drag.cell);
    hintEl.style.transform = 'translate3d(' + x + 'px, ' + y + 'px, 0)';
  }

  /* Os eventos de toque chegam mais depressa do que o ecrã desenha. Guarda-se o
     último e aplica-se uma vez por frame, em vez de mexer no DOM a cada evento. */
  function flushPointerMove() {
    rafId = 0;
    var point = pendingMove;
    pendingMove = null;
    if (point) moveGhostAt(point.x, point.y);
  }

  function onPointerMove(event) {
    if (!drag || event.pointerId !== drag.pointerId) return;
    pendingMove = { x: event.clientX, y: event.clientY };
    if (rafId) return;
    rafId = window.requestAnimationFrame(flushPointerMove);
  }

  function onPointerUp(event) {
    if (!drag || event.pointerId !== drag.pointerId) return;
    if (rafId) { window.cancelAnimationFrame(rafId); rafId = 0; }
    pendingMove = null;
    moveGhostAt(event.clientX, event.clientY);
    endDrag(true);
  }


  function endDrag(commit) {
    if (rafId) { window.cancelAnimationFrame(rafId); rafId = 0; }
    pendingMove = null;
    if (comboChipEl) comboChipEl.hidden = true;
    clearPreviewMarks();
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('pointerup', onPointerUp);
    window.removeEventListener('pointercancel', onPointerUp);

    if (ghostEl && ghostEl.parentNode) ghostEl.parentNode.removeChild(ghostEl);
    ghostEl = null;

    if (hintEl && hintEl.parentNode) hintEl.parentNode.removeChild(hintEl);
    hintEl = null;
    hintRow = -1;
    hintCol = -1;

    var d = drag;
    if (d && d.pieceEl) d.pieceEl.classList.remove('is-dragging');
    boardEl.classList.remove('is-dragging');
    drag = null;

    if (commit && d && d.valid && d.row !== null && d.col !== null) {
      placePiece(d.index, d.row, d.col);
    }
  }

  /* ------------------ Jogadas ------------------ */

  function placePiece(index, row, col) {
    var piece = state.pieces[index];
    if (!piece) return;

    state.busy = true;

    var popped = [];
    for (var k = 0; k < piece.cells.length; k++) {
      var r = row + piece.cells[k][0];
      var c = col + piece.cells[k][1];
      var at = r * SIZE + c;
      state.board[at] = piece.color;
      popped.push(at);
    }

    state.pieces[index] = null;
    state.score += piece.cells.length;
    state.blocks += piece.cells.length;
    addDaily(piece.cells.length, 0);

    renderBoard(popped);
    renderTray(false);
    updateScore();
    playPlace();
    vibrate(12);

    var lines = findLines();
    var count = lines.rows.length + lines.cols.length;

    if (count > 0) {
      var bonus = (count - 1) * 10;
      var gained = count * 10 + bonus;

      state.score += gained;
      state.lines += count;
      addDaily(gained, count);
      if (count > state.bestCombo) state.bestCombo = count;
      updateScore();
      showFloatingScore('+' + gained + (bonus > 0 ? ' bónus!' : ''));
      playClear(count);
      vibrate(count > 1 ? [20, 40, 35] : 22);

      // 1) A linha/coluna completa fica toda com a cor da peça que a fechou.
      for (var t = 0; t < lines.cells.length; t++) {
        state.board[lines.cells[t]] = piece.color;
      }
      renderBoard();

      // 2) Segura a linha colorida por um instante (senão a animação de limpeza
      // apagava-a no mesmo frame e não se via cor nenhuma) e só depois a apaga.
      window.setTimeout(function () {
        burstLines(lines);

        for (var i = 0; i < lines.cells.length; i++) {
          cellEls[lines.cells[i]].classList.add('clearing');
        }

        window.setTimeout(function () {
          for (var j = 0; j < lines.cells.length; j++) state.board[lines.cells[j]] = null;
          renderBoard();
          afterMove();
        }, 300);
      }, 220);
    } else {
      afterMove();
    }
  }

  function afterMove() {
    if (state.pieces.every(function (p) { return p === null; })) {
      refillPieces();
    }
    state.busy = false;
    if (!hasAnyMove()) endGame();
  }

  function showFloatingScore(text) {
    var el = document.createElement('div');
    el.className = 'score-pop';
    el.textContent = text;
    fxLayerEl.appendChild(el);
    window.setTimeout(function () {
      if (el.parentNode) el.parentNode.removeChild(el);
    }, 1000);
  }

  /* ------------------ Efeitos gráficos ------------------ */

  function addBeam(kind, left, top, width, height) {
    var beam = document.createElement('span');
    beam.className = 'beam beam--' + kind;
    beam.style.left = left + 'px';
    beam.style.top = top + 'px';
    beam.style.width = width + 'px';
    beam.style.height = height + 'px';
    fxLayerEl.appendChild(beam);
    window.setTimeout(function () {
      if (beam.parentNode) beam.parentNode.removeChild(beam);
    }, 520);
  }

  function addSpark(x, y) {
    var size = 4 + Math.random() * 6;
    var spark = document.createElement('span');
    spark.className = 'spark';
    spark.style.left = (x - size / 2) + 'px';
    spark.style.top = (y - size / 2) + 'px';
    spark.style.width = size + 'px';
    spark.style.height = size + 'px';
    spark.style.setProperty('--sc', COLORS[Math.floor(Math.random() * COLORS.length)]);
    spark.style.setProperty('--dx', ((Math.random() - 0.5) * 96).toFixed(1) + 'px');
    spark.style.setProperty('--dy', (-28 - Math.random() * 84).toFixed(1) + 'px');
    spark.style.setProperty('--rot', (Math.random() * 220 - 110).toFixed(0) + 'deg');
    fxLayerEl.appendChild(spark);
    window.setTimeout(function () {
      if (spark.parentNode) spark.parentNode.removeChild(spark);
    }, 700);
  }

  function burstLines(lines) {
    var boardRect = boardEl.getBoundingClientRect();
    var fxRect = fxLayerEl.getBoundingClientRect();
    if (!boardRect.width || !fxRect.width) return;

    var cw = boardRect.width / SIZE;
    var ch = boardRect.height / SIZE;
    var ox = boardRect.left - fxRect.left;
    var oy = boardRect.top - fxRect.top;
    var i;

    for (i = 0; i < lines.rows.length; i++) {
      addBeam('row', ox, oy + lines.rows[i] * ch, boardRect.width, ch);
    }

    for (i = 0; i < lines.cols.length; i++) {
      addBeam('col', ox + lines.cols[i] * cw, oy, cw, boardRect.height);
    }

    var sparks = Math.min(30, 10 + lines.cells.length);
    for (i = 0; i < sparks; i++) {
      var at = lines.cells[Math.floor(Math.random() * lines.cells.length)];
      addSpark(
        ox + (at % SIZE) * cw + cw / 2 + (Math.random() - 0.5) * cw * 0.7,
        oy + Math.floor(at / SIZE) * ch + ch / 2 + (Math.random() - 0.5) * ch * 0.7
      );
    }

    boardFrameEl.classList.remove('is-flashing');
    void boardFrameEl.offsetWidth;
    boardFrameEl.classList.add('is-flashing');
    window.setTimeout(function () { boardFrameEl.classList.remove('is-flashing'); }, 540);
  }

  function endGame() {
    if (state.over) return;
    state.over = true;
    state.busy = true;

    var isRecord = state.score > stats.best;
    if (isRecord) stats.best = state.score;
    stats.games += 1;
    stats.lines += state.lines;
    stats.pieces += state.blocks;
    stats.points += state.score;
    if (state.bestCombo > stats.combo) stats.combo = state.bestCombo;
    saveJSON(LS_STATS, stats);

    overScoreEl.textContent = fmt(state.score);
    overRecordEl.hidden = !isRecord;
    var parts = [
      state.lines + (state.lines === 1 ? ' linha' : ' linhas') + ' nesta partida',
      state.blocks + (state.blocks === 1 ? ' bloco colocado' : ' blocos colocados')
    ];
    if (state.bestCombo > 1) parts.push('melhor combo ×' + state.bestCombo);
    parts.push('recorde ' + fmt(stats.best));
    overMetaEl.textContent = parts.join(' · ');

    playGameOver();
    vibrate([30, 60, 30, 60, 60]);
    showScreen('over');
    updateBestUI();
  }

  /* ------------------ Pausa ------------------ */

  function setPaused(paused) {
    if (state.over || state.screen !== 'game') return;
    state.paused = paused;
    pauseOverlay.hidden = !paused;
    if (paused && drag) endDrag(false);
    syncMusic();
  }

  function quitToMenu() {
    setPaused(false);
    pauseOverlay.hidden = true;
    showScreen('menu');
  }

  /* ------------------ Atualizações ------------------ */

  var updateApkUrl = '';

  /** Aviso de versão nova no menu principal (não interrompe a partida). */
  function showUpdate(versionName, apkUrl) {
    updateApkUrl = apkUrl || '';

    var versionEl = document.getElementById('update-card-version');
    if (versionEl) {
      versionEl.textContent = versionName
        ? 'A versão ' + versionName + ' já está pronta a instalar'
        : 'Há uma versão nova pronta a instalar';
    }

    var card = document.getElementById('update-card');
    if (card) card.hidden = false;
  }

  function checkForUpdates() {
    var bridge = window.UpdateBridge;
    if (!bridge || typeof bridge.check !== 'function') return;
    try { bridge.check(); } catch (err) { /* sem verificação */ }
  }

  function installUpdate() {
    if (!updateApkUrl) return;
    var bridge = window.UpdateBridge;
    if (bridge && typeof bridge.install === 'function') {
      bridge.install(updateApkUrl);
    } else {
      window.open(updateApkUrl, '_blank');
    }
  }

  window.onUpdateAvailable = function (versionName, apkUrl) {
    showUpdate(versionName, apkUrl);
  };

  /* ------------------ Definições ------------------ */

  function renderSettings() {
    var switches = document.querySelectorAll('.switch[data-setting]');
    for (var i = 0; i < switches.length; i++) {
      var key = switches[i].dataset.setting;
      switches[i].setAttribute('aria-checked', settings[key] ? 'true' : 'false');
    }
  }

  function toggleSetting(key) {
    settings[key] = !settings[key];
    saveJSON(LS_SETTINGS, settings);
    renderSettings();

    if (key === 'sound' && settings.sound) tone(660, { dur: 0.1, vol: 0.1 });
    if (key === 'music') {
      if (settings.music) {
        unlockAudio();
        syncMusic();
      }
    }
    if (key === 'vibration' && settings.vibration) vibrate(20);
  }

  function resetProgress() {
    stats = Object.assign({}, DEFAULT_STATS);
    saveJSON(LS_STATS, stats);
    daily = Object.assign({}, DEFAULT_DAILY);
    saveJSON(LS_DAILY, daily);
    renderStats();
    updateBestUI();
    updateDailyBadge();
  }

  /* ------------------ Eventos ------------------ */

  document.getElementById('btn-play').addEventListener('click', startGame);
  document.getElementById('btn-again').addEventListener('click', startGame);
  document.getElementById('btn-over-menu').addEventListener('click', function () { showScreen('menu'); });

  document.getElementById('btn-open-settings').addEventListener('click', function () {
    renderSettings();
    showScreen('settings');
  });

  document.getElementById('btn-howto').addEventListener('click', function () { showScreen('howto'); });
  document.getElementById('btn-stats').addEventListener('click', function () { showScreen('stats'); });
  document.getElementById('btn-challenges').addEventListener('click', function () { showScreen('challenges'); });
  document.getElementById('btn-themes').addEventListener('click', function () { showScreen('themes'); });
  document.getElementById('btn-daily').addEventListener('click', function () { showScreen('daily'); });

  var backButtons = document.querySelectorAll('[data-back]');
  for (var b = 0; b < backButtons.length; b++) {
    backButtons[b].addEventListener('click', function (event) {
      showScreen(event.currentTarget.dataset.back || 'menu');
    });
  }

  var switchEls = document.querySelectorAll('.switch[data-setting]');
  for (var s = 0; s < switchEls.length; s++) {
    switchEls[s].addEventListener('click', function (event) {
      toggleSetting(event.currentTarget.dataset.setting);
    });
  }

  document.getElementById('btn-reset').addEventListener('click', function () {
    confirmOverlay.hidden = false;
  });
  document.getElementById('btn-cancel-reset').addEventListener('click', function () {
    confirmOverlay.hidden = true;
  });
  document.getElementById('btn-confirm-reset').addEventListener('click', function () {
    resetProgress();
    confirmOverlay.hidden = true;
  });

  document.getElementById('btn-pause').addEventListener('click', function () { setPaused(true); });
  document.getElementById('btn-resume').addEventListener('click', function () { setPaused(false); });
  document.getElementById('btn-quit').addEventListener('click', quitToMenu);

  document.getElementById('btn-update-now').addEventListener('click', installUpdate);

  document.addEventListener('pointerdown', unlockAudio, { once: true });

  document.addEventListener('visibilitychange', function () {
    if (document.hidden) {
      if (state.screen === 'game' && !state.over) setPaused(true);
    } else {
      checkForUpdates();
    }
  });

  window.addEventListener('resize', fitBoard);
  window.addEventListener('orientationchange', function () {
    window.setTimeout(fitBoard, 120);
  });

  if (typeof ResizeObserver === 'function') {
    new ResizeObserver(function () { fitBoard(); }).observe(boardWrapEl);
  }

  window.addEventListener('contextmenu', function (event) {
    if (event.target.closest && event.target.closest('.piece, .board')) event.preventDefault();
  });

  /* ------------------ Arranque ------------------ */

  applyTheme();
  renderSettings();
  updateBestUI();
  updateDailyBadge();
  renderStats();
  renderBoard();
  renderTray(false);
  syncMusic();
  checkForUpdates();
})();
