/**
 * learn-input.js
 *
 * スペル並べモードのロジック。
 * - 日本語訳が表示され、英単語の文字を順番にタップして並べる
 * - 文字パレット = 正解の文字 + ダミー文字
 * - ダミー文字は会計用語に頻出する文字から選び、品質を担保
 * - 複数語句(accounts receivable等)はスペースもパレットに含める
 * - 大文字小文字は無視（すべて小文字で扱う）
 */

let sessionTerms = [];
let allTerms = [];
let currentIndex = 0;
let correctCount = 0;
let incorrectCount = 0;

// 現在の問題の状態
let currentTerm = null;       // 現在の用語
let targetSpell = '';         // 正解スペル(小文字、スペース含む)
let palette = [];             // パレット文字 [{ char, used }]
let userInput = [];           // ユーザーが選んだ文字 [{ char, paletteIndex }]
let answered = false;

// 会計用語に頻出するダミー文字（消去法で見抜かれないため）
const COMMON_LETTERS = ['e', 'a', 't', 'i', 'o', 'n', 's', 'r', 'l', 'c', 'd', 'p', 'm', 'u', 'h', 'g', 'b', 'f', 'y'];

const DUMMY_COUNT = 4;        // ダミー文字数

// ----- 初期化 -----
document.addEventListener('DOMContentLoaded', async () => {
  await storage.init();

  const sessionData = sessionStorage.getItem('learningSession');
  if (!sessionData) {
    redirectToHome('学習セッションが見つかりません');
    return;
  }

  const session = JSON.parse(sessionData);
  if (session.mode !== 'input') {
    redirectToHome('セッションモードが一致しません');
    return;
  }

  sessionTerms = await words.getByIds(session.termIds);
  allTerms = await words.getAll();

  if (sessionTerms.length === 0) {
    redirectToHome('用語データが見つかりませんでした');
    return;
  }

  const termMap = new Map(sessionTerms.map(t => [t.id, t]));
  sessionTerms = session.termIds.map(id => termMap.get(id)).filter(Boolean);

  document.getElementById('totalNum').textContent = sessionTerms.length;

  bindEvents();
  renderCurrent();
});

// ----- イベントバインド -----
function bindEvents() {
  document.getElementById('backspaceBtn').addEventListener('click', onBackspace);
  document.getElementById('clearBtn').addEventListener('click', onClear);
  document.getElementById('checkBtn').addEventListener('click', onCheck);
}

// ----- 現在の問題を描画 -----
function renderCurrent() {
  if (currentIndex >= sessionTerms.length) {
    showCompletion();
    return;
  }

  currentTerm = sessionTerms[currentIndex];
  targetSpell = currentTerm.english.toLowerCase();
  userInput = [];
  answered = false;

  // 問題文（日本語）
  document.getElementById('questionJapanese').textContent = currentTerm.japanese;

  // メタ
  const meta = document.getElementById('questionMeta');
  meta.innerHTML = `
    <span class="badge badge--primary">${ui.escapeHtml(CATEGORY_LABELS[currentTerm.category] || currentTerm.category)}</span>
    <span class="badge">${ui.escapeHtml(LEVEL_LABELS[currentTerm.level] || currentTerm.level)}</span>
  `;

  // ヒント表示（文字数）
  const hint = document.getElementById('questionHint');
  hint.textContent = `${targetSpell.length}文字${currentTerm.isMultiWord ? '(スペース含む)' : ''}`;

  // パレットを生成
  palette = generatePalette(targetSpell);

  // 描画
  renderPalette();
  renderInputArea();
  updateCheckButton();

  // フィードバックを隠す
  document.getElementById('feedback').classList.remove('quiz-feedback--show');

  // 進捗
  document.getElementById('currentNum').textContent = currentIndex + 1;
  const percentage = Math.round(((currentIndex) / sessionTerms.length) * 100);
  document.getElementById('progressBar').style.width = `${percentage}%`;
}

/**
 * パレットを生成。
 * 正解スペルの文字 + ダミー文字をシャッフルして返す。
 * スペースは正解に含まれる場合のみパレットに入れる(ダミーには入れない)。
 */
function generatePalette(spell) {
  // 正解の文字（スペース含む、重複あり）
  const correctChars = spell.split('');

  // ダミー候補：正解に含まれない文字 + 頻出文字
  const correctSet = new Set(correctChars.filter(c => c !== ' '));
  const dummyCandidates = COMMON_LETTERS.filter(c => !correctSet.has(c));

  // ダミーを選定
  const dummies = shuffle(dummyCandidates).slice(0, DUMMY_COUNT);

  // 全タイル（正解 + ダミー）をシャッフル
  const allChars = shuffle([...correctChars, ...dummies]);

  return allChars.map((char, i) => ({
    char,
    used: false,
    originalIndex: i  // 表示位置を固定するためのインデックス
  }));
}

// ----- パレット描画 -----
function renderPalette() {
  const paletteEl = document.getElementById('letterPalette');
  paletteEl.innerHTML = palette.map((tile, i) => {
    const cls = `letter-tile${tile.used ? ' letter-tile--used' : ''}${tile.char === ' ' ? ' letter-tile--space' : ''}`;
    const display = tile.char === ' ' ? '␣' : tile.char;
    return `<button class="${cls}" data-index="${i}" ${tile.used ? 'disabled' : ''}>${display}</button>`;
  }).join('');

  paletteEl.querySelectorAll('.letter-tile').forEach(btn => {
    btn.addEventListener('click', () => onLetterClick(Number(btn.dataset.index)));
  });
}

// ----- 入力エリア描画 -----
function renderInputArea() {
  const area = document.getElementById('inputArea');
  area.classList.remove('input-area--filled', 'input-area--correct', 'input-area--incorrect');

  // 各文字位置のスロット表示
  const slots = [];
  for (let i = 0; i < targetSpell.length; i++) {
    const filled = userInput[i];
    const target = targetSpell[i];

    if (target === ' ' && !filled) {
      // 未入力のスペース位置
      slots.push('<span class="input-slot input-slot--space">·</span>');
    } else if (filled) {
      const isSpace = filled.char === ' ';
      slots.push(`<span class="input-slot input-slot--filled${isSpace ? ' input-slot--space' : ''}">${isSpace ? ' ' : ui.escapeHtml(filled.char)}</span>`);
    } else {
      slots.push('<span class="input-slot"></span>');
    }
  }

  area.innerHTML = slots.join('');

  if (userInput.length === targetSpell.length) {
    area.classList.add('input-area--filled');
  }

  updateCheckHint();
  updateBackspaceClearButtons();
}

// ----- 残り文字数等の更新 -----
function updateCheckHint() {
  const remaining = targetSpell.length - userInput.length;
  const hint = document.getElementById('checkHint');
  if (remaining === 0) {
    hint.textContent = '解答できます';
  } else {
    hint.textContent = `残り ${remaining} 文字`;
  }
}

function updateCheckButton() {
  const btn = document.getElementById('checkBtn');
  btn.disabled = userInput.length !== targetSpell.length || answered;
}

function updateBackspaceClearButtons() {
  const hasInput = userInput.length > 0;
  document.getElementById('backspaceBtn').disabled = !hasInput || answered;
  document.getElementById('clearBtn').disabled = !hasInput || answered;
}

// ----- 文字タップ -----
function onLetterClick(paletteIndex) {
  if (answered) return;
  if (userInput.length >= targetSpell.length) return;

  const tile = palette[paletteIndex];
  if (tile.used) return;

  tile.used = true;
  userInput.push({ char: tile.char, paletteIndex });

  renderPalette();
  renderInputArea();
  updateCheckButton();
}

// ----- 1文字削除 -----
function onBackspace() {
  if (answered || userInput.length === 0) return;
  const last = userInput.pop();
  palette[last.paletteIndex].used = false;

  renderPalette();
  renderInputArea();
  updateCheckButton();
}

// ----- クリア -----
function onClear() {
  if (answered) return;
  userInput.forEach(input => {
    palette[input.paletteIndex].used = false;
  });
  userInput = [];

  renderPalette();
  renderInputArea();
  updateCheckButton();
}

// ----- 解答 -----
async function onCheck() {
  if (answered) return;
  if (userInput.length !== targetSpell.length) return;

  answered = true;
  const userSpell = userInput.map(c => c.char).join('');
  const isCorrect = userSpell === targetSpell;

  // 統計更新
  if (isCorrect) {
    correctCount++;
  } else {
    incorrectCount++;
  }
  document.getElementById('correctNum').textContent = correctCount;
  document.getElementById('incorrectNum').textContent = incorrectCount;

  // 進捗保存
  try {
    await progress.recordAnswer(currentTerm.id, isCorrect);
  } catch (error) {
    console.error('進捗保存エラー:', error);
  }

  // ビジュアル更新
  const inputArea = document.getElementById('inputArea');
  inputArea.classList.remove('input-area--filled');
  inputArea.classList.add(isCorrect ? 'input-area--correct' : 'input-area--incorrect');

  // フィードバック
  const feedback = document.getElementById('feedback');
  feedback.classList.add('quiz-feedback--show');
  feedback.classList.remove('quiz-feedback--correct', 'quiz-feedback--incorrect');

  if (isCorrect) {
    feedback.classList.add('quiz-feedback--correct');
    feedback.innerHTML = `
      <div class="quiz-feedback__title">✓ 正解</div>
      <div class="quiz-feedback__detail">
        ${ui.escapeHtml(currentTerm.english)} = ${ui.escapeHtml(currentTerm.japanese)}<br>
        ${ui.escapeHtml(currentTerm.description || '')}
      </div>
    `;
  } else {
    feedback.classList.add('quiz-feedback--incorrect');
    feedback.innerHTML = `
      <div class="quiz-feedback__title">× 不正解</div>
      <div class="quiz-feedback__detail">
        正解: <strong>${ui.escapeHtml(currentTerm.english)}</strong><br>
        ${ui.escapeHtml(currentTerm.description || '')}
      </div>
    `;
  }

  updateCheckButton();
  updateBackspaceClearButtons();

  // 解答ボタンを「次へ」に変える
  const checkBtn = document.getElementById('checkBtn');
  checkBtn.disabled = false;
  checkBtn.textContent = '次の問題へ';
  checkBtn.removeEventListener('click', onCheck);
  checkBtn.addEventListener('click', goNext, { once: true });
}

// ----- 次の問題へ -----
function goNext() {
  currentIndex++;

  // ボタンを元に戻す
  const checkBtn = document.getElementById('checkBtn');
  checkBtn.textContent = '解答する';
  checkBtn.removeEventListener('click', goNext);
  checkBtn.addEventListener('click', onCheck);

  renderCurrent();
}

// ----- 中断確認 -----
function confirmExit() {
  if (currentIndex >= sessionTerms.length) {
    history.back();
    return;
  }
  if (confirm('学習を中断しますか?\n途中までの進捗は保存されています。')) {
    history.back();
  }
}

// ----- 完了画面 -----
function showCompletion() {
  const accuracy = sessionTerms.length > 0
    ? Math.round((correctCount / sessionTerms.length) * 100)
    : 0;

  const learnArea = document.getElementById('learnArea');
  learnArea.innerHTML = `
    <div class="completion">
      <div class="completion__icon">${accuracy >= 80 ? '🎉' : accuracy >= 50 ? '✨' : '💪'}</div>
      <div class="completion__title">学習を完了しました</div>
      <div class="completion__score">${correctCount} / ${sessionTerms.length}問正解</div>
      <div class="completion__desc">正答率: ${accuracy}%</div>
      <div class="completion__actions">
        <button class="btn btn--primary btn--block btn--lg" id="restartBtn">同じ範囲でもう一度</button>
        <button class="btn btn--secondary btn--block btn--lg" id="otherBtn">別の範囲を選ぶ</button>
        <button class="btn btn--ghost btn--block" id="homeBtn">ホームに戻る</button>
      </div>
    </div>
  `;

  document.getElementById('restartBtn').addEventListener('click', () => location.reload());
  document.getElementById('otherBtn').addEventListener('click', () => {
    window.location.href = 'range-select.html?mode=input';
  });
  document.getElementById('homeBtn').addEventListener('click', () => {
    window.location.href = '../index.html';
  });

  document.getElementById('progressBar').style.width = '100%';
}

function redirectToHome(message) {
  ui.alert(message);
  window.location.href = '../index.html';
}

function shuffle(array) {
  const arr = [...array];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}
