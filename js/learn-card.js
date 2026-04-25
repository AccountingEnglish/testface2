/**
 * learn-card.js
 *
 * カードめくり学習モードのロジック。
 * - sessionStorageから学習セッションを取得
 * - 用語カードの表示・めくり・進む・戻る
 * - 「もう知ってる」ボタンで自己申告スキップを記録
 * - 全カード閲覧後、完了画面を表示
 *
 * ※カードめくりモードは「正解/不正解」を記録しない。
 *   進捗反映の唯一の手段は「もう知ってる」ボタン（自己申告スキップ）。
 */

let sessionTerms = [];     // この学習セッションの用語リスト
let currentIndex = 0;      // 現在表示中のインデックス
let isFlipped = false;     // 裏面表示中か
let flippedSet = new Set(); // めくった用語ID（統計用）

// ----- 初期化 -----
document.addEventListener('DOMContentLoaded', async () => {
  await storage.init();

  // セッション情報を取得
  const sessionData = sessionStorage.getItem('learningSession');
  if (!sessionData) {
    redirectToHome('学習セッションが見つかりません。学習範囲を選び直してください。');
    return;
  }

  const session = JSON.parse(sessionData);
  if (session.mode !== 'card') {
    redirectToHome('セッションモードが一致しません。');
    return;
  }

  // 用語データを取得
  sessionTerms = await words.getByIds(session.termIds);
  if (sessionTerms.length === 0) {
    redirectToHome('用語データが見つかりませんでした。');
    return;
  }

  // sessionTermsの順序をsession.termIdsの順に合わせる
  const termMap = new Map(sessionTerms.map(t => [t.id, t]));
  sessionTerms = session.termIds.map(id => termMap.get(id)).filter(Boolean);

  document.getElementById('totalNum').textContent = sessionTerms.length;
  bindEvents();
  renderCurrent();
});

// ----- イベントバインド -----
function bindEvents() {
  document.getElementById('wordCard').addEventListener('click', flipCard);
  document.getElementById('prevBtn').addEventListener('click', prevCard);
  document.getElementById('nextBtn').addEventListener('click', nextCard);
  document.getElementById('skipBtn').addEventListener('click', onSkip);
}

// ----- 現在のカードを描画 -----
function renderCurrent() {
  if (currentIndex >= sessionTerms.length) {
    showCompletion();
    return;
  }

  const term = sessionTerms[currentIndex];
  isFlipped = false;

  // テキスト更新
  document.getElementById('englishWord').textContent = term.english;
  document.getElementById('japaneseWord').textContent = term.japanese;
  document.getElementById('englishWordSmall').textContent = term.english;
  document.getElementById('description').textContent = term.description || '解説はまだ準備中です';

  // メタ情報
  const meta = document.getElementById('cardMeta');
  meta.innerHTML = `
    <span class="badge badge--primary">${ui.escapeHtml(CATEGORY_LABELS[term.category] || term.category)}</span>
    <span class="badge">${ui.escapeHtml(LEVEL_LABELS[term.level] || term.level)}</span>
  `;

  // フリップ状態リセット
  const card = document.getElementById('wordCard');
  card.classList.remove('word-card--flipped');
  document.getElementById('cardHint').textContent = 'タップで意味を見る';

  // 進捗表示
  document.getElementById('currentNum').textContent = currentIndex + 1;
  document.getElementById('flippedNum').textContent = flippedSet.size;
  const percentage = Math.round(((currentIndex + 1) / sessionTerms.length) * 100);
  document.getElementById('progressBar').style.width = `${percentage}%`;

  // ナビボタンの有効/無効
  document.getElementById('prevBtn').disabled = currentIndex === 0;

  // 「もう知ってる」ボタンの状態を確認
  updateSkipButton(term.id);
}

// ----- カードめくり -----
function flipCard() {
  isFlipped = !isFlipped;
  const card = document.getElementById('wordCard');
  card.classList.toggle('word-card--flipped', isFlipped);
  document.getElementById('cardHint').textContent = isFlipped ? 'タップで戻す' : 'タップで意味を見る';

  if (isFlipped) {
    const term = sessionTerms[currentIndex];
    flippedSet.add(term.id);
    document.getElementById('flippedNum').textContent = flippedSet.size;
  }
}

// ----- 次のカード -----
function nextCard() {
  currentIndex++;
  renderCurrent();
}

// ----- 前のカード -----
function prevCard() {
  if (currentIndex === 0) return;
  currentIndex--;
  renderCurrent();
}

// ----- 「もう知ってる」ボタン -----
async function onSkip() {
  const term = sessionTerms[currentIndex];

  try {
    const before = await progress.getStatus(term.id);
    const beforeDays = before.selfReportedSkipDays.length;

    const updated = await progress.recordSelfReportedSkip(term.id);
    const afterDays = updated.selfReportedSkipDays.length;

    if (afterDays === beforeDays) {
      ui.toast('今日はすでに「もう知ってる」とマーク済みです', 'info');
    } else if (updated.status === 'mastered') {
      ui.toast('習得済みになりました!', 'success');
    } else {
      const remaining = 3 - afterDays;
      ui.toast(`記録しました。あと${remaining}日で習得済みになります`, 'success');
    }

    updateSkipButton(term.id);
    // 自動で次へ
    setTimeout(() => nextCard(), 800);
  } catch (error) {
    console.error('スキップ記録エラー:', error);
    ui.toast('記録に失敗しました', 'error');
  }
}

// ----- 「もう知ってる」ボタンの状態を更新 -----
async function updateSkipButton(termId) {
  const btn = document.getElementById('skipBtn');
  const today = new Date().toISOString().slice(0, 10);
  const status = await progress.getStatus(termId);

  if (status.status === 'mastered') {
    btn.disabled = true;
    btn.textContent = '✓ この用語は習得済みです';
  } else if (status.selfReportedSkipDays.includes(today)) {
    btn.disabled = true;
    btn.textContent = '今日はすでに「もう知ってる」と記録済み';
  } else {
    btn.disabled = false;
    const days = status.selfReportedSkipDays.length;
    if (days === 0) {
      btn.textContent = 'この用語はもう知ってる(自己申告で習得済みに近づく)';
    } else {
      btn.textContent = `この用語はもう知ってる(あと${3 - days}日で習得済み)`;
    }
  }
}

// ----- 学習中断確認 -----
function confirmExit() {
  if (currentIndex >= sessionTerms.length) {
    history.back();
    return;
  }
  if (confirm('学習を中断しますか？')) {
    history.back();
  }
}

// ----- 完了画面 -----
function showCompletion() {
  const cardArea = document.getElementById('cardArea');
  cardArea.innerHTML = `
    <div class="completion">
      <div class="completion__icon">🎉</div>
      <div class="completion__title">学習を完了しました</div>
      <div class="completion__desc">
        ${sessionTerms.length}語のカードを閲覧しました<br>
        意味を確認したカード: ${flippedSet.size}枚
      </div>
      <div class="completion__actions">
        <button class="btn btn--primary btn--block btn--lg" id="restartBtn">もう一度この範囲で学習</button>
        <button class="btn btn--secondary btn--block btn--lg" id="otherBtn">別の範囲を選ぶ</button>
        <button class="btn btn--ghost btn--block" id="homeBtn">ホームに戻る</button>
      </div>
    </div>
  `;

  document.getElementById('restartBtn').addEventListener('click', () => {
    currentIndex = 0;
    flippedSet = new Set();
    // sessionTerms をシャッフルして再開
    sessionTerms = shuffle(sessionTerms);
    cardArea.innerHTML = ''; // クリア
    location.reload(); // 安全な再起動
  });

  document.getElementById('otherBtn').addEventListener('click', () => {
    window.location.href = 'range-select.html?mode=card';
  });

  document.getElementById('homeBtn').addEventListener('click', () => {
    window.location.href = '../index.html';
  });

  // プログレスバー100%
  document.getElementById('progressBar').style.width = '100%';
  document.getElementById('currentNum').textContent = sessionTerms.length;
}

// ----- ホームへリダイレクト -----
function redirectToHome(message) {
  ui.alert(message);
  window.location.href = '../index.html';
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
