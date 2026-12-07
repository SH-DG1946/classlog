import { firebaseConfig } from "./firebase-config.js";
import { driveClientId } from "./drive-config.js";
import { adsConfig } from "./ads-config.js";
import * as fsync from "./filesync.js";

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
// 굵게 **글**, 밑줄 __글__ 표시를 안전하게(innerHTML 없이) 꾸며서 보여 줍니다.
function rich(parent, text) {
  const re = /\*\*([^*]+?)\*\*|__([^_]+?)__/g;
  let last = 0, m;
  text = String(text || "");
  while ((m = re.exec(text))) {
    if (m.index > last) parent.append(text.slice(last, m.index));
    parent.append(el(m[1] != null ? "strong" : "u", "", m[1] ?? m[2]));
    last = re.lastIndex;
  }
  if (last < text.length) parent.append(text.slice(last));
  return parent;
}
const md = (s) => String(s || "").replace(/__([^_]+?)__/g, "<u>$1</u>");
const plain = (s) => String(s || "").replace(/\*\*([^*]+?)\*\*|__([^_]+?)__/g, (_, b, u) => b ?? u);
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
let motionPref = "auto", finishMove = null;
try { const m = localStorage.getItem(MOTION_KEY); motionPref = m === "fade" ? "fade" : m === "slide" ? "slide" : "auto"; } catch {}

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
  const slide = !wide.matches && (motionPref === "slide" || (motionPref === "auto" && !calm.matches));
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
  for (const id of ["login", "record", "browse", "settingsScreen", "appScreen"]) $(id).hidden = id !== name;
  if (typeof updateSync === "function") updateSync();
  $("top").hidden = name === "login";
  // 설정과 수정 화면은 한 단계 들어간 화면이라 아래 탭을 감춥니다.
  const pushed = name === "login" || name === "settingsScreen" || name === "appScreen" || (name === "record" && !!editing);
  $("tabs").hidden = pushed;
  document.body.classList.toggle("pushed", pushed);
  document.body.classList.toggle("sidebanners", hasSideAds && (name === "record" || name === "browse"));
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
    text.append(el("small", "", SAID[i]), rich(el("p"), $(id).value.trim() || "(적지 않았어요)"));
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
  $("recordAd").hidden = !!editing || step === 1 || !$("recordAd").childElementCount;
  $("recordAdPc").hidden = !!editing;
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
  if (!user || user.guest || editing) return;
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

// ---------- 광고 (카카오 애드핏) ----------
// ads-config.js에 광고단위 ID가 있는 자리에만 만듭니다. 광고는 화면에 가까워졌을 때 불러오고,
// 광고가 없거나 실패하면 그 자리는 접습니다.
const AD_EVERY = 5;
const AD_SDK = "https://t1.kakaocdn.net/kas/static/ba.min.js";
let browseAds = [], adMode = "", adScript = null, adSeq = 0, adTimer = 0;
const hasSideAds = !!(adsConfig.sideLeft.unit || adsConfig.sideRight.unit);
const listAdSpec = () => (wide.matches ? adsConfig.listPc : adsConfig.listPhone);
// 너비 900~1199px(PC인데 양옆 배너가 없을 때)는 필터 아래 광고가 따로 있어 목록 광고를 하나 줄여 찾아보기 전체를 4개로 맞춥니다.
const mid = matchMedia("(min-width: 900px) and (max-width: 1199px)");
const listUnits = () => {
  const units = listAdSpec().units.filter(Boolean);
  return wide.matches && mid.matches && adsConfig.filterPc?.unit ? units.slice(0, 3) : units;
};
function loadAdScript() {
  // 나중에 만든 광고 자리도 읽도록 스크립트를 다시 붙입니다. (한꺼번에 만들어지면 한 번만)
  clearTimeout(adTimer);
  adTimer = setTimeout(() => {
    adScript?.remove();
    adScript = document.createElement("script");
    adScript.async = true;
    adScript.charset = "utf-8";
    adScript.src = AD_SDK;
    adScript.onerror = () => document.querySelectorAll(".ad").forEach((a) => (a.dataset.failed = "1"));
    document.head.append(adScript);
  }, 60);
}
const adWatch = new IntersectionObserver((entries) => {
  for (const { isIntersecting, target } of entries) {
    if (!isIntersecting || !target.offsetWidth) continue;
    adWatch.unobserve(target);
    const fail = `adFail${++adSeq}`;
    window[fail] = () => { target.dataset.failed = "1"; };
    const ins = el("ins", "kakao_ad_area");
    ins.style.display = "none";
    ins.setAttribute("data-ad-unit", target.dataset.unit);
    ins.setAttribute("data-ad-width", target.dataset.width);
    ins.setAttribute("data-ad-height", target.dataset.height);
    ins.setAttribute("data-ad-onfail", fail);
    target.querySelector(".adbox").append(ins);
    loadAdScript();
  }
}, { rootMargin: "100px" });
function makeAd(spec, unit) {
  const box = el("aside", "ad");
  box.setAttribute("aria-label", "광고");
  Object.assign(box.dataset, { unit, width: spec.width, height: spec.height });
  const inner = el("div", "adbox");
  inner.style.minHeight = `${spec.height}px`;
  box.append(el("p", "", "광고"), inner);
  return box;
}
function putAd(id, spec) {
  $(id).replaceChildren();
  if (!spec.unit) return;
  const box = makeAd(spec, spec.unit);
  $(id).append(box);
  adWatch.observe(box);
}
function putAds(id, spec) {
  $(id).replaceChildren();
  for (const unit of spec.units || []) {
    if (!unit) continue;
    const box = makeAd(spec, unit);
    $(id).append(box);
    adWatch.observe(box);
  }
}
function setupAds() {
  browseAds.forEach((ad) => ad.remove());
  browseAds = [];
  adMode = "";
  putAd("recordAd", adsConfig.recordPhone);
  putAd("filterAd", adsConfig.filterPc || {});
  putAds("recordAdPc", adsConfig.recordPc || {});
  // 보이는 때는 CSS(너비 900~1199px)가 정합니다.
  $("filterAd").hidden = false;
  $("recordAdPc").hidden = false;
  putAd("sideL", adsConfig.sideLeft);
  putAd("sideR", adsConfig.sideRight);
}
// parts[i] 뒤에 i번째 광고가 들어갑니다.
function drawList(parts, count) {
  const list = $("list");
  const mode = wide.matches ? "pc" : "phone";
  if (mode !== adMode) { browseAds.forEach((ad) => ad.remove()); browseAds = []; adMode = mode; }
  for (const child of [...list.children]) if (!browseAds.includes(child)) child.remove();
  while (browseAds.length < count) browseAds.push(makeAd(listAdSpec(), listUnits()[browseAds.length]));
  browseAds.forEach((ad, i) => {
    if (i < count && ad.parentNode !== list) { list.append(ad); adWatch.observe(ad); }
    ad.hidden = i >= count;
  });
  for (let i = 0; i < count; i++) browseAds[i].before(...parts[i]);
  list.append(...parts.slice(count).flat());
}
// 화면 크기가 바뀌어 휴대폰과 PC가 서로 바뀌면 목록의 광고를 다시 짭니다.
wide.addEventListener("change", () => { if (loaded) renderList(); });
mid.addEventListener("change", () => { if (loaded) renderList(); });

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
  card.append(head, rich(el("p", "body"), n.content));
  // 예전에 '중요'만 체크한 기록은 글 대신 안내 문장을 보여 줍니다.
  const exam = n.exam || (n.important ? "시험에 중요하다고 표시해 둔 기록이에요." : "");
  for (const [text, kind, i] of [[n.question, "q", 1], [exam, "exam", 2]]) {
    if (!text) continue;
    const box = el("div", `note ${kind}`);
    box.append(el("b", "", SAID[i]));
    rich(box, text);
    card.append(box);
  }
  return card;
}
let shown = [];
function wrapSelection(mark) {
  const t = document.activeElement?.tagName === "TEXTAREA" ? document.activeElement : $(FIELDS[Math.max(step, 1) - 1]);
  if (!t || t.tagName !== "TEXTAREA") return;
  const { selectionStart: s, selectionEnd: e, value: v } = t;
  const sel = v.slice(s, e);
  if (!sel) { toast("꾸미고 싶은 글을 먼저 드래그해서 선택하세요."); return; }
  const on = v.slice(s - 2, s) === mark && v.slice(e, e + 2) === mark;
  t.setRangeText(on ? sel : mark + sel + mark, on ? s - 2 : s, on ? e + 2 : e, "select");
  t.dispatchEvent(new Event("input", { bubbles: true }));
  t.focus();
}
function renderList() {
  if (!loaded) {
    shown = [];
    const wait = el("div", "wait");
    wait.append(el("div", "spinner"), el("span", "", "기록을 불러오는 중…"));
    $("status").textContent = "";
    return drawList([[wait]], 0);
  }
  const words = $("search").value.toLowerCase().split(/\s+/).filter(Boolean);
  const found = notes.filter((n) => {
    const text = `${n.subject} ${plain(n.content)} ${plain(n.question)} ${plain(n.exam || "")}`.toLowerCase();
    return words.every((w) => text.includes(w))
      && (!filterSubject || n.subject === filterSubject)
      && (!$("filterFrom").value || n.date >= $("filterFrom").value)
      && (!$("filterTo").value || n.date <= $("filterTo").value)
      && (!$("onlyImportant").checked || n.important || n.exam)
      && (!$("onlyQuestion").checked || n.question);
  }).sort((a, b) => b.date.localeCompare(a.date) || b.period - a.period || b.createdAt - a.createdAt);

  shown = found;
  // 기록 5개마다 광고 하나 (찾아보기 전체 최대 4개). 맨 끝에는 넣지 않습니다.
  const adCount = Math.min(listUnits().length, Math.floor((found.length - 1) / AD_EVERY));
  const cuts = new Set(Array.from({ length: adCount }, (_, j) => (j + 1) * AD_EVERY));
  const parts = [[]];
  let day = "";
  found.forEach((n, i) => {
    if (n.date !== day) {
      day = n.date;
      const label = new Date(`${day}T00:00:00`).toLocaleDateString("ko-KR", { year: "numeric", month: "long", day: "numeric", weekday: "short" });
      parts.at(-1).push(el("p", "day", label));
    }
    parts.at(-1).push(renderCard(n));
    if (cuts.has(i + 1)) parts.push([]);
  });
  if (!found.length) parts[0].push(el("p", "empty", notes.length ? "조건에 맞는 기록이 없어요." : "아직 기록이 없어요. 첫 기록을 남겨 보세요."));
  drawList(parts, parts.length - 1);
  $("status").textContent = `${found.length}개 / 전체 ${notes.length}개`;
}

// ---------- 파일로 저장하기 (지금 찾아보기에 보이는 기록을 마크다운 파일로 만들어 내 구글 드라이브에 올려요) ----------
let saveToDrive = null;
function downloadFile(name, text) {
  const blob = new Blob([text], { type: "text/markdown;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
function exportNotes(toDrive) {
  if (!shown.length) return toast("저장할 기록이 없어요.");
  const list = [...shown].sort((a, b) => a.date.localeCompare(b.date) || a.period - b.period || (a.createdAt || 0) - (b.createdAt || 0));
  const from = list[0].date, to = list.at(-1).date;
  const conds = [];
  if (filterSubject) conds.push(`과목: ${filterSubject}`);
  if ($("search").value.trim()) conds.push(`검색어: ${$("search").value.trim()}`);
  if ($("filterFrom").value || $("filterTo").value) conds.push(`기간: ${$("filterFrom").value || "처음"} ~ ${$("filterTo").value || "지금"}`);
  if ($("onlyImportant").checked) conds.push("시험에 중요한 것만");
  if ($("onlyQuestion").checked) conds.push("헷갈렸던 것만");
  const indent = (t) => t.trim().replace(/\n/g, "\n  ");
  const lines = [
    "# 쉬는 시간 기록장",
    "",
    "학생이 수업 직후 직접 적은 학습 기록이다. 날짜순(오래된 것부터)으로 정리했다.",
    `- 기록 기간: ${from} ~ ${to}`,
    `- 기록 수: ${list.length}개`,
    ...(conds.length ? [`- 거른 조건: ${conds.join(", ")}`] : []),
    "",
  ];
  let day = "";
  for (const n of list) {
    if (n.date !== day) {
      day = n.date;
      const wd = new Date(`${day}T00:00:00`).toLocaleDateString("ko-KR", { weekday: "short" });
      lines.push(`## ${day} (${wd})`, "");
    }
    lines.push(`### ${n.subject} · ${n.period}교시`, `- 배운 것: ${indent(md(n.content))}`);
    if (n.question) lines.push(`- 헷갈린 것: ${indent(md(n.question))}`);
    if (n.exam) lines.push(`- 시험에 중요한 것: ${indent(md(n.exam))}`);
    else if (n.important) lines.push("- 시험에 중요한 것: (중요 표시만 있음)");
    lines.push("");
  }
  const name = `쉬는 시간 기록 ${from} ~ ${to}.md`;
  const text = lines.join("\n");
  // 파일로 다운로드: 브라우저의 표준 다운로드로 받습니다.
  if (!toDrive || !saveToDrive || user?.guest) {
    downloadFile(name, text);
    return toast(`${list.length}개 기록을 파일로 받았어요.`);
  }
  const btn = $("exportDrive"), msg = $("exportMsg");
  btn.disabled = true;
  btn.textContent = "드라이브에 저장하는 중…";
  msg.hidden = true;
  saveToDrive(name, text).then((link) => {
    msg.replaceChildren(document.createTextNode("드라이브의 '쉬는 시간 기록장' 폴더에 저장했어요. "));
    if (link) {
      const open = el("a", "", "열기");
      open.href = link;
      open.target = "_blank";
      open.rel = "noopener";
      msg.append(open);
    }
    msg.hidden = false;
    toast(`${list.length}개 기록을 드라이브에 저장했어요.`);
  }).catch((e) => {
    const code = String(e?.code || e?.message || "");
    if (/popup[-_]closed|cancelled-popup|popup[-_]blocked|popup_failed_to_open/.test(code)) return toast("드라이브 저장을 취소했어요.");
    if (confirm("드라이브에 저장하지 못했어요. 이 기기에 파일로 저장할까요?")) downloadFile(name, text);
  }).finally(() => {
    btn.disabled = false;
    btn.textContent = "드라이브에 저장";
  });
}

// ---------- 기록 파일(JSON) 저장 ----------
// 파일을 연결하면 기록은 그 파일에 바로 저장되고, Firebase는 파일이 없거나 저장에 실패했을 때만 임시로 씁니다.
const KEEP = "기기끼리 기록을 이어 쓰려면 이 파일을 구글 드라이브에 저장해 두고, 다른 기기에서 '저장한 파일 불러오기'로 열어 주세요. 이 파일을 지우면 기록을 잃을 수 있으니 절대 삭제하지 마세요!";
let syncHandle = null, syncState = "none", syncInit = false, fileLoaded = false, fsNotes = [], fbNotes = [], snapLoaded = false;
let fbApi = null, writing = Promise.resolve(), migrating = false;
const pending = new Set();
const newId = () => `f_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
const isFileId = (id) => String(id).startsWith("f_");
const fileOk = () => !!syncHandle && syncState === "ok" && fileLoaded;
const lastKey = () => `classlog.lastSave.${user?.uid}`;
const dismissKey = () => `classlog.syncHint.${user?.uid}`;
function lastSaved() { try { return Number(localStorage.getItem(lastKey())) || 0; } catch { return 0; } }
function markSaved() { try { localStorage.setItem(lastKey(), String(Date.now())); } catch {} updateSync(); }
function ago(ms) {
  const d = Math.floor((Date.now() - ms) / 86400000);
  return d <= 0 ? "오늘" : `${d}일 전`;
}
function refresh() {
  notes = [...fsNotes, ...fbNotes];
  loaded = syncInit && (fileOk() || snapLoaded);
  renderFilterSubjects();
  renderList();
}
function updateSync() {
  const sec = $("fileSync"), banner = $("syncBanner");
  if (!user || user.guest) { sec.hidden = true; banner.hidden = true; return; }
  sec.hidden = false;
  const t = lastSaved();
  const when = t ? `마지막으로 저장한 때: ${ago(t)}` : "아직 파일로 저장한 적이 없어요.";
  const ok = fsync.supported;
  $("syncConnect").hidden = !ok;
  let note = "", msg = "", warn = false, act = "", fn = null;
  if (!ok) {
    note = "이 기기(브라우저)는 파일 자동 저장이 되지 않아요. 기록은 임시로 서버(Firebase)에 저장되고, 잃지 않으려면 가끔 '지금 파일로 저장'을 눌러 파일을 구글 드라이브에 보관해 주세요. " + KEEP + " " + when;
    if (!t || Date.now() - t > 7 * 86400000) { msg = "이 기기는 파일 자동 저장이 안 돼요. 설정에서 '지금 파일로 저장'을 눌러 파일을 구글 드라이브에 보관해 주세요. 지우면 안 돼요!"; warn = true; act = "설정"; fn = () => $("openApp").click(); }
  } else if (syncState === "ok") {
    note = `연결된 파일: ${syncHandle.name} — 기록이 이 파일에 바로 저장돼요. ` + KEEP + " " + when;
  } else if (syncState === "ask") {
    note = "저장 파일 연결이 끊겨서 새 기록은 임시로 서버에 저장돼요. '다시 허용'을 눌러 주세요. " + when;
    msg = "기록 파일 연결이 끊겼어요. 다시 허용해 주세요. 파일은 구글 드라이브에 보관하고 지우지 마세요."; warn = true; act = "다시 허용"; fn = () => reconnect();
  } else if (syncState === "bad") {
    note = "연결한 파일을 읽을 수 없어요. 파일이 지워졌거나 망가졌을 수 있어요. '파일 연결하기'로 다시 연결해 주세요. 그동안 기록은 임시로 서버에 저장돼요.";
    msg = "연결한 기록 파일을 읽을 수 없어요. 다시 연결해 주세요. 파일은 구글 드라이브에 보관해 주세요."; warn = true; act = "다시 연결"; fn = () => connectFile();
  } else {
    note = "파일을 연결하면 기록이 그 파일에 바로 저장돼요. 연결하지 않으면 기록은 서버(Firebase)에 저장돼요. " + KEEP + " " + when;
    msg = ok ? "기록 파일이 연결되지 않았어요! 파일을 연결하고 구글 드라이브에 저장해 두면 기록을 안전하게 지킬 수 있어요." : "";
    warn = true; act = "지금 연결"; fn = () => connectFile();
  }
  $("syncNote").textContent = note;
  $("syncSave").textContent = ok ? "지금 파일로 저장" : "지금 파일로 저장 (꼭 눌러 주세요)";
  const show = msg && (view === "record" || view === "browse");
  banner.hidden = !show;
  if (show) {
    banner.classList.toggle("warn", warn);
    banner.firstElementChild.textContent = msg;
    const b = banner.lastElementChild;
    b.textContent = act;
    b.onclick = fn;
  }
}
// 쓰기는 한 줄로 순서대로 처리합니다.
const flush = () => (writing = writing.then(doWrite, doWrite));
async function doWrite() {
  if (!fileOk()) return false;
  try {
    if (!(await fsync.permission(syncHandle, false))) throw new Error("perm");
    await fsync.writeTo(syncHandle, fsync.pack(fsNotes));
    pending.clear();
    markSaved();
    return true;
  } catch {
    syncState = "ask";
    spill();
    updateSync();
    return false;
  }
}
// 파일에 저장하지 못한 새 기록은 잃지 않도록 서버에 임시로 둡니다.
function spill() {
  const ids = [...pending];
  pending.clear();
  for (const id of ids) {
    const n = fsNotes.find((x) => x.id === id);
    if (!n) continue;
    fsNotes = fsNotes.filter((x) => x.id !== id);
    const { id: _, ...d } = n;
    fbApi?.add(d).catch(() => {});
  }
  refresh();
}
async function loadFile() {
  try {
    const text = await (await syncHandle.getFile()).text();
    fsNotes = text.trim() ? fsync.unpack(text).map((n) => ({ ...n, id: n.id && isFileId(n.id) ? n.id : newId() })) : [];
    fileLoaded = true;
    syncState = "ok";
  } catch {
    fsNotes = []; fileLoaded = false; syncState = "bad";
  }
}
async function initSync() {
  syncHandle = null; syncState = "none"; fileLoaded = false; fsNotes = []; syncInit = false; pending.clear();
  if (user && !user.guest && fsync.supported) {
    const h = await fsync.loadHandle(user.uid);
    if (h) {
      syncHandle = h;
      if (await fsync.permission(h, false)) await loadFile(); else syncState = "ask";
    }
  }
  syncInit = true;
  refresh();
  updateSync();
  maybeMigrate();
}
async function reconnect() {
  try {
    if (!(await fsync.permission(syncHandle, true))) return;
    if (!fileLoaded) await loadFile(); else syncState = "ok";
    if (fileOk()) { await flush(); toast("파일 연결을 다시 켰어요."); }
  } catch {}
  refresh(); updateSync(); maybeMigrate();
}
// 서버에 임시로 남은 기록을 파일로 옮기고(읽어서 확인한 뒤) 서버에서 지웁니다.
async function maybeMigrate() {
  if (migrating || !fileOk() || !snapLoaded || !fbNotes.length) return;
  migrating = true;
  try {
    const have = new Set(fsNotes.map(fsync.keyOf));
    const moved = fbNotes.filter((n) => !have.has(fsync.keyOf(n)));
    const copies = moved.map(({ id, createdAt, ...d }) => ({ ...d, createdAt, id: newId() }));
    fsNotes = [...copies, ...fsNotes];
    if (!(await flush())) return;
    const back = fsync.unpack(await (await syncHandle.getFile()).text());
    const stored = new Set(back.map(fsync.keyOf));
    const safe = fbNotes.filter((n) => stored.has(fsync.keyOf(n)));
    for (const n of safe) await fbApi.remove(n.id).catch(() => {});
    if (moved.length) toast(`서버에 임시로 있던 기록 ${moved.length}개를 파일로 옮겼어요.`);
  } catch {} finally { migrating = false; refresh(); }
}
// 기록 추가·수정·삭제: 파일이 연결돼 있으면 파일에, 아니면 서버에 저장합니다.
function composeApi(fb) {
  fbApi = fb;
  return {
    saveSubjects: fb.saveSubjects,
    add: async (data) => {
      if (!fileOk()) return fb.add(data);
      const id = newId();
      fsNotes = [{ ...data, id }, ...fsNotes];
      pending.add(id);
      refresh();
      await flush();   // 실패하면 doWrite가 서버로 옮겨 둡니다.
    },
    update: async (id, data) => {
      if (!isFileId(id)) return fb.update(id, data);
      fsNotes = fsNotes.map((n) => (n.id === id ? { ...n, ...data } : n));
      refresh();
      if (!(await flush())) throw new Error("file-write");
    },
    remove: async (id) => {
      if (!isFileId(id)) return fb.remove(id);
      fsNotes = fsNotes.filter((n) => n.id !== id);
      refresh();
      if (!(await flush())) throw new Error("file-write");
    },
  };
}
async function importNotes(list) {
  const have = new Set(notes.map(fsync.keyOf));
  const add = list.filter((n) => !have.has(fsync.keyOf(n)));
  for (const { id, ...n } of add) await api.add(n);
  return add.length;
}
async function connectFile() {
  try {
    const existing = confirm("이미 저장해 둔 기록 파일이 있나요?\n\n확인 = 그 파일을 골라 연결해요 (기록이 합쳐져요)\n취소 = 새 파일을 만들어 연결해요\n\n※ 파일은 구글 드라이브 폴더에 만들어 두면 기기끼리 이어 쓸 수 있어요. 지우지 마세요!");
    const h = existing ? await fsync.pickExisting() : await fsync.pickNew();
    if (!(await fsync.permission(h, true))) return toast("파일 쓰기를 허용해야 저장이 돼요.");
    let list = [];
    if (existing) list = fsync.unpack(await (await h.getFile()).text());
    let kept = true;
    try { await fsync.saveHandle(user.uid, h); } catch { kept = false; }
    syncHandle = h;
    const mine = fsNotes.filter((n) => !list.some((x) => x.id === n.id));
    fsNotes = [...mine, ...list.map((n) => ({ ...n, id: n.id && isFileId(n.id) ? n.id : newId() }))];
    fileLoaded = true; syncState = "ok";
    await flush();
    refresh(); updateSync();
    toast(kept ? "파일을 연결했어요. 이제 기록이 파일에 저장돼요." : "파일을 연결했지만 이 브라우저가 기억하지 못해서, 다음에 열면 다시 연결해야 해요.");
    maybeMigrate();
  } catch (e) {
    if (e?.name === "AbortError") return;
    toast(e?.message === "not-classlog" || e instanceof SyntaxError ? "쉬는 시간 기록장에서 저장한 파일이 아니에요." : "파일을 연결하지 못했어요.");
  }
  updateSync();
}
function saveNow() {
  if (!notes.length) return toast("저장할 기록이 아직 없어요.");
  const blob = new Blob([fsync.pack(notes)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `쉬는 시간 기록장 ${today()}.json`;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  markSaved();
  toast(`기록 ${notes.length}개를 파일로 저장했어요. 구글 드라이브에 보관하고 지우지 마세요.`);
}
async function loadPicked(file) {
  try {
    const n = await importNotes(fsync.unpack(await file.text()));
    toast(n ? `기록 ${n}개를 불러왔어요.` : "가져올 새 기록이 없어요. 이미 다 있어요.");
  } catch { toast("쉬는 시간 기록장에서 저장한 파일이 아니에요."); }
}

// ---------- 게스트로 둘러보기 (로그인 없이, 이 화면에서만 보이고 저장되지 않아요) ----------
const SAMPLE = [
  ["수학", "함수의 합성은 안쪽 함수부터 계산한다. (f∘g)(x) = f(g(x))", "f∘g와 g∘f가 왜 다른지 헷갈림", "합성함수 계산 문제"],
  ["영어", "관계대명사 that은 계속적 용법으로 쓸 수 없다. 앞에 쉼표가 있으면 which나 who를 쓴다.", "what과 that의 차이", "관계대명사 빈칸 문제"],
  ["국어", "청산별곡의 후렴구는 운율을 만들고 화자의 정서를 반복해서 강조한다.", "", ""],
  ["통합과학", "산화는 산소를 얻거나 전자를 잃는 반응, 환원은 산소를 잃거나 전자를 얻는 반응이다.", "전자의 이동 방향이 자꾸 반대로 생각남", "산화·환원 판별"],
  ["한국사", "4·19 혁명은 3·15 부정선거에 항의하며 일어났고 이승만 대통령의 하야로 이어졌다.", "", "시기 순서 배열"],
  ["통합사회", "기후 변화에 대응하려면 온실가스 감축과 함께 이미 생긴 변화에 적응하는 정책도 필요하다.", "감축과 적응이 어떻게 다른지", ""],
  ["정보", "반복문은 같은 일을 여러 번 할 때 쓴다. for는 횟수가 정해졌을 때, while은 조건이 참인 동안 쓴다.", "", "반복문 출력 결과 구하기"],
  ["수학", "이차함수 y=a(x-p)²+q의 꼭짓점은 (p, q)이다. 꼭짓점부터 확인하면 그래프가 쉽다.", "", "꼭짓점 구하기"],
  ["영어", "수동태는 'be + 과거분사'. 행위자가 중요하지 않을 때 쓰고 by 이하는 생략할 수 있다.", "by를 꼭 써야 하는지", ""],
  ["국어", "문학에서 화자는 작품 속에서 말하는 사람이고, 작가와 같지 않을 수 있다.", "화자와 작가를 구분하는 기준", "화자 파악 문제"],
  ["통합과학", "원소는 주기율표에서 족이 같으면 화학적 성질이 비슷하다. 알칼리 금속은 물과 격렬하게 반응한다.", "", ""],
  ["한국사", "6월 민주 항쟁(1987)의 결과로 대통령 직선제 개헌이 이루어졌다.", "", "1987년 개헌 내용"],
  ["통합사회", "공정한 분배의 기준에는 능력, 노력, 필요 등이 있고 상황에 따라 우선순위가 달라진다.", "기준이 충돌할 때 어떻게 고르는지", ""],
  ["정보", "정렬은 데이터를 일정한 순서로 늘어놓는 것. 버블 정렬은 이웃한 두 값을 비교하며 바꾼다.", "", ""],
  ["수학", "인수분해 공식 a²-b²=(a+b)(a-b). 항이 두 개이고 제곱끼리 빼면 먼저 떠올리기.", "", "인수분해 계산"],
  ["영어", "분사구문은 접속사와 주어를 줄여 만든다. 주어가 같을 때만 생략한다.", "주어가 다를 때는?", "분사구문 전환"],
  ["국어", "비유법에는 직유, 은유, 의인, 활유가 있다. '같이, 처럼'이 있으면 직유다.", "", ""],
  ["통합과학", "화학 결합은 이온 결합, 공유 결합, 금속 결합으로 나눈다. 이온 결합은 금속과 비금속 사이에서 생긴다.", "공유 결합과 구별하는 법", "결합 종류 구분"],
  ["한국사", "대한민국 정부 수립(1948) 이후 농지 개혁으로 소작 제도가 정리되었다.", "", ""],
  ["통합사회", "도시화의 문제로는 주택 부족, 교통 혼잡, 환경 오염이 있고 해결책도 함께 정리해 둔다.", "", "도시 문제와 해결"],
  ["정보", "변수는 값을 담는 이름표다. 같은 이름에 새 값을 넣으면 앞의 값은 사라진다.", "", ""],
  ["수학", "집합에서 합집합은 모든 원소, 교집합은 공통 원소, 여집합은 전체에서 빼고 남은 원소.", "", "벤 다이어그램 문제"],
  ["영어", "가정법 과거는 현재 사실의 반대. If I were you, I would ... 에서 be동사는 were를 쓴다.", "was가 아니라 were인 이유", "가정법 문장 고치기"],
  ["국어", "소설의 시점에는 1인칭 주인공, 1인칭 관찰자, 3인칭 관찰자, 전지적 작가가 있다.", "", ""],
  ["통합과학", "지구 시스템은 지권, 수권, 기권, 생물권, 외권이 서로 영향을 주고받는다.", "", "상호 작용 예시"],
  ["한국사", "일제 강점기 3·1 운동 이후 대한민국 임시 정부가 상하이에 세워졌다.", "", "임시 정부 수립 시기"],
  ["통합사회", "문화 상대주의는 각 문화를 그 사회의 맥락에서 이해하는 태도이다. 극단으로 가면 인권 침해도 인정하게 될 수 있다.", "어디까지 인정해야 하는지", ""],
  ["정보", "알고리즘의 표현 방법에는 순서도와 의사 코드가 있다. 순서도는 도형과 화살표로 나타낸다.", "", ""],
  ["수학", "삼각형의 무게중심은 세 중선의 교점이고, 각 중선을 2:1로 나눈다.", "꼭짓점 쪽이 2인지 헷갈림", "무게중심 좌표"],
  ["영어", "to부정사의 명사적 용법: 주어, 목적어, 보어 자리에 올 수 있다.", "", ""],
  ["국어", "음운 변동에는 교체, 탈락, 첨가, 축약이 있다. '국물'이 [궁물]이 되는 것은 비음화(교체).", "", "음운 변동 구분"],
  ["통합과학", "물질의 상태 변화에서 열을 흡수하면 분자 사이 거리가 멀어진다. 융해, 기화, 승화는 열을 흡수한다.", "", ""],
];
function sampleNotes() {
  const now = new Date();
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  return SAMPLE.map(([subject, content, question, exam], i) => {
    const d = new Date(now);
    d.setDate(d.getDate() - Math.floor(i / 3) - (i % 2));
    return { id: `guest${i}`, date: iso(d), period: (i * 3) % 8 + 1, subject, content, question, exam, important: !!exam, createdAt: now.getTime() - i * 3600000 };
  });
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
  api = composeApi({
    add: (data) => db_.addDoc(col(), data),
    update: (id, data) => db_.updateDoc(db_.doc(col(), id), data),
    remove: (id) => db_.deleteDoc(db_.doc(col(), id)),
    saveSubjects: (list) => db_.setDoc(settingsRef(), { list }),
  });

  // 구글 드라이브 저장: 이 앱이 만든 파일만 다루는 권한(drive.file)으로 '쉬는 시간 기록장' 폴더에 올립니다.
  let driveToken = "", driveUntil = 0, gis = null;
  const DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.file";
  const loadGis = () => (gis ||= new Promise((ok, no) => {
    const s = document.createElement("script");
    s.src = "https://accounts.google.com/gsi/client";
    s.onload = ok;
    s.onerror = () => { gis = null; no(new Error("gis-load")); };
    document.head.append(s);
  }));
  // 한 번 허락하면 그다음부터는 권한을 다시 묻지 않고 토큰만 새로 받습니다. (구글 로그인 정보가 있을 때)
  const refreshToken = async () => {
    if (driveClientId) {
      await loadGis();
      const r = await new Promise((ok, no) => {
        const fail = (code) => no(Object.assign(new Error(code), { code }));
        google.accounts.oauth2.initTokenClient({
          client_id: driveClientId, scope: DRIVE_SCOPE, login_hint: auth.currentUser?.email || "",
          callback: (res) => (res.error ? fail(res.error) : ok(res)),
          error_callback: (e) => fail(e.type),
        }).requestAccessToken({ prompt: "" });
      });
      driveToken = r.access_token;
      driveUntil = Date.now() + (Number(r.expires_in) || 3600) * 1000 - 120000;
      return;
    }
    const provider = new authMod.GoogleAuthProvider();
    provider.addScope(DRIVE_SCOPE);
    const res = await authMod.reauthenticateWithPopup(auth.currentUser, provider);
    driveToken = authMod.GoogleAuthProvider.credentialFromResult(res)?.accessToken || "";
    if (!driveToken) throw new Error("no-token");
    driveUntil = Date.now() + 45 * 60 * 1000;
  };
  saveToDrive = async (name, text) => {
    if (!driveToken || Date.now() > driveUntil) await refreshToken();
    const G = "https://www.googleapis.com", H = { Authorization: `Bearer ${driveToken}` };
    const check = (r) => {
      if (r.status === 401) driveToken = "";
      if (!r.ok) throw new Error(`drive-${r.status}`);
      return r.json();
    };
    const FOLDER = "쉬는 시간 기록장";
    const q = encodeURIComponent(`name='${FOLDER}' and mimeType='application/vnd.google-apps.folder' and trashed=false`);
    let folder = (await fetch(`${G}/drive/v3/files?q=${q}&fields=files(id)`, { headers: H }).then(check)).files?.[0]?.id;
    if (!folder) {
      folder = (await fetch(`${G}/drive/v3/files?fields=id`, {
        method: "POST", headers: { ...H, "Content-Type": "application/json" },
        body: JSON.stringify({ name: FOLDER, mimeType: "application/vnd.google-apps.folder" }),
      }).then(check)).id;
    }
    const b = `classlog${Date.now()}`;
    const body = new Blob([
      `--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name, parents: [folder], mimeType: "text/markdown" })}\r\n`,
      `--${b}\r\nContent-Type: text/markdown; charset=UTF-8\r\n\r\n`, text, `\r\n--${b}--`,
    ]);
    const file = await fetch(`${G}/upload/drive/v3/files?uploadType=multipart&fields=id,webViewLink`, {
      method: "POST", headers: { ...H, "Content-Type": `multipart/related; boundary=${b}` }, body,
    }).then(check);
    return file.webViewLink || "";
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


  // 로그인 없이 둘러보기: 예시 기록으로 모든 화면을 볼 수 있고, 아무것도 저장되지 않아요.
  const enterGuest = () => {
    unsubscribe?.();
    user = { uid: "guest", guest: true };
    notes = sampleNotes();
    loaded = true;
    editing = null;
    clearFilters();
    subjects = [...DEFAULT_SUBJECTS];
    $("openSettings").disabled = false;
    $("logout").textContent = "나가기";
    $("exportDrive").hidden = true;
    api = {
      add: async (data) => { notes = [{ ...data, id: `guest-${Date.now()}` }, ...notes]; renderFilterSubjects(); renderList(); },
      update: async (id, data) => { notes = notes.map((n) => (n.id === id ? { ...n, ...data } : n)); renderFilterSubjects(); renderList(); },
      remove: async (id) => { notes = notes.filter((n) => n.id !== id); renderFilterSubjects(); renderList(); },
      saveSubjects: async () => {},
    };
    setupAds();
    resetForm();
    renderFilterSubjects();
    renderList();
    go("record", "forward");
  };
  $("guest").onclick = enterGuest;
  for (const [id, mark] of [["fmtB", "**"], ["fmtU", "__"]]) {
    $(id).addEventListener("mousedown", (e) => e.preventDefault());
    $(id).onclick = () => wrapSelection(mark);
  }

  $("logout").onclick = async () => {
    if (user?.guest) return location.reload();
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
      alert(`저장하지 못했어요. 파일 연결이나 Firestore 보안 규칙을 확인해 주세요.\n\n${data.content}`);
    });
    if (old) endEdit();
    else {
      try { localStorage.removeItem(draftKey()); } catch {}
      transition("back", () => { resetForm(); window.scrollTo(0, 0); }, wide.matches ? $("pane") : $("screens"));
    }
    toast(navigator.onLine ? "저장했어요!" : "저장했어요. 인터넷이 연결되면 올라가요.");
  };

  let backTo = "record";
  $("openApp").onclick = () => {
    backTo = view === "browse" ? "browse" : "record";
    go("appScreen", "forward", () => {
      const pc = wide.matches;
      $("motionOpts").hidden = pc;
      $("motionNote").textContent = pc ? "PC 같은 넓은 화면에서는 항상 부드럽게 겹쳐지며 바뀌어요." : "화면이 바뀔 때의 움직임을 고를 수 있어요.";
      for (const r of document.querySelectorAll('input[name="motion"]')) r.checked = r.value === motionPref;
      updateSync();
    });
  };
  $("closeApp").onclick = () => go(backTo, "back");
  for (const r of document.querySelectorAll('input[name="motion"]')) {
    r.onchange = () => {
      motionPref = r.value;
      try { if (motionPref === "auto") localStorage.removeItem(MOTION_KEY); else localStorage.setItem(MOTION_KEY, motionPref); } catch {}
    };
  }
  $("openSettings").onclick = () => {
    go("settingsScreen", "forward", () => {
      draftList = [...subjects];
      $("newSubject").value = $("settingsError").textContent = "";
      renderSettings();
    });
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
  const syncRange = () => { $("filterTo").min = $("filterFrom").value; $("filterFrom").max = $("filterTo").value; };
  $("filterFrom").addEventListener("input", syncRange);
  $("filterTo").addEventListener("input", syncRange);
  for (const id of ["search", "filterFrom", "filterTo", "onlyImportant", "onlyQuestion"]) {
    $(id).addEventListener("input", renderList);
  }
  const clearFilters = () => {
    $("filterFrom").max = $("filterTo").min = "";
    filterSubject = $("search").value = $("filterFrom").value = $("filterTo").value = "";
    $("onlyImportant").checked = $("onlyQuestion").checked = false;
  };
  $("syncConnect").onclick = connectFile;
  $("syncSave").onclick = saveNow;
  $("syncLoad").onclick = () => $("syncPick").click();
  $("syncPick").onchange = (e) => { const f = e.target.files[0]; e.target.value = ""; if (f) loadPicked(f); };
  $("exportFile").onclick = () => exportNotes(false);
  $("exportDrive").onclick = () => exportNotes(true);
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
    notes = []; fbNotes = []; fsNotes = []; snapLoaded = false; fileLoaded = false; syncInit = false;
    loaded = false;
    editing = null;
    clearFilters();
    $("list").replaceChildren();
    subjects = [...DEFAULT_SUBJECTS];
    $("openSettings").disabled = true;
    loading("");
    if (!u) return setView("login");
    setupAds();
    initSync();
    restoreDraft();
    renderFilterSubjects();
    renderList();
    if (fromLogin) go("record", "forward"); else setView("record");
    let first = true;
    const stopNotes = db_.onSnapshot(col(), { includeMetadataChanges: true }, (snap) => {
      fbNotes = snap.docs.map((d) => ({ ...d.data(), id: d.id }));
      // 캐시가 비어 있으면 서버 답이 올 때까지 불러오는 중으로 둡니다.
      snapLoaded = !(!fbNotes.length && snap.metadata.fromCache && navigator.onLine);
      refresh();
      if (first && notes.length) { first = false; if (isBlank()) suggestPeriod(); }
      maybeMigrate();
      if (snap.metadata.hasPendingWrites) $("status").textContent += " · 서버에 올리는 중";
    }, () => {
      snapLoaded = true;
      refresh();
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
