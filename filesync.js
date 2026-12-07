// 기록 파일(JSON) 자동 저장: 파일을 한 번 연결해 두면 기록이 바뀔 때마다 그 파일에 알아서 저장합니다.
// 크롬·엣지(PC, 크롬북)에서만 되고, 되지 않는 기기에서는 직접 저장하도록 안내합니다.
export const supported = typeof window !== "undefined" && "showSaveFilePicker" in window && "showOpenFilePicker" in window;

const KEYS = ["date", "period", "subject", "custom", "content", "question", "exam", "important"];
const TYPES = [{ description: "쉬는 시간 기록 파일", accept: { "application/json": [".json"] } }];

// 저장할 글만 골라냅니다(서버 시간 같은 내부 값은 빼요).
export function pack(notes) {
  const list = notes.map((n) => {
    const o = {};
    if (n.id) o.id = n.id;
    for (const k of KEYS) if (n[k] !== undefined && n[k] !== null && n[k] !== "") o[k] = n[k];
    return o;
  }).sort((a, b) => (a.date + (a.period ?? "")).localeCompare(b.date + (b.period ?? "")));
  return JSON.stringify({ app: "classlog", version: 1, savedAt: new Date().toISOString(), count: list.length, notes: list }, null, 1);
}
export function unpack(text) {
  const d = JSON.parse(text);
  if (d?.app !== "classlog" || !Array.isArray(d.notes)) throw new Error("not-classlog");
  return d.notes.filter((n) => n && typeof n.content === "string" && n.date).map((n) => {
    const o = {};
    if (typeof n.id === "string") o.id = n.id;
    for (const k of KEYS) if (n[k] !== undefined) o[k] = n[k];
    return o;
  });
}
export const keyOf = (n) => `${n.date}|${n.period ?? ""}|${n.subject}|${n.content}`;

// 연결한 파일 손잡이는 이 기기의 IndexedDB에만 보관합니다.
const db = () => new Promise((res, rej) => {
  const r = indexedDB.open("classlog-filesync", 1);
  r.onupgradeneeded = () => r.result.createObjectStore("h");
  r.onsuccess = () => res(r.result);
  r.onerror = () => rej(r.error);
});
const idb = async (mode, fn) => {
  const d = await db();
  return new Promise((res, rej) => {
    const q = fn(d.transaction("h", mode).objectStore("h"));
    q.onsuccess = () => res(q.result);
    q.onerror = () => rej(q.error);
  });
};
export const loadHandle = (uid) => idb("readonly", (s) => s.get(uid)).catch(() => null);
export const saveHandle = (uid, h) => idb("readwrite", (s) => s.put(h, uid));
export const dropHandle = (uid) => idb("readwrite", (s) => s.delete(uid)).catch(() => {});

export const permission = async (h, ask) => {
  const o = { mode: "readwrite" };
  if ((await h.queryPermission(o)) === "granted") return true;
  return ask ? (await h.requestPermission(o)) === "granted" : false;
};
export async function writeTo(h, text) {
  const w = await h.createWritable();
  await w.write(text);
  await w.close();
}
export const pickNew = () => window.showSaveFilePicker({ suggestedName: "쉬는 시간 기록장.json", types: TYPES });
export const pickExisting = async () => (await window.showOpenFilePicker({ types: TYPES, multiple: false }))[0];
