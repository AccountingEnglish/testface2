/**
 * range-select.js
 *
 * 学習範囲選択画面のロジック。
 * - URLパラメータからモードを取得
 * - カテゴリ・難易度・問題数を選択
 * - 選択結果をsessionStorageに保存して学習画面に渡す
 */

const MODE_CONFIG = {
  card:  { name: 'カードめくりモード', icon: '📖', short: 'カードめくり', page: 'learn-card.html' },
  quiz:  { name: '4択クイズモード',     icon: '✓',  short: '4択クイズ',   page: 'learn-quiz.html' },
  input: { name: 'スペル並べモード',     icon: '🔤', short: 'スペル並べ',   page: 'learn-input.html' }
};

// URLからモード取得
const urlParams = new URLSearchParams(window.location.search);
const modeKey = urlParams.get('mode') || 'card';
const modeConfig = MODE_CONFIG[modeKey] || MODE_CONFIG.card;

// 選択状態
const selection = {
  categories: new Set(['all']),  // 'all' or カテゴリID
  levels: new Set(['all']),      // 'all' or 'easy' / 'normal' / 'hard'
  count: 20                      // 数値 or 'all'
};

let allTerms = [];

// ----- 初期化 -----
document.addEventListener('DOMContentLoaded', async () => {
  // モード表示
  document.getElementById('modeIcon').textContent = modeConfig.icon;
  document.getElementById('modeName').textContent = modeConfig.name;
  document.getElementById('startMode').textContent = modeConfig.short;

  await storage.init();
  allTerms = await words.getAll();

  renderCategoryGroup();
  renderLevelGroup();
  renderCountGroup();
  updateAvailableCount();
  bindEvents();
});

// ----- カテゴリ選択肢 -----
function renderCategoryGroup() {
  const group = document.getElementById('categoryGroup');
  const categories = Array.from(new Set(allTerms.map(t => t.category)));

  const items = [
    { value: 'all', label: 'すべて' },
    ...categories.map(c => ({ value: c, label: CATEGORY_LABELS[c] || c }))
  ];

  group.innerHTML = items.map(item => {
    const isSelected = selection.categories.has(item.value);
    const cls = isSelected ? 'choice-chip choice-chip--selected' : 'choice-chip';
    return `<button class="${cls}" data-group="categories" data-value="${item.value}">${ui.escapeHtml(item.label)}</button>`;
  }).join('');
}

// ----- 難易度選択肢 -----
function renderLevelGroup() {
  const group = document.getElementById('levelGroup');
  const items = [
    { value: 'all', label: 'すべて' },
    { value: 'easy', label: 'やさしい' },
    { value: 'normal', label: 'ふつう' },
    { value: 'hard', label: 'むずかしい' }
  ];

  group.innerHTML = items.map(item => {
    const isSelected = selection.levels.has(item.value);
    const cls = isSelected ? 'choice-chip choice-chip--selected' : 'choice-chip';
    return `<button class="${cls}" data-group="levels" data-value="${item.value}">${ui.escapeHtml(item.label)}</button>`;
  }).join('');
}

// ----- 問題数選択肢 -----
function renderCountGroup() {
  const group = document.getElementById('countGroup');
  const items = [
    { value: 10, label: '10問' },
    { value: 20, label: '20問' },
    { value: 50, label: '50問' },
    { value: 'all', label: 'すべて' }
  ];

  group.innerHTML = items.map(item => {
    const isSelected = selection.count === item.value;
    const cls = isSelected ? 'choice-chip choice-chip--selected' : 'choice-chip';
    return `<button class="${cls}" data-group="count" data-value="${item.value}">${ui.escapeHtml(item.label)}</button>`;
  }).join('');
}

// ----- イベントバインド -----
function bindEvents() {
  document.querySelectorAll('.choice-chip').forEach(chip => {
    chip.addEventListener('click', () => onChipClick(chip));
  });

  document.getElementById('startBtn').addEventListener('click', onStart);
}

// ----- チップクリック処理 -----
function onChipClick(chip) {
  const groupName = chip.dataset.group;
  const value = chip.dataset.value;

  if (groupName === 'count') {
    // 問題数は単一選択
    const numValue = value === 'all' ? 'all' : Number(value);
    selection.count = numValue;
    renderCountGroup();
    bindEvents();
    return;
  }

  // categories / levels は複数選択（toggle方式）
  const set = selection[groupName];

  if (value === 'all') {
    // 「すべて」を押したら他をクリア
    set.clear();
    set.add('all');
  } else {
    // 「すべて」を解除して、押された値をトグル
    set.delete('all');
    if (set.has(value)) {
      set.delete(value);
    } else {
      set.add(value);
    }
    // 全部消えたら「すべて」に戻す
    if (set.size === 0) {
      set.add('all');
    }
  }

  if (groupName === 'categories') renderCategoryGroup();
  else if (groupName === 'levels') renderLevelGroup();
  bindEvents();
  updateAvailableCount();
}

// ----- 該当する用語数を計算 -----
function getMatchingTerms() {
  let result = allTerms;

  // カテゴリフィルタ
  if (!selection.categories.has('all')) {
    const cats = Array.from(selection.categories);
    result = result.filter(t => cats.includes(t.category));
  }

  // 難易度フィルタ
  if (!selection.levels.has('all')) {
    const internalLevels = new Set();
    selection.levels.forEach(l => {
      const internals = LEVEL_DISPLAY_TO_INTERNAL[l] || [];
      internals.forEach(il => internalLevels.add(il));
    });
    result = result.filter(t => internalLevels.has(t.level));
  }

  return result;
}

// ----- 該当数表示の更新 -----
function updateAvailableCount() {
  const matching = getMatchingTerms();
  const matchCount = matching.length;

  const availableEl = document.getElementById('availableCount');
  const startBtn = document.getElementById('startBtn');
  const startCountEl = document.getElementById('startCount');

  if (matchCount === 0) {
    availableEl.innerHTML = '該当する用語がありません。条件を変えてください。';
    availableEl.classList.add('available-count--zero');
    startBtn.disabled = true;
    startCountEl.textContent = '0語';
    return;
  }

  availableEl.classList.remove('available-count--zero');
  availableEl.innerHTML = `該当する用語: <strong>${matchCount}語</strong>`;

  // 出題数を計算（実際に出る数）
  const askCount = selection.count === 'all'
    ? matchCount
    : Math.min(selection.count, matchCount);

  startCountEl.textContent = `${askCount}語`;
  startBtn.disabled = false;
}

// ----- 学習開始 -----
function onStart() {
  const matching = getMatchingTerms();
  if (matching.length === 0) return;

  // ランダムサンプリング
  const askCount = selection.count === 'all'
    ? matching.length
    : Math.min(selection.count, matching.length);

  const sampled = shuffle(matching).slice(0, askCount);
  const termIds = sampled.map(t => t.id);

  // セッションに保存
  sessionStorage.setItem('learningSession', JSON.stringify({
    mode: modeKey,
    termIds: termIds,
    startedAt: new Date().toISOString()
  }));

  // 学習画面へ遷移
  window.location.href = modeConfig.page;
}

// ----- ユーティリティ：シャッフル -----
function shuffle(array) {
  const arr = [...array];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}
