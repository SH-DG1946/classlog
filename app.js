import { firebaseConfig } from "./firebase-config.js";
import { adsConfig } from "./ads-config.js";

const V = "https://www.gstatic.com/firebasejs/13.4.0";
const $ = (id) => document.getElementById(id);
const DEFAULT_SUBJECTS = ["국어", "수학", "영어", "한국사", "통합사회", "통합과학", "정보"];
const CUSTOM = "직접 입력";
const MAX_SUBJECTS = 30;
const FIELDS = ["content", "question", "exam"];
// 앞에서 적은 글과 목록에 붙는 문장
const SAID = ["오늘은 이런 걸 배웠어요", "이 부분이 헷갈렸어요", "시험에는 이게 중요할 것 같아요"];
const COLORS = {
  국어: "#9C2B50", 수학: "#2A4BA8", 영어: "#17684A", 한국사: "#85500A",
  통합사회: "#5F339E", 통합과학: "#0E6270", 정보: "#434B5E",
};
// 입력칸에 흐리게 보이는 예시 글 (배운 것, 헷갈린 것, 시험에 중요한 것)
const EXAMPLES = {
  국어: ["화자의 정서는 시어와 어조를 보면 알 수 있다.", "화자와 시인이 어떻게 다른지 헷갈렸다.", "선생님이 표현법의 효과를 강조하셨다."],
  수학: ["이차함수의 최댓값은 꼭짓점과 구간 양 끝값을 비교해서 찾는다.", "꼭짓점이 구간 밖에 있을 때가 헷갈렸다.", "구간이 있는 최대·최소 문제는 꼭 나온다고 하셨다."],
  영어: ["관계대명사 what은 선행사를 포함한다.", "what과 that을 언제 쓰는지 헷갈렸다.", "what이 들어간 어법 문제가 자주 나온다고 하셨다."],
  한국사: ["3·1 운동 이후 대한민국 임시 정부가 세워졌다.", "사건이 일어난 순서가 헷갈렸다.", "임시 정부의 활동은 시험에 낸다고 하셨다."],
  통합사회: ["기후 변화에 대응하려면 개인과 국가의 노력이 모두 필요하다.", "국제 협약마다 무엇이 다른지 헷갈렸다.", "파리 협정의 특징을 정리해 두라고 하셨다."],
  통합과학: ["산화는 전자를 잃는 것, 환원은 전자를 얻는 것이다.", "어느 물질이 산화되는지 찾기가 헷갈렸다.", "산화·환원 반응식 문제가 중요하다고 하셨다."],
  정보: ["반복문을 쓰면 같은 코드를 여러 번 적지 않아도 된다.", "for문과 while문을 언제 쓰는지 헷갈렸다.", "반복 횟수를 구하는 문제가 중요하다고 하셨다."],
};
const OTHER_EXAMPLES = ["새로 배운 개념과 그 뜻을 한두 줄로 정리했다.", "비슷한 두 개념의 차이가 헷갈렸다.", "선생님이 두 번 강조한 부분이 중요해 보인다."];

let user = null, notes = [], loaded = false, unsubscribe = null;
let subjects = [...DEFAULT_SUBJECTS], draftList = [], filterSubject = "";
let subject = "", period = 1, step = 1, editing = null, view = "login", msgTimer = 0, leaving = false;
let api = null, dateSet = false, periodSet = false;

function today() {
  const d = new Date();
  return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}
function toast(text) {
  const span = document.createElement("span");
  span.textContent = text;
  $("msg").replaceChildren(span);
  clearTimeout(msgTimer);
  msgTimer = setTimeout(() => $("msg").replaceChildren(), 2600);
}
function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}
function button(text, className, action) {
  const b = el("button", className, text);
  b.type = "button";
  b.onclick = action;
  return b;
}
const colorOf = (name) => {
  if (COLORS[name]) return COLORS[name];
  const list = Object.values(COLORS);
  return list[[...name].reduce((sum, ch) => sum + ch.codePointAt(0), 0) % list.length];
};
function loading(text) {
  $("loading").hidden = !text;
  if (text) $("loadingText").textContent = text;
}

// ---------- 화면 전환 ----------
// 지금 화면의 복사본(ghost)과 새 화면을 함께 움직입니다. 브라우저 종류와 상관없이 동작합니다.
const wide = matchMedia("(min-width: 900px)");
const calm = matchMedia("(prefers-reduced-motion: reduce)");
const MOTION_KEY = "classlog-motion";
let forceSlide = false, finishMove = null;
try { forceSlide = localStorage.getItem(MOTION_KEY) === "slide"; } catch {}

function copyOf(node) {
  const ghost = node.cloneNode(true);
  // 광고는 복사하면 한 번 더 불러오게 되므로 같은 높이의 빈 칸만 남깁니다.
  const heights = [...node.querySelectorAll(".ad")].map((ad) => ad.offsetHeight);
  ghost.querySelectorAll(".ad").forEach((ad, i) => { ad.replaceChildren(); ad.style.height = `${heights[i]}px`; ad.style.minHeight = "0"; });
  ghost.querySelectorAll("iframe, script").forEach((n) => n.remove());
  return ghost;
}
// dir: "forward"는 새 화면이 오른쪽에서 들어오고, "back"은 지금 화면이 오른쪽으로 나갑니다.
function transition(dir, update, target = $("screens")) {
  finishMove?.();
  if (!target.animate || document.hidden) return update();
  const from = target.getBoundingClientRect();
  if (!from.width) return update();
  const ghost = copyOf(target);
  update();

  const top = Math.max(from.top, 0);
  const layer = el("div", "ghost");
  layer.inert = true;
  layer.setAttribute("aria-hidden", "true");
  Object.assign(layer.style, { left: `${from.left}px`, width: `${from.width}px`, top: `${top}px` });
  Object.assign(ghost.style, { position: "absolute", left: "0", top: `${from.top - top}px`, width: `${from.width}px`, maxWidth: "none", margin: "0" });
  layer.append(ghost);
  document.body.append(layer);

  const forward = dir === "forward";
  // 넓은 화면(PC)에서는 항상 부드럽게 겹쳐 바꾸고, 밀기 효과는 휴대폰에서만 씁니다.
  const slide = !wide.matches && (forceSlide || !calm.matches);
  layer.style.zIndex = forward || !slide ? "1" : "3";
  // 새 화면이 위에 올 때는 이전 화면이 아래로 비치지 않도록 높이를 맞춥니다.
  Object.assign(target.style, { position: "relative", zIndex: "2", pointerEvents: "none", minHeight: forward && slide ? `${from.height}px` : "" });

  const rest = { transform: "translateX(0)", clipPath: "inset(0 0 0 -40px)", opacity: 1 };
  const right = { transform: "translateX(100%)", clipPath: "inset(0 100% 0 -40px)", opacity: 1 };
  const behind = { transform: "translateX(-28%)", clipPath: "inset(0 0 0 28%)", opacity: 0.35 };
  const shadow = "-14px 0 32px rgba(20,16,60,.16)";
  const options = { duration: slide ? 420 : 260, easing: slide ? "cubic-bezier(.32,.72,0,1)" : "ease", fill: "both" };
  let moves;
  if (!slide) {
    // 기기에서 '동작 줄이기'를 켠 경우에는 밀지 않고 부드럽게 겹쳐 바꿉니다.
    moves = [ghost.animate([{ opacity: 1 }, { opacity: 0 }], options), target.animate([{ opacity: 0 }, { opacity: 1 }], options)];
  } else if (forward) {
    moves = [
      ghost.animate([{ transform: rest.transform, opacity: 1 }, { transform: behind.transform, opacity: behind.opacity }], options),
      target.animate([{ ...right, boxShadow: shadow }, { ...rest, boxShadow: shadow }], options),
    ];
  } else {
    moves = [
      ghost.animate([{ transform: rest.transform, boxShadow: shadow }, { transform: right.transform, boxShadow: shadow }], options),
      target.animate([behind, rest], options),
    ];
  }
  const done = () => {
    if (finishMove !== done) return;
    finishMove = null;
    moves.forEach((m) => m.cancel());
    layer.remove();
    Object.assign(target.style, { position: "", zIndex: "", pointerEvents: "", minHeight: "" });
  };
  finishMove = done;
  Promise.all(moves.map((m) => m.finished)).then(done, () => {});
}
function setView(name) {
  view = name;
  for (const id of ["login", "record", "browse", "settingsScreen"]) $(id).hidden = id !== name;
  $("top").hidden = name === "login";
  // 설정과 수정 화면은 한 단계 들어간 화면이라 아래 탭을 감춥니다.
  const pushed = name === "login" || name === "settingsScreen" || (name === "record" && !!editing);
  $("tabs").hidden = pushed;
  document.body.classList.toggle("pushed", pushed);
  $("tabRecord").toggleAttribute("aria-current", false);
  $("tabBrowse").toggleAttribute("aria-current", false);
  $(name === "browse" ? "tabBrowse" : "tabRecord").setAttribute("aria-current", "page");
}
function go(name, dir, before) {
  transition(dir, () => { before?.(); setView(name); window.scrollTo(0, 0); });
}

// ---------- 질문 흐름 ----------
function chosenSubject() {
  return subject === CUSTOM ? $("custom").value.trim() : subject;
}
function setExamples() {
  const examples = EXAMPLES[chosenSubject()] || OTHER_EXAMPLES;
  FIELDS.forEach((id, i) => ($(id).placeholder = `예) ${examples[i]}`));
}
function renderPeriods() {
  $("periods").replaceChildren(...[1, 2, 3, 4, 5, 6, 7, 8, 0].map((n) => {
    const b = button(n ? `${n}교시` : "기타", "", () => { period = n; periodSet = true; renderPeriods(); renderHistory(); saveDraft(); });
    b.setAttribute("aria-pressed", String(n === period));
    return b;
  }));
}
function renderSubjects() {
  $("subjects").replaceChildren(...[...subjects, CUSTOM].map((name) => {
    const b = button(name, "", () => {
      subject = name;
      $("custom").hidden = name !== CUSTOM;
      renderSubjects();
      renderHistory();
      saveDraft();
      if (name === CUSTOM) $("custom").focus();
    });
    if (name !== CUSTOM) b.style.setProperty("--c", colorOf(name));
    b.setAttribute("aria-pressed", String(name === subject));
    return b;
  }));
  setExamples();
}
function renderHistory() {
  if (editing || step === 1) return $("history").replaceChildren();
  const [, month, day] = ($("date").value || today()).split("-").map(Number);
  const meta = el("div", "meta");
  const change = button("수정", "link", () => goTo(1, "back"));
  change.setAttribute("aria-label", "교시와 과목 수정");
  meta.append(el("span", "", `${month}월 ${day}일 · ${period ? `${period}교시` : "기타"} · ${chosenSubject()}`), change);
  const past = FIELDS.slice(0, step - 1).map((id, i) => {
    const box = el("div", "past");
    const text = el("div");
    text.append(el("small", "", SAID[i]), el("p", "", $(id).value.trim() || "(적지 않았어요)"));
    const fix = button("수정", "link", () => goTo(i + 1, "back"));
    fix.setAttribute("aria-label", `'${SAID[i]}' 수정`);
    box.append(text, fix);
    return box;
  });
  $("history").replaceChildren(meta, ...past);
}
function renderStep() {
  $("form").dataset.step = editing ? "edit" : String(step);
  // 수정할 때는 모든 질문을 한 화면에 보여 줍니다.
  $("form").querySelectorAll(".step").forEach((s) => (s.hidden = !editing && Number(s.dataset.step) !== step));
  $("form").querySelectorAll(".progress i").forEach((dot, i) => dot.classList.toggle("on", !!editing || i < step));
  $("progress").textContent = editing ? "기록 수정 중" : `${step} / 3`;
  $("back").hidden = !!editing || step === 1;
  $("cancel").hidden = !editing;
  $("next").textContent = editing ? "수정 저장" : step === 3 ? "저장하기" : "다음";
  $("recordAd").hidden = !!editing || step !== 3 || !$("recordAd").childElementCount;
  renderHistory();
}
function goTo(n, dir) {
  step = n;
  if (!dir) return renderStep();
  // 넓은 화면에서는 교시·과목 칸은 그대로 두고 질문 칸만 넘깁니다.
  transition(dir, () => {
    renderStep();
    if (wide.matches) $(FIELDS[step - 1]).focus({ preventScroll: true });
    else window.scrollTo(0, 0);
  }, wide.matches ? $("pane") : $("screens"));
}
// 시간표 (시작·끝 시각, 분 단위). 수업 중이면 그 교시, 쉬는 시간이면 방금 끝난 교시입니다.
const TIMETABLE = [[520, 570], [580, 630], [640, 690], [700, 750], [810, 860], [870, 920], [940, 990], [1000, 1050]];
function periodNow(date = new Date()) {
  const m = date.getHours() * 60 + date.getMinutes();
  let found = 1;
  TIMETABLE.forEach(([start], i) => { if (m >= start) found = i + 1; });
  return found;
}
// 날짜와 교시를 직접 바꾸지 않았다면 지금 시각에 맞춥니다. 과목은 건드리지 않습니다.
function suggestPeriod() {
  period = periodNow();
  renderPeriods();
}
function syncNow() {
  if (!dateSet) $("date").value = today();
  if (!periodSet) suggestPeriod();
  renderHistory();
}
function isBlank() {
  return !editing && !subject && FIELDS.every((id) => !$(id).value);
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
  renderHistory();
}

// ---------- 과목 설정 ----------
function renderSettings() {
  $("subjectList").replaceChildren(...draftList.map((name, i) => {
    const li = el("li");
    li.append(el("span", "", name));
    const add = (text, label, action, disabled) => {
      const b = button(text, "", () => { action(); renderSettings(); });
      b.disabled = disabled;
      b.setAttribute("aria-label", `${name} ${label}`);
      li.append(b);
    };
    const swap = (j) => ([draftList[i], draftList[j]] = [draftList[j], draftList[i]]);
    add("▲", "위로", () => swap(i - 1), i === 0);
    add("▼", "아래로", () => swap(i + 1), i === draftList.length - 1);
    add("삭제", "삭제", () => draftList.splice(i, 1), false);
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
      date: $("date").value, period, subject, custom: $("custom").value,
      content: $("content").value, question: $("question").value, exam: $("exam").value, step, dateSet, periodSet,
    }));
  } catch {}
}
function fill(v) {
  $("date").value = v.date;
  period = Number(v.period);
  subject = v.subject;
  $("custom").value = v.custom || "";
  $("custom").hidden = subject !== CUSTOM;
  for (const id of FIELDS) $(id).value = v[id] || "";
  renderPeriods();
  renderSubjects();
}
function resetForm() {
  editing = null;
  dateSet = periodSet = false;
  step = 1;
  fill({ date: today(), period: 1, subject: "" });
  suggestPeriod();
  renderStep();
}
function restoreDraft() {
  resetForm();
  try {
    const d = JSON.parse(localStorage.getItem(draftKey()));
    if (!d) return;
    fill(d);
    dateSet = !!d.dateSet;
    periodSet = !!d.periodSet;
    syncNow();
    keepSubject();
    goTo(d.content ? Math.min(Math.max(Number(d.step) || 1, 1), 3) : 1);
  } catch {}
}
function startEdit(note) {
  saveDraft();
  go("record", "forward", () => {
    editing = note;
    step = 1;
    const known = subjects.includes(note.subject);
    fill({ ...note, subject: known ? note.subject : CUSTOM, custom: known ? "" : note.subject });
    renderStep();
  });
}
function endEdit() {
  go("browse", "back", restoreDraft);
}

// ---------- 광고 ----------
// ads-config.js에 값이 있을 때만 만듭니다. 광고는 화면에 가까워졌을 때 불러오고, 만든 상자는 옮기지 않습니다.
const AD_EVERY = 3;
let browseAds = [], adScript = null, adsBroken = false;
const adsOn = (slot) => !adsBroken && !!adsConfig.client && !!slot;
function loadAdScript() {
  if (adScript || !adsConfig.client) return;
  adScript = document.createElement("script");
  adScript.async = true;
  adScript.crossOrigin = "anonymous";
  adScript.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${encodeURIComponent(adsConfig.client)}`;
  adScript.onerror = () => {
    adsBroken = true;
    document.querySelectorAll(".ad").forEach((a) => a.remove());
    $("recordAd").hidden = true;
  };
  document.head.append(adScript);
}
const adWatch = new IntersectionObserver((entries) => {
  for (const { isIntersecting, target } of entries) {
    if (!isIntersecting || !target.offsetWidth) continue;
    adWatch.unobserve(target);
    const ins = el("ins", "adsbygoogle");
    ins.style.display = "block";
    Object.assign(ins.dataset, { adClient: adsConfig.client, adSlot: target.dataset.slot, adFormat: "auto", fullWidthResponsive: "true" });
    target.append(ins);
    try { (window.adsbygoogle = window.adsbygoogle || []).push({}); } catch {}
  }
}, { rootMargin: "100px" });
function makeAd(slot) {
  const box = el("aside", "ad");
  box.setAttribute("aria-label", "광고");
  box.dataset.slot = slot;
  box.append(el("p", "", "광고"));
  return box;
}
function setupAds() {
  browseAds = [];
  $("recordAd").replaceChildren();
  loadAdScript();
  if (adsOn(adsConfig.recordSlot)) {
    const box = makeAd(adsConfig.recordSlot);
    $("recordAd").append(box);
    adWatch.observe(box);
  }
}
// parts[i] 뒤에 i번째 광고가 들어갑니다. 기록이 많아질수록 광고도 늘어납니다.
function drawList(parts, count) {
  const list = $("list");
  for (const child of [...list.children]) if (!browseAds.includes(child)) child.remove();
  while (browseAds.length < count) browseAds.push(makeAd(adsConfig.slot));
  browseAds.forEach((ad, i) => {
    if (i < count && ad.parentNode !== list) { list.append(ad); adWatch.observe(ad); }
    ad.hidden = i >= count;
  });
  for (let i = 0; i < count; i++) browseAds[i].before(...parts[i]);
  list.append(...parts.slice(count).flat());
}

// ---------- 찾아보기 ----------
function renderFilterSubjects() {
  const names = [...new Set(notes.map((n) => n.subject))].sort((a, b) => a.localeCompare(b, "ko"));
  if (filterSubject && !names.includes(filterSubject)) names.push(filterSubject);
  $("filterSubject").replaceChildren(...["", ...names].map((name) => {
    const b = button(name || "전체", "", () => { filterSubject = name; renderFilterSubjects(); renderList(); });
    b.setAttribute("aria-pressed", String(name === filterSubject));
    return b;
  }));
}
function renderCard(n) {
  const card = el("article", "card");
  const head = el("div", "cardhead");
  const tag = el("span", "tag", n.subject);
  tag.style.setProperty("--c", colorOf(n.subject));
  const edit = button("수정", "link", () => startEdit(n));
  const del = button("삭제", "link", () => {
    if (!confirm("이 기록을 삭제할까요? 되돌릴 수 없어요.")) return;
    api.remove(n.id).catch(() => toast("삭제하지 못했어요."));
  });
  head.append(tag, el("span", "when", n.period ? `${n.period}교시` : "기타"), edit, del);
  card.append(head, el("p", "body", n.content));
  // 예전에 '중요'만 체크한 기록은 글 대신 안내 문장을 보여 줍니다.
  const exam = n.exam || (n.important ? "시험에 중요하다고 표시해 둔 기록이에요." : "");
  for (const [text, kind, i] of [[n.question, "q", 1], [exam, "exam", 2]]) {
    if (!text) continue;
    const box = el("div", `note ${kind}`);
    box.append(el("b", "", SAID[i]), document.createTextNode(text));
    card.append(box);
  }
  return card;
}
function renderList() {
  if (!loaded) {
    const wait = el("div", "wait");
    wait.append(el("div", "spinner"), el("span", "", "기록을 불러오는 중…"));
    $("status").textContent = "";
    return drawList([[wait]], 0);
  }
  const words = $("search").value.toLowerCase().split(/\s+/).filter(Boolean);
  const found = notes.filter((n) => {
    const text = `${n.subject} ${n.content} ${n.question} ${n.exam || ""}`.toLowerCase();
    return words.every((w) => text.includes(w))
      && (!filterSubject || n.subject === filterSubject)
      && (!$("filterDate").value || n.date === $("filterDate").value)
      && (!$("onlyImportant").checked || n.important || n.exam)
      && (!$("onlyQuestion").checked || n.question);
  }).sort((a, b) => b.date.localeCompare(a.date) || b.period - a.period || b.createdAt - a.createdAt);

  const parts = [[]];
  let day = "";
  found.forEach((n, i) => {
    if (n.date !== day) {
      day = n.date;
      const label = new Date(`${day}T00:00:00`).toLocaleDateString("ko-KR", { year: "numeric", month: "long", day: "numeric", weekday: "short" });
      parts.at(-1).push(el("p", "day", label));
    }
    parts.at(-1).push(renderCard(n));
    if ((i + 1) % AD_EVERY === 0) parts.push([]);
  });
  if (!found.length) parts[0].push(el("p", "empty", notes.length ? "조건에 맞는 기록이 없어요." : "아직 기록이 없어요. 첫 기록을 남겨 보세요."));
  drawList(parts, adsOn(adsConfig.slot) ? parts.length - 1 : 0);
  $("status").textContent = `${found.length}개 / 전체 ${notes.length}개`;
}

// ---------- 시작 ----------
async function start() {
  if (Object.values(firebaseConfig).some((v) => v.startsWith("여기에"))) {
    loading("firebase-config.js에 Firebase 설정값을 먼저 넣어 주세요. (README.md 참고)");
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
  api = {
    add: (data) => db_.addDoc(col(), data),
    update: (id, data) => db_.updateDoc(db_.doc(col(), id), data),
    remove: (id) => db_.deleteDoc(db_.doc(col(), id)),
    saveSubjects: (list) => db_.setDoc(settingsRef(), { list }),
  };

  const googleLabel = (busy) => {
    const parts = [el("span", "", busy ? "로그인 창을 확인해 주세요" : "Google 계정으로 로그인")];
    if (busy) parts.unshift(el("i", "spinner"));
    $("google").replaceChildren(...parts);
  };
  let attempt = 0;
  $("google").onclick = async () => {
    const mine = ++attempt;
    $("loginError").textContent = "";
    googleLabel(true);
    try {
      await authMod.signInWithPopup(auth, new authMod.GoogleAuthProvider());
    } catch (e) {
      if (mine !== attempt) return;
      $("loginError").textContent = `로그인하지 못했어요 (${e.code || e.message}). 팝업 차단을 확인해 주세요. 학교 계정은 관리자 설정으로 막힐 수 있어요.`;
    }
    if (mine === attempt) googleLabel(false);
  };

  $("logout").onclick = async () => {
    if (!confirm("로그아웃하면 이 기기의 임시 저장 내용이 지워져요. 로그아웃할까요?")) return;
    loading("로그아웃하는 중…");
    const synced = await Promise.race([
      db_.waitForPendingWrites(db).then(() => true),
      new Promise((r) => setTimeout(() => r(false), 4000)),
    ]);
    if (!synced && !confirm("아직 서버에 올라가지 않은 기록이 있어요. 지금 로그아웃하면 사라질 수 있어요. 계속할까요?")) return loading("");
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
    const missing = !name ? "과목을 골라 주세요." : !content ? "배운 내용을 적어 주세요." : "";
    if (missing) {
      if (!editing && step !== 1) goTo(1, "back");
      return toast(missing);
    }
    if (!editing && step < 3) { goTo(step + 1, "forward"); return saveDraft(); }

    const exam = $("exam").value.trim();
    const old = editing;
    const data = {
      date: $("date").value || today(), period, subject: name,
      content, question: $("question").value.trim(),
      // 예전 방식으로 '중요'만 체크한 기록은 표시를 그대로 둡니다.
      important: !!exam || !!(old && old.important && !old.exam),
    };
    if (exam || (old && "exam" in old)) data.exam = exam;
    const backup = { ...data, subject: CUSTOM, custom: name };
    // 오프라인에서는 서버 응답이 늦게 오므로 기다리지 않습니다.
    const job = old ? api.update(old.id, data) : api.add({ ...data, createdAt: Date.now() });
    job.catch(() => {
      if (!old) { fill(backup); goTo(1); setView("record"); saveDraft(); }
      alert(`저장하지 못했어요. Firestore 보안 규칙을 확인해 주세요.\n\n${data.content}`);
    });
    if (old) endEdit();
    else {
      try { localStorage.removeItem(draftKey()); } catch {}
      transition("back", () => { resetForm(); window.scrollTo(0, 0); }, wide.matches ? $("pane") : $("screens"));
    }
    toast(navigator.onLine ? "저장했어요!" : "저장했어요. 인터넷이 연결되면 올라가요.");
  };

  $("openSettings").onclick = () => {
    go("settingsScreen", "forward", () => {
      // 기기에서 동작 줄이기를 켠 경우에만 선택지를 보여 줍니다.
      $("motionRow").hidden = !calm.matches || wide.matches;
      $("forceSlide").checked = forceSlide;
      draftList = [...subjects];
      $("newSubject").value = $("settingsError").textContent = "";
      renderSettings();
    });
  };
  $("forceSlide").onchange = (e) => {
    forceSlide = e.target.checked;
    try {
      if (forceSlide) localStorage.setItem(MOTION_KEY, "slide");
      else localStorage.removeItem(MOTION_KEY);
    } catch {}
  };
  $("addForm").onsubmit = (e) => { e.preventDefault(); addSubject(); };
  $("defaults").onclick = () => {
    if (!confirm("기본 목록으로 바꿀까요?")) return;
    draftList = [...DEFAULT_SUBJECTS];
    renderSettings();
  };
  $("closeSettings").onclick = () => go("record", "back");
  $("saveSettings").onclick = () => {
    // 입력만 하고 '추가'를 누르지 않은 이름도 함께 저장합니다.
    if ($("newSubject").value.trim() && !addSubject()) return;
    const before = subjects;
    subjects = [...draftList];
    keepSubject();
    saveDraft();
    go("record", "back");
    api.saveSubjects(subjects).then(() => {}, () => {
      subjects = before;
      keepSubject();
      alert("과목 목록을 저장하지 못했어요. Firestore 보안 규칙을 확인해 주세요.");
    });
    toast("과목 목록을 바꿨어요.");
  };

  $("tabRecord").onclick = () => { if (view !== "record") go("record", "back"); };
  $("tabBrowse").onclick = () => { if (view !== "browse") go("browse", "forward"); };
  $("back").onclick = () => { goTo(step - 1, "back"); saveDraft(); };
  $("cancel").onclick = endEdit;
  $("form").addEventListener("input", (e) => {
    if (e.target.id === "custom") setExamples();
    if (e.target.id === "date") dateSet = true;
    if (e.target.id === "custom" || e.target.id === "date") renderHistory();
    saveDraft();
  });
  $("form").addEventListener("keydown", (e) => {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && !e.isComposing && !e.repeat) {
      e.preventDefault();
      $("form").requestSubmit();
    }
  });
  for (const id of ["search", "filterDate", "onlyImportant", "onlyQuestion"]) {
    $(id).addEventListener("input", renderList);
  }
  const clearFilters = () => {
    filterSubject = $("search").value = $("filterDate").value = "";
    $("onlyImportant").checked = $("onlyQuestion").checked = false;
  };
  $("reset").onclick = () => { clearFilters(); renderFilterSubjects(); renderList(); };
  // 다음 날 다시 열면 빈 질문의 날짜를 오늘로 바꿉니다.
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && user && !editing) {
      if (isBlank()) resetForm(); else syncNow();
    }
  });

  authMod.onAuthStateChanged(auth, (u) => {
    if (leaving) return;
    unsubscribe?.();
    const fromLogin = !$("login").hidden;
    user = u;
    notes = [];
    loaded = false;
    editing = null;
    clearFilters();
    $("list").replaceChildren();
    subjects = [...DEFAULT_SUBJECTS];
    $("openSettings").disabled = true;
    loading("");
    if (!u) return setView("login");
    setupAds();
    restoreDraft();
    renderFilterSubjects();
    renderList();
    if (fromLogin) go("record", "forward"); else setView("record");
    let first = true;
    const stopNotes = db_.onSnapshot(col(), { includeMetadataChanges: true }, (snap) => {
      notes = snap.docs.map((d) => ({ ...d.data(), id: d.id }));
      // 캐시가 비어 있으면 서버 답이 올 때까지 불러오는 중으로 둡니다.
      loaded = !(!notes.length && snap.metadata.fromCache && navigator.onLine);
      if (first && notes.length) { first = false; if (isBlank()) suggestPeriod(); }
      renderFilterSubjects();
      renderList();
      if (snap.metadata.hasPendingWrites) $("status").textContent += " · 서버에 올리는 중";
    }, () => {
      loaded = true;
      renderList();
      toast("기록을 불러오지 못했어요. 보안 규칙을 확인해 주세요.");
    });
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

start().catch(() => {
  loading("불러오지 못했어요. 인터넷 연결을 확인하고 새로고침해 주세요.");
  document.querySelector("#loading .spinner").hidden = true;
});
