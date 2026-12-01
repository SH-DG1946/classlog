import { firebaseConfig } from "./firebase-config.js";
import { adsConfig } from "./ads-config.js";

const V = "https://www.gstatic.com/firebasejs/13.4.0";
const $ = (id) => document.getElementById(id);
const DEFAULT_SUBJECTS = ["국어", "수학", "영어", "한국사", "통합사회", "통합과학", "정보"];
const CUSTOM = "직접 입력";

let user = null, notes = [], unsubscribe = null;
let subjects = [...DEFAULT_SUBJECTS], draftList = [];
const MAX_SUBJECTS = 30;
let subject = "", step = 0, editing = null, msgTimer = 0, leaving = false;

function today() {
  const d = new Date();
  return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}
function toast(text) {
  const span = document.createElement("span");
  span.textContent = text;
  $("msg").replaceChildren(span);
  clearTimeout(msgTimer);
  msgTimer = setTimeout(() => $("msg").replaceChildren(), 3000);
}
function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}
function show(view) {
  for (const id of ["loading", "login", "app"]) $(id).hidden = id !== view;
  $("logout").hidden = view !== "app";
}

// ---------- 질문 흐름 ----------
function chosenSubject() {
  return subject === CUSTOM ? $("custom").value.trim() : subject;
}
function renderSubjects() {
  $("subjects").replaceChildren(...[...subjects, CUSTOM].map((name) => {
    const b = el("button", "", name);
    b.type = "button";
    b.setAttribute("aria-pressed", String(name === subject));
    b.onclick = () => {
      subject = name;
      $("custom").hidden = name !== CUSTOM;
      renderSubjects();
      saveDraft();
      if (name === CUSTOM) $("custom").focus();
      else if (!editing) goTo(1);
    };
    return b;
  }));
}
function goTo(n, focus = true) {
  step = n;
  // 수정할 때는 모든 질문을 한 화면에 보여 줍니다.
  document.querySelectorAll(".step").forEach((s) => (s.hidden = !editing && Number(s.dataset.step) !== n));
  $("progress").textContent = editing ? "기록 수정 중" : `질문 ${n + 1} / 4`;
  $("back").hidden = !!editing || n === 0;
  $("cancel").hidden = !editing;
  $("next").textContent = editing ? "수정 저장" : n === 3 ? "저장" : "다음";
  if (focus && !editing) {
    if (n === 1) $("content").focus();
    if (n === 2) $("question").focus();
  }
}
function suggestPeriod() {
  const used = notes.filter((n) => n.date === today()).map((n) => n.period).filter((p) => p > 0);
  $("period").value = String(used.length ? Math.min(Math.max(...used) + 1, 8) : 1);
}
function isBlank() {
  return !editing && !subject && !$("content").value && !$("question").value;
}

// 고른 과목이 목록에 없으면 직접 입력 칸으로 옮깁니다.
function keepSubject() {
  const typed = $("custom").value.trim();
  if (subject === CUSTOM && subjects.includes(typed)) subject = typed;
  else if (subject && subject !== CUSTOM && !subjects.includes(subject)) {
    $("custom").value = subject;
    subject = CUSTOM;
  }
  $("custom").hidden = subject !== CUSTOM;
  renderSubjects();
}

// ---------- 과목 설정 창 ----------
function renderSettings() {
  $("subjectList").replaceChildren(...draftList.map((name, i) => {
    const li = el("li");
    li.append(el("span", "", name));
    const button = (text, label, action, disabled) => {
      const b = el("button", "link", text);
      b.type = "button";
      b.disabled = disabled;
      b.setAttribute("aria-label", `${name} ${label}`);
      b.onclick = () => { action(); renderSettings(); };
      li.append(b);
    };
    const swap = (j) => ([draftList[i], draftList[j]] = [draftList[j], draftList[i]]);
    button("▲", "위로", () => swap(i - 1), i === 0);
    button("▼", "아래로", () => swap(i + 1), i === draftList.length - 1);
    button("삭제", "삭제", () => draftList.splice(i, 1), false);
    return li;
  }));
}
function addSubject() {
  const name = $("newSubject").value.trim();
  let error = "";
  if (!name) error = "과목 이름을 적어 주세요.";
  else if (name === CUSTOM || draftList.includes(name)) error = "이미 있거나 쓸 수 없는 이름이에요.";
  else if (draftList.length >= MAX_SUBJECTS) error = `과목은 ${MAX_SUBJECTS}개까지 만들 수 있어요.`;
  $("settingsError").textContent = error;
  if (error) return false;
  draftList.push(name);
  $("newSubject").value = "";
  renderSettings();
  return true;
}

// ---------- 임시 저장 (이 기기에만) ----------
const draftKey = () => `classlog-draft-${user.uid}`;
function saveDraft() {
  if (!user || editing) return;
  try {
    if (isBlank()) return localStorage.removeItem(draftKey());
    localStorage.setItem(draftKey(), JSON.stringify({
      date: $("date").value, period: $("period").value, subject, custom: $("custom").value,
      content: $("content").value, question: $("question").value, important: $("important").checked, step,
    }));
  } catch {}
}
function fill(v) {
  $("date").value = v.date;
  $("period").value = String(v.period);
  subject = v.subject;
  $("custom").value = v.custom || "";
  $("custom").hidden = subject !== CUSTOM;
  $("content").value = v.content;
  $("question").value = v.question;
  $("important").checked = v.important;
}
function resetForm() {
  editing = null;
  fill({ date: today(), period: 1, subject: "", content: "", question: "", important: false });
  suggestPeriod();
  renderSubjects();
  goTo(0, false);
}
function restoreDraft() {
  resetForm();
  try {
    const d = JSON.parse(localStorage.getItem(draftKey()));
    if (!d) return;
    fill(d);
    keepSubject();
    goTo(d.step || 0, false);
  } catch {}
}

// ---------- 광고 ----------
// 기록 목록 안에 한 번만 보여 줍니다. 질문·로그인·설정 화면에는 넣지 않습니다.
const AD_AFTER = 3;
let adBox = null;
function getAd() {
  if (!adsConfig.client || !adsConfig.slot) return null;
  if (adBox) return adBox;
  adBox = el("aside", "card ad");
  adBox.setAttribute("aria-label", "광고");
  const ins = el("ins", "adsbygoogle");
  ins.style.display = "block";
  Object.assign(ins.dataset, { adClient: adsConfig.client, adSlot: adsConfig.slot, adFormat: "auto", fullWidthResponsive: "true" });
  adBox.append(el("p", "small", "광고"), ins);
  const script = document.createElement("script");
  script.async = true;
  script.crossOrigin = "anonymous";
  script.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${encodeURIComponent(adsConfig.client)}`;
  script.onerror = () => adBox.remove();
  document.head.append(script);
  return adBox;
}
// 검색할 때마다 광고를 새로 부르지 않도록, 한 번 만든 상자는 목록을 다시 그려도 그대로 둡니다.
function drawList(items, withAd) {
  const list = $("list");
  const ad = withAd ? getAd() : adBox;
  if (!ad) return list.replaceChildren(...items);
  if (ad.parentNode !== list) list.replaceChildren(ad);
  for (const child of [...list.children]) if (child !== ad) child.remove();
  // 광고 상자는 옮기지 않고(옮기면 광고가 다시 로드됨) 앞뒤에 기록을 끼워 넣습니다.
  ad.before(...items.slice(0, AD_AFTER + 1));
  ad.after(...items.slice(AD_AFTER + 1));
  ad.hidden = !withAd;
  if (withAd && !ad.dataset.loaded) {
    ad.dataset.loaded = "1";
    (window.adsbygoogle = window.adsbygoogle || []).push({});
  }
}

// ---------- 찾아보기 ----------
function renderFilterSubjects() {
  const current = $("filterSubject").value;
  const names = [...new Set(notes.map((n) => n.subject))].sort((a, b) => a.localeCompare(b, "ko"));
  if (current && !names.includes(current)) names.push(current);
  $("filterSubject").replaceChildren(new Option("모든 과목", ""), ...names.map((n) => new Option(n, n)));
  $("filterSubject").value = current;
}
function renderList(api) {
  const words = $("search").value.toLowerCase().split(/\s+/).filter(Boolean);
  const found = notes.filter((n) => {
    const text = `${n.subject} ${n.content} ${n.question}`.toLowerCase();
    return words.every((w) => text.includes(w))
      && (!$("filterSubject").value || n.subject === $("filterSubject").value)
      && (!$("filterDate").value || n.date === $("filterDate").value)
      && (!$("onlyImportant").checked || n.important)
      && (!$("onlyQuestion").checked || n.question);
  }).sort((a, b) => b.date.localeCompare(a.date) || b.period - a.period || b.createdAt - a.createdAt);

  const out = [];
  let day = "";
  for (const n of found) {
    if (n.date !== day) {
      day = n.date;
      const label = new Date(`${day}T00:00:00`).toLocaleDateString("ko-KR", { year: "numeric", month: "long", day: "numeric", weekday: "short" });
      out.push(el("p", "day", label));
    }
    const card = el("article", "card");
    const head = el("div", "row");
    head.append(el("span", "tag", n.subject), el("span", "small grow", `${n.period ? `${n.period}교시` : "기타"}${n.important ? " · ★ 중요" : ""}`));
    const edit = el("button", "link", "수정");
    edit.onclick = () => {
      saveDraft();
      editing = n.id;
      const known = subjects.includes(n.subject);
      fill({ ...n, subject: known ? n.subject : CUSTOM, custom: known ? "" : n.subject });
      renderSubjects();
      goTo(0, false);
      $("form").scrollIntoView({ behavior: "smooth" });
    };
    const del = el("button", "link", "삭제");
    del.onclick = () => {
      if (!confirm("이 기록을 삭제할까요? 되돌릴 수 없어요.")) return;
      if (editing === n.id) restoreDraft();
      api.remove(n.id).catch(() => toast("삭제하지 못했어요."));
    };
    head.append(edit, del);
    card.append(head, el("p", "body", n.content));
    if (n.question) card.append(el("p", "body q", `헷갈린 것: ${n.question}`));
    out.push(card);
  }
  if (!found.length) out.push(el("p", "day", notes.length ? "조건에 맞는 기록이 없어요." : "아직 기록이 없어요. 첫 질문에 답해 보세요."));
  // 기록이 3개 이상일 때만 광고를 보여 줍니다. out에는 날짜 제목도 포함됩니다.
  drawList(out, found.length >= AD_AFTER);
  $("status").dataset.count = `${found.length}개 / 전체 ${notes.length}개`;
  $("status").textContent = $("status").dataset.count;
}

// ---------- 시작 ----------
async function start() {
  if (Object.values(firebaseConfig).some((v) => v.startsWith("여기에"))) {
    $("loading").textContent = "firebase-config.js에 Firebase 설정값을 먼저 넣어 주세요. (README.md 참고)";
    return;
  }
  const [appMod, authMod, db_] = await Promise.all([
    import(`${V}/firebase-app.js`), import(`${V}/firebase-auth.js`), import(`${V}/firebase-firestore.js`),
  ]);
  const app = appMod.initializeApp(firebaseConfig);
  const auth = authMod.getAuth(app);
  // 인터넷이 잠깐 끊겨도 기록할 수 있게 기기에 캐시합니다.
  const db = db_.initializeFirestore(app, {
    localCache: db_.persistentLocalCache({ tabManager: db_.persistentMultipleTabManager() }),
  });
  const col = () => db_.collection(db, "users", user.uid, "notes");
  const settingsRef = () => db_.doc(db, "users", user.uid, "settings", "subjects");
  const api = {
    add: (data) => db_.addDoc(col(), data),
    update: (id, data) => db_.updateDoc(db_.doc(col(), id), data),
    remove: (id) => db_.deleteDoc(db_.doc(col(), id)),
    saveSubjects: (list) => db_.setDoc(settingsRef(), { list }),
  };

  $("google").onclick = async () => {
    $("loginError").textContent = "";
    try {
      await authMod.signInWithPopup(auth, new authMod.GoogleAuthProvider());
    } catch (e) {
      $("loginError").textContent = `로그인하지 못했어요 (${e.code || e.message}). 팝업 차단을 확인해 주세요. 학교 계정은 관리자 설정으로 막힐 수 있어요.`;
    }
  };

  $("logout").onclick = async () => {
    if (!confirm("로그아웃하면 이 기기의 임시 저장 내용이 지워져요. 로그아웃할까요?")) return;
    const synced = await Promise.race([
      db_.waitForPendingWrites(db).then(() => true),
      new Promise((r) => setTimeout(() => r(false), 4000)),
    ]);
    if (!synced && !confirm("아직 서버에 올라가지 않은 기록이 있어요. 지금 로그아웃하면 사라질 수 있어요. 계속할까요?")) return;
    leaving = true;
    try { localStorage.removeItem(draftKey()); } catch {}
    unsubscribe?.();
    await authMod.signOut(auth);
    // 함께 쓰는 기기에 기록이 남지 않도록 캐시를 지웁니다.
    try { await db_.terminate(db); await db_.clearIndexedDbPersistence(db); } catch {}
    location.reload();
  };

  $("form").onsubmit = (e) => {
    e.preventDefault();
    const name = chosenSubject();
    const content = $("content").value.trim();
    if ((editing || step === 0) && !name) { goTo(0); return toast("과목을 골라 주세요."); }
    if ((editing || step === 1) && !content) { goTo(1); return toast("배운 내용을 적어 주세요."); }
    if (!editing && step < 3) { goTo(step + 1); return saveDraft(); }
    if (!name) { goTo(0); return toast("과목을 골라 주세요."); }
    if (!content) { goTo(1); return toast("배운 내용을 적어 주세요."); }

    const data = {
      date: $("date").value || today(), period: Number($("period").value), subject: name,
      content, question: $("question").value.trim(), important: $("important").checked,
    };
    const id = editing;
    const backup = { ...data, subject: CUSTOM, custom: name };
    // 오프라인에서는 서버 응답이 늦게 오므로 기다리지 않습니다.
    const job = id ? api.update(id, data) : api.add({ ...data, createdAt: Date.now() });
    job.catch(() => {
      if (!id) { fill(backup); renderSubjects(); goTo(1, false); saveDraft(); }
      alert(`저장하지 못했어요. Firestore 보안 규칙을 확인해 주세요.\n\n${data.content}`);
    });
    try { if (!id) localStorage.removeItem(draftKey()); } catch {}
    if (id) restoreDraft(); else resetForm();
    toast(navigator.onLine ? "저장했어요!" : "저장했어요. 인터넷이 연결되면 올라가요.");
  };

  $("openSettings").onclick = () => {
    draftList = [...subjects];
    $("newSubject").value = $("settingsError").textContent = "";
    renderSettings();
    $("settings").showModal();
  };
  $("addForm").onsubmit = (e) => { e.preventDefault(); addSubject(); };
  $("defaults").onclick = () => { draftList = [...DEFAULT_SUBJECTS]; renderSettings(); };
  $("closeSettings").onclick = () => $("settings").close();
  $("saveSettings").onclick = () => {
    // 입력만 하고 '추가'를 누르지 않은 이름도 함께 저장합니다.
    if ($("newSubject").value.trim() && !addSubject()) return;
    const before = subjects;
    subjects = [...draftList];
    keepSubject();
    saveDraft();
    $("settings").close();
    api.saveSubjects(subjects).then(() => {}, () => {
      subjects = before;
      keepSubject();
      alert("과목 목록을 저장하지 못했어요. Firestore 보안 규칙을 확인해 주세요.");
    });
    toast("과목 목록을 바꿨어요.");
  };

  $("back").onclick = () => { goTo(step - 1); saveDraft(); };
  $("cancel").onclick = restoreDraft;
  $("form").addEventListener("input", saveDraft);
  $("form").addEventListener("keydown", (e) => {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && !e.isComposing) {
      e.preventDefault();
      $("form").requestSubmit();
    }
  });
  for (const id of ["search", "filterSubject", "filterDate", "onlyImportant", "onlyQuestion"]) {
    $(id).addEventListener("input", () => renderList(api));
  }
  $("reset").onclick = () => {
    $("search").value = $("filterSubject").value = $("filterDate").value = "";
    $("onlyImportant").checked = $("onlyQuestion").checked = false;
    renderList(api);
  };
  // 다음 날 다시 열면 빈 질문의 날짜를 오늘로 바꿉니다.
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && user && isBlank() && $("date").value !== today()) resetForm();
  });

  authMod.onAuthStateChanged(auth, (u) => {
    if (leaving) return;
    unsubscribe?.();
    user = u;
    notes = [];
    $("list").replaceChildren();
    adBox = null;
    subjects = [...DEFAULT_SUBJECTS];
    $("openSettings").disabled = true;
    if ($("settings").open) $("settings").close();
    if (!u) return show("login");
    show("app");
    restoreDraft();
    renderList(api);
    let first = true;
    const stopNotes = db_.onSnapshot(col(), { includeMetadataChanges: true }, (snap) => {
      notes = snap.docs.map((d) => ({ ...d.data(), id: d.id }));
      if (first && notes.length) { first = false; if (isBlank()) suggestPeriod(); }
      renderSubjects();
      renderFilterSubjects();
      renderList(api);
      if (snap.metadata.hasPendingWrites) $("status").textContent += " · 서버에 올리는 중";
    }, () => toast("기록을 불러오지 못했어요. 보안 규칙을 확인해 주세요."));
    const stopSettings = db_.onSnapshot(settingsRef(), { includeMetadataChanges: true }, (snap) => {
      // 서버 목록을 확인하기 전에는 기본값으로 덮어쓰지 않도록 설정을 잠급니다.
      if (!snap.exists() && snap.metadata.fromCache) return;
      subjects = snap.exists() ? snap.data().list : [...DEFAULT_SUBJECTS];
      $("openSettings").disabled = false;
      keepSubject();
    }, () => toast("과목 목록을 불러오지 못했어요. 보안 규칙을 확인해 주세요."));
    unsubscribe = () => { stopNotes(); stopSettings(); };
  });
}

start().catch(() => { $("loading").textContent = "불러오지 못했어요. 인터넷 연결을 확인하고 새로고침해 주세요."; });
