/**
 * learn-quiz.js
 *
 * 4択クイズモードのロジック。
 * - 英単語が表示され、4つの日本語訳から選ぶ
 * - ダミー選択肢は「同じカテゴリ」から優先的に選び、難易度の質を担保
 * - 解答後はフィードバックを表示し、ユーザーが「次へ」を押すまで待つ
 */

let sessionTerms = [];        // 出題用の用語
let allTerms = [];            // 全用語（ダミー選択肢の母集団）
let currentIndex = 0;
let correctCount = 0;
let incorrectCount = 0;
let currentChoices = null;    // 現在の選択肢
let answered = false;         // 回答済みか
let answers = [];             // 各問の結果記録 [{termId, correct}, ...]

const NUM_OPTIONS = 4;        // 選択肢数

// ----- 初期化 -----
document.addEventListener('DOMContentLoaded', async () => {
  await storage.init();

  const sessionData = sessionStorage.getItem('learningSession');
  if (!sessionData) {
    redirectToHome('学習セッションが見つかりません');
    return;
  }

  const session = JSON.parse(sessionData);
  if (session.mode !== 'quiz') {
    redirectToHome('セッションモードが一致しません');
    return;
  }

  sessionTerms = await words.getByIds(session.termIds);
  allTerms = await words.getAll();

  if (sessionTerms.length === 0) {
    redirectToHome('用語データが見つかりませんでした');
    return;
  }

  // 順序を session.termIds に合わせる
  const termMap = new Map(sessionTerms.map(t => [t.id, t]));
  sessionTerms = session.termIds.map(id => termMap.get(id)).filter(Boolean);

  document.getElementById('totalNum').textContent = sessionTerms.length;
  document.getElementById('nextBtn').addEventListener('click', goNext);
  renderCurrent();
});

// ----- 現在の問題を描画 -----
function renderCurrent() {
  if (currentIndex >= sessionTerms.length) {
    showCompletion();
    return;
  }

  const term = sessionTerms[currentIndex];
  answered = false;

  // 問題文（英単語）
  document.getElementById('questionWord').textContent = term.english;

  // メタ情報
  const meta = document.getElementById('questionMeta');
  meta.innerHTML = `
    <span class="badge badge--primary">${ui.escapeHtml(CATEGORY_LABELS[term.category] || term.category)}</span>
    <span class="badge">${ui.escapeHtml(LEVEL_LABELS[term.level] || term.level)}</span>
  `;

  // 選択肢を生成（正解 + ダミー3つ）
  currentChoices = generateChoices(term);

  // 選択肢を描画
  const optionsArea = document.getElementById('optionsArea');
  optionsArea.innerHTML = currentChoices.map((choice, i) => `
    <button class="quiz-option" data-index="${i}">
      <span class="quiz-option__number">${i + 1}</span>
      <span>${ui.escapeHtml(choice.japanese)}</span>
    </button>
  `).join('');

  optionsArea.querySelectorAll('.quiz-option').forEach(opt => {
    opt.addEventListener('click', () => onAnswer(Number(opt.dataset.index)));
  });

  // フィードバック・次へボタンを隠す
  document.getElementById('feedback').classList.remove('quiz-feedback--show');
  document.getElementById('nextAction').classList.remove('next-action--show');

  // 進捗表示
  document.getElementById('currentNum').textContent = currentIndex + 1;
  const percentage = Math.round(((currentIndex) / sessionTerms.length) * 100);
  document.getElementById('progressBar').style.width = `${percentage}%`;
}

/**
 * 選択肢を生成。正解1つ + ダミー3つ。
 * ダミー選定の優先順:
 *   1. 同じカテゴリ・同じサブカテゴリの他用語
 *   2. 同じカテゴリの他用語
 *   3. 任意の用語
 *
 * これにより、明らかに無関係なダミーが混じる事故を防ぐ。
 */
function generateChoices(correctTerm) {
  // 候補プールを段階的に作成
  const sameSubcategory = allTerms.filter(t =>
    t.id !== correctTerm.id &&
    t.category === correctTerm.category &&
    t.subcategory === correctTerm.subcategory
  );

  const sameCategory = allTerms.filter(t =>
    t.id !== correctTerm.id &&
    t.category === correctTerm.category &&
    t.subcategory !== correctTerm.subcategory
  );

  const others = allTerms.filter(t =>
    t.id !== correctTerm.id &&
    t.category !== correctTerm.category
  );

  // 日本語訳の重複を避けるためのSet
  const usedJapanese = new Set([correctTerm.japanese]);

  const dummies = [];

  function pickFrom(pool) {
    const shuffled = shuffle(pool);
    for (const t of shuffled) {
      if (dummies.length >= 3) break;
      if (usedJapanese.has(t.japanese)) continue;
      dummies.push(t);
      usedJapanese.add(t.japanese);
    }
  }

  pickFrom(sameSubcategory);
  if (dummies.length < 3) pickFrom(sameCategory);
  if (dummies.length < 3) pickFrom(others);

  // 選択肢を組み立てて、シャッフル
  const choices = [
    { japanese: correctTerm.japanese, isCorrect: true, term: correctTerm },
    ...dummies.map(d => ({ japanese: d.japanese, isCorrect: false, term: d }))
  ];

  return shuffle(choices);
}

// ----- 解答処理 -----
async function onAnswer(selectedIndex) {
  if (answered) return;
  answered = true;

  const term = sessionTerms[currentIndex];
  const selected = currentChoices[selectedIndex];
  const isCorrect = selected.isCorrect;

  // 統計更新
  if (isCorrect) {
    correctCount++;
  } else {
    incorrectCount++;
  }
  document.getElementById('correctNum').textContent = correctCount;
  document.getElementById('incorrectNum').textContent = incorrectCount;

  // 結果記録
  answers.push({ termId: term.id, correct: isCorrect });

  // 進捗をストレージに保存
  try {
    await progress.recordAnswer(term.id, isCorrect);
  } catch (error) {
    console.error('進捗保存エラー:', error);
  }

  // 選択肢のスタイル更新
  const buttons = document.querySelectorAll('.quiz-option');
  buttons.forEach((btn, i) => {
    btn.disabled = true;
    const choice = currentChoices[i];
    if (choice.isCorrect) {
      btn.classList.add('quiz-option--correct');
    } else if (i === selectedIndex) {
      btn.classList.add('quiz-option--incorrect');
    } else {
      btn.classList.add('quiz-option--dimmed');
    }
  });

  // フィードバック表示
  const feedback = document.getElementById('feedback');
  feedback.classList.add('quiz-feedback--show');
  feedback.classList.remove('quiz-feedback--correct', 'quiz-feedback--incorrect');

  if (isCorrect) {
    feedback.classList.add('quiz-feedback--correct');
    feedback.innerHTML = `
      <div class="quiz-feedback__title">✓ 正解</div>
      <div class="quiz-feedback__detail">
        <strong>${ui.escapeHtml(term.english)}</strong>: ${ui.escapeHtml(term.japanese)}<br>
        ${ui.escapeHtml(term.description || '')}
      </div>
    `;
  } else {
    feedback.classList.add('quiz-feedback--incorrect');
    feedback.innerHTML = `
      <div class="quiz-feedback__title">× 不正解</div>
      <div class="quiz-feedback__detail">
        正解: <strong>${ui.escapeHtml(term.japanese)}</strong> (${ui.escapeHtml(term.english)})<br>
        ${ui.escapeHtml(term.description || '')}
      </div>
    `;
  }

  // 次へボタンを表示
  document.getElementById('nextAction').classList.add('next-action--show');
}

// ----- 次の問題へ -----
function goNext() {
  currentIndex++;
  renderCurrent();
}

// ----- 学習中断確認 -----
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

  const quizArea = document.getElementById('quizArea');
  quizArea.innerHTML = `
    <div class="completion">
      <div class="completion__icon">${accuracy >= 80 ? '🎉' : accuracy >= 50 ? '✨' : '💪'}</div>
      <div class="completion__title">学習を完了しました</div>
      <div class="completion__score">${correctCount} / ${sessionTerms.length}問正解</div>
      <div class="completion__desc">
        正答率: ${accuracy}%
      </div>
      <div class="completion__actions">
        <button class="btn btn--primary btn--block btn--lg" id="restartBtn">同じ範囲でもう一度</button>
        <button class="btn btn--secondary btn--block btn--lg" id="otherBtn">別の範囲を選ぶ</button>
        <button class="btn btn--ghost btn--block" id="homeBtn">ホームに戻る</button>
      </div>
    </div>
  `;

  document.getElementById('restartBtn').addEventListener('click', () => location.reload());
  document.getElementById('otherBtn').addEventListener('click', () => {
    window.location.href = 'range-select.html?mode=quiz';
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
