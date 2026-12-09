/**
 * 技術士(建設部門) 論文対策App メインロジック
 */
(function () {
  "use strict";

  const STORAGE_KEY_DRAFTS = "pe_construction_drafts_v1";
  const STORAGE_KEY_HISTORY = "pe_construction_history_v1";
  const STORAGE_KEY_STATE = "pe_construction_state_v1";

  // 状態管理
  let state = {
    mode: "past",       // "past" | "mini"
    category: "ALL",    // "ALL" | "Ⅰ" | "Ⅱ-1" | "Ⅱ-2" | "Ⅲ"
    questionId: null
  };

  let drafts = {};      // { [questionId]: string }
  let historyList = []; // Array<{ id, questionId, questionTitle, mode, category, text, charCount, memo, timestamp }>
  let saveTimer = null;

  // DOM参照
  const el = {
    btnModePast: document.getElementById("btnModePast"),
    btnModeMini: document.getElementById("btnModeMini"),
    categorySelect: document.getElementById("categorySelect"),
    btnNextQuestion: document.getElementById("btnNextQuestion"),
    btnToggleDetail: document.getElementById("btnToggleDetail"),
    summaryRow: document.getElementById("summaryRow"),
    qBadge: document.getElementById("qBadge"),
    qSummaryText: document.getElementById("qSummaryText"),
    detailDrawer: document.getElementById("detailDrawer"),
    qSource: document.getElementById("qSource"),
    qTargetChars: document.getElementById("qTargetChars"),
    qFullText: document.getElementById("qFullText"),
    qHintText: document.getElementById("qHintText"),
    questionPicker: document.getElementById("questionPicker"),
    essayEditor: document.getElementById("essayEditor"),
    charCount: document.getElementById("charCount"),
    maxCharCount: document.getElementById("maxCharCount"),
    sheetCount: document.getElementById("sheetCount"),
    maxSheetCount: document.getElementById("maxSheetCount"),
    progressFill: document.getElementById("progressFill"),
    autosaveStatus: document.getElementById("autosaveStatus"),
    btnSaveHistory: document.getElementById("btnSaveHistory"),
    btnExportModal: document.getElementById("btnExportModal"),
    // 履歴モーダル
    historyModal: document.getElementById("historyModal"),
    closeHistoryModal: document.getElementById("closeHistoryModal"),
    snapshotMemoInput: document.getElementById("snapshotMemoInput"),
    btnCreateSnapshot: document.getElementById("btnCreateSnapshot"),
    historyList: document.getElementById("historyList"),
    // 出力モーダル
    exportModal: document.getElementById("exportModal"),
    closeExportModal: document.getElementById("closeExportModal"),
    chkIncludeHeader: document.getElementById("chkIncludeHeader"),
    exportPreview: document.getElementById("exportPreview"),
    btnCopyText: document.getElementById("btnCopyText"),
    btnDownloadTxt: document.getElementById("btnDownloadTxt"),
    exportToast: document.getElementById("exportToast")
  };

  // 初期化
  function init() {
    loadFromStorage();
    bindEvents();
    syncQuestionList(false);
  }

  function loadFromStorage() {
    try {
      const savedDrafts = localStorage.getItem(STORAGE_KEY_DRAFTS);
      if (savedDrafts) drafts = JSON.parse(savedDrafts);

      const savedHistory = localStorage.getItem(STORAGE_KEY_HISTORY);
      if (savedHistory) historyList = JSON.parse(savedHistory);

      const savedState = localStorage.getItem(STORAGE_KEY_STATE);
      if (savedState) {
        const parsed = JSON.parse(savedState);
        state = Object.assign(state, parsed);
      }
    } catch (e) {
      console.error("Storage load error:", e);
    }

    el.categorySelect.value = state.category;
    updateModeButtons();
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY_STATE, JSON.stringify(state));
    } catch (e) {
      console.error("State save error:", e);
    }
  }

  function saveDrafts() {
    try {
      localStorage.setItem(STORAGE_KEY_DRAFTS, JSON.stringify(drafts));
      el.autosaveStatus.textContent = "自動保存済";
    } catch (e) {
      el.autosaveStatus.textContent = "保存エラー";
    }
  }

  function saveHistoryStorage() {
    try {
      localStorage.setItem(STORAGE_KEY_HISTORY, JSON.stringify(historyList));
    } catch (e) {
      console.error("History save error:", e);
    }
  }

  // 条件に合う問題リスト取得
  function getFilteredQuestions() {
    return QUESTIONS_DB.filter((q) => {
      const modeMatch = q.mode === state.mode;
      const catMatch = state.category === "ALL" || q.category === state.category;
      return modeMatch && catMatch;
    });
  }

  function getCurrentQuestion() {
    return QUESTIONS_DB.find((q) => q.id === state.questionId) || getFilteredQuestions()[0] || QUESTIONS_DB[0];
  }

  // 問題リストと表示の同期
  function syncQuestionList(forceFirst) {
    const filtered = getFilteredQuestions();
    el.questionPicker.innerHTML = "";

    if (filtered.length === 0) {
      el.qBadge.textContent = "-";
      el.qSummaryText.textContent = "該当する問題がありません";
      el.qFullText.textContent = "条件を変更してください。";
      return;
    }

    filtered.forEach((q) => {
      const opt = document.createElement("option");
      opt.value = q.id;
      opt.textContent = `[${q.category}] ${q.summary}`;
      el.questionPicker.appendChild(opt);
    });

    if (forceFirst || !filtered.some((q) => q.id === state.questionId)) {
      state.questionId = filtered[0].id;
    }

    el.questionPicker.value = state.questionId;
    renderCurrentQuestion();
    saveState();
  }

  function renderCurrentQuestion() {
    const q = getCurrentQuestion();
    if (!q) return;

    const sheets = (q.maxChars / 600).toFixed(1);
    el.qBadge.textContent = q.category === "Ⅰ" ? "必須Ⅰ" : `選択${q.category}`;
    el.qSummaryText.textContent = q.summary;
    el.qSource.textContent = `出典: ${q.source}`;
    el.qTargetChars.textContent = `目標字数: ${q.maxChars.toLocaleString()}字 (${sheets}枚)`;
    el.qFullText.textContent = q.fullText;
    el.qHintText.textContent = q.hint;

    el.maxCharCount.textContent = q.maxChars;
    el.maxSheetCount.textContent = sheets;

    // 該当問題の下書きをエディタへ反映
    el.essayEditor.value = drafts[q.id] || "";
    updateCharCounter();
  }

  function updateModeButtons() {
    el.btnModePast.classList.toggle("active", state.mode === "past");
    el.btnModeMini.classList.toggle("active", state.mode === "mini");
  }

  // 文字数カウント（改行を除いた実質文字数をカウント）
  function countEssayChars(text) {
    return text.replace(/\r?\n/g, "").length;
  }

  function updateCharCounter() {
    const q = getCurrentQuestion();
    const maxChars = q ? q.maxChars : 1800;
    const count = countEssayChars(el.essayEditor.value);
    const sheets = (count / 600).toFixed(1);
    const ratio = Math.min((count / maxChars) * 100, 100);

    el.charCount.textContent = count;
    el.sheetCount.textContent = sheets;
    el.progressFill.style.width = `${ratio}%`;

    const counterParent = el.charCount.parentElement;
    counterParent.classList.toggle("over", count > maxChars);
    el.progressFill.classList.toggle("over", count > maxChars);
    el.progressFill.classList.toggle("near", count >= maxChars * 0.85 && count <= maxChars);
  }

  // カーソル位置へのテキスト挿入（Bluetoothキーボード＆チップボタン用）
  function insertAtCursor(textarea, text) {
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const val = textarea.value;
    textarea.value = val.substring(0, start) + text + val.substring(end);
    textarea.selectionStart = textarea.selectionEnd = start + text.length;
    textarea.focus();
    handleEditorInput();
  }

  function handleEditorInput() {
    const q = getCurrentQuestion();
    if (!q) return;
    drafts[q.id] = el.essayEditor.value;
    updateCharCounter();

    el.autosaveStatus.textContent = "保存中...";
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveDrafts, 400);
  }

  // スナップショット履歴管理
  function createSnapshot(memoText) {
    const q = getCurrentQuestion();
    const text = el.essayEditor.value;
    if (!text.trim()) {
      alert("文章が入力されていません。");
      return;
    }

    const now = new Date();
    const timestamp = `${now.getFullYear()}/${String(now.getMonth() + 1).padStart(2, "0")}/${String(now.getDate()).padStart(2, "0")} ${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;

    const item = {
      id: "snap-" + Date.now(),
      questionId: q.id,
      questionTitle: q.summary,
      mode: q.mode,
      category: q.category,
      text: text,
      charCount: countEssayChars(text),
      memo: memoText || "手動一時保存",
      timestamp: timestamp
    };

    historyList.unshift(item);
    if (historyList.length > 50) historyList.pop();
    saveHistoryStorage();
    renderHistoryList();
  }

  function renderHistoryList() {
    el.historyList.innerHTML = "";
    if (historyList.length === 0) {
      const li = document.createElement("li");
      li.className = "history-sub";
      li.textContent = "一時保存された履歴はまだありません。";
      el.historyList.appendChild(li);
      return;
    }

    historyList.forEach((item) => {
      const li = document.createElement("li");
      li.className = "history-item";

      const info = document.createElement("div");
      info.className = "history-info";
      info.innerHTML = `
        <div class="history-title">[${item.category}] ${escapeHtml(item.memo)} (${item.charCount}字)</div>
        <div class="history-sub">${item.timestamp} ・ ${escapeHtml(item.questionTitle)}</div>
      `;

      const btns = document.createElement("div");
      btns.className = "history-btns";

      const restoreBtn = document.createElement("button");
      restoreBtn.type = "button";
      restoreBtn.className = "action-btn";
      restoreBtn.textContent = "復元";
      restoreBtn.addEventListener("click", () => {
        if (!confirm("現在の入力内容をこの履歴で上書きしますか？")) return;
        state.mode = item.mode;
        state.category = "ALL";
        el.categorySelect.value = "ALL";
        updateModeButtons();
        state.questionId = item.questionId;
        drafts[item.questionId] = item.text;
        saveDrafts();
        syncQuestionList(false);
        el.historyModal.classList.add("hidden");
      });

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "action-btn";
      delBtn.textContent = "削除";
      delBtn.addEventListener("click", () => {
        historyList = historyList.filter((h) => h.id !== item.id);
        saveHistoryStorage();
        renderHistoryList();
      });

      btns.appendChild(restoreBtn);
      btns.appendChild(delBtn);
      li.appendChild(info);
      li.appendChild(btns);
      el.historyList.appendChild(li);
    });
  }

  // テキスト出力生成
  function buildExportText() {
    const q = getCurrentQuestion();
    const essay = el.essayEditor.value;
    if (!el.chkIncludeHeader.checked) {
      return essay;
    }

    const now = new Date();
    const dateStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")} ${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
    const chars = countEssayChars(essay);
    const sheets = (chars / 600).toFixed(1);

    return [
      "========================================",
      "技術士第二次試験（建設部門）論文演習記録",
      `出力日時: ${dateStr}`,
      `区分: ${q.mode === "past" ? "過去問準拠" : "ミニ問題"} / 科目: ${q.category}`,
      `出典: ${q.source}`,
      `文字数: ${chars}字 / ${q.maxChars}字 (原稿用紙換算: 約${sheets}枚)`,
      "----------------------------------------",
      "【問題文】",
      q.fullText,
      "========================================",
      "",
      essay
    ].join("\n");
  }

  function updateExportPreview() {
    el.exportPreview.value = buildExportText();
    el.exportToast.textContent = "";
  }

  function downloadTextFile() {
    const q = getCurrentQuestion();
    const content = buildExportText();
    const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);

    const now = new Date();
    const ymd = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}${String(now.getDate()).padStart(2, "0")}`;
    const filename = `技術士建設_${q.category}_${ymd}.txt`;

    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    el.exportToast.textContent = `${filename} を出力しました。`;
  }

  function escapeHtml(str) {
    return str.replace(/[&<>"']/g, (m) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;"
    }[m]));
  }

  // イベントバインド
  function bindEvents() {
    el.btnModePast.addEventListener("click", () => {
      state.mode = "past";
      updateModeButtons();
      syncQuestionList(true);
    });

    el.btnModeMini.addEventListener("click", () => {
      state.mode = "mini";
      updateModeButtons();
      syncQuestionList(true);
    });

    el.categorySelect.addEventListener("change", () => {
      state.category = el.categorySelect.value;
      syncQuestionList(true);
    });

    el.btnNextQuestion.addEventListener("click", () => {
      const filtered = getFilteredQuestions();
      if (filtered.length <= 1) return;
      const idx = filtered.findIndex((q) => q.id === state.questionId);
      const nextIdx = (idx + 1) % filtered.length;
      state.questionId = filtered[nextIdx].id;
      el.questionPicker.value = state.questionId;
      renderCurrentQuestion();
      saveState();
    });

    el.questionPicker.addEventListener("change", () => {
      state.questionId = el.questionPicker.value;
      renderCurrentQuestion();
      saveState();
    });

    // 詳細パネル開閉
    function toggleDetail() {
      const isHidden = el.detailDrawer.classList.toggle("hidden");
      el.btnToggleDetail.textContent = isHidden ? "詳細▼" : "閉じる▲";
      el.btnToggleDetail.setAttribute("aria-expanded", String(!isHidden));
    }

    el.btnToggleDetail.addEventListener("click", toggleDetail);
    el.summaryRow.addEventListener("click", toggleDetail);

    // 骨子チップ挿入
    document.querySelectorAll(".chip-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const raw = btn.getAttribute("data-insert") || "";
        insertAtCursor(el.essayEditor, raw);
      });
    });

    // エディタ入力＆Bluetoothキーボードショートカット
    el.essayEditor.addEventListener("input", handleEditorInput);
    el.essayEditor.addEventListener("keydown", (e) => {
      // Tabキーで全角スペース字下げ
      if (e.key === "Tab") {
        e.preventDefault();
        insertAtCursor(el.essayEditor, "　");
      }
      // Cmd+S / Ctrl+S でスナップショット保存
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        saveDrafts();
        createSnapshot("ショートカット保存");
        el.autosaveStatus.textContent = "履歴保存完了";
      }
    });

    // 履歴モーダル
    el.btnSaveHistory.addEventListener("click", () => {
      renderHistoryList();
      el.historyModal.classList.remove("hidden");
    });

    el.closeHistoryModal.addEventListener("click", () => {
      el.historyModal.classList.add("hidden");
    });

    el.btnCreateSnapshot.addEventListener("click", () => {
      createSnapshot(el.snapshotMemoInput.value.trim());
      el.snapshotMemoInput.value = "";
    });

    // 出力モーダル
    el.btnExportModal.addEventListener("click", () => {
      updateExportPreview();
      el.exportModal.classList.remove("hidden");
    });

    el.closeExportModal.addEventListener("click", () => {
      el.exportModal.classList.add("hidden");
    });

    el.chkIncludeHeader.addEventListener("change", updateExportPreview);

    el.btnCopyText.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(el.exportPreview.value);
        el.exportToast.textContent = "クリップボードにコピーしました。";
      } catch (err) {
        el.exportPreview.select();
        document.execCommand("copy");
        el.exportToast.textContent = "コピーしました。";
      }
    });

    el.btnDownloadTxt.addEventListener("click", downloadTextFile);

    // モーダル背景クリックで閉じる
    [el.historyModal, el.exportModal].forEach((modal) => {
      modal.addEventListener("click", (e) => {
        if (e.target === modal) modal.classList.add("hidden");
      });
    });
  }

  init();
})();
