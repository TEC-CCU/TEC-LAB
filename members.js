// Members page: the one login of the site, attendance, coming schedules and (for an admin) the member list.
// Attendance is private: members see only their own records, an admin sees all.
// Check-in and check-out times are set by Google's server, not by the phone or PC.
import { createStore } from "./calendar-store.js?v=4";

// Lab policy: option A starts at 9:00, option B at 10:00 ("hours" field in a member's Firestore document).
// Without that field, 10:00 is used. Arriving up to GRACE minutes after the start is not late.
const START = { A: 9 * 60, B: 10 * 60 }, GRACE = 10;
const MAX_OPEN = 14 * 60;   // minutes: a check-in older than this was forgotten

const $ = id => document.getElementById(id);
const ZH = document.documentElement.lang === "zh-Hant";
const t = (en, zh) => ZH ? zh : en;   // English page text, Chinese page text
const MIN = 60000, DAY = 1440;
const tw = ms => new Date(ms + 8 * 60 * MIN).toISOString();   // Taiwan time, as text
const dayOf = ms => tw(ms).slice(0, 10);
const clock = ms => tw(ms).slice(11, 16);
const midnight = day => Date.parse(day + "T00:00:00+08:00");
const nice = (day, o) => new Intl.DateTimeFormat(ZH ? "zh-TW" : "en-GB", { timeZone: "UTC", ...o }).format(Date.parse(day + "T00:00:00Z"));
const shortDay = d => nice(d, { weekday: "short", day: "numeric", month: "short" });
const span = m => t(`${Math.floor(m / 60)} h ${String(Math.round(m) % 60).padStart(2, "0")} min`, `${Math.floor(m / 60)} 小時 ${String(Math.round(m) % 60).padStart(2, "0")} 分`);

let user = null, month = dayOf(Date.now()).slice(0, 7), records = [], open = [], events = [], members = [], only = "", editing = null, busy = false;
let stops = [], stopMonth = () => {};

function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
}
function button(cls, text, onclick) { const b = el("button", cls, text); b.type = "button"; b.onclick = onclick; return b; }
function notice(text) { $("notice").textContent = text; $("notice").hidden = !text; }
function failed(e) {
    console.error(e);
    notice(e.code === "permission-denied"
        ? t("Attendance is not switched on yet. Please ask Dr. Dahiya to update the Firestore rules.", "出勤功能尚未開放，請聯絡 Dr. Dahiya 更新 Firestore 規則。")
        : t("Something went wrong. Please check your internet connection and reload the page.", "發生錯誤，請檢查網路連線並重新整理頁面。"));
}

const forgotten = r => !r.end && (Date.now() - r.start) / MIN > MAX_OPEN;
const minutes = r => r.end ? (r.end - r.start) / MIN : forgotten(r) ? 0 : Math.max(0, (Date.now() - r.start) / MIN);

// Total length of time ranges, counting overlaps once.
function union(ranges) {
    let total = 0, end = -Infinity;
    for (const [a, b] of ranges.filter(([a, b]) => b > a).sort((x, y) => x[0] - y[0])) {
        total += Math.max(0, b - Math.max(a, end));
        end = Math.max(end, b);
    }
    return total;
}
const toMin = s => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5));
function happensOn(e, day) {
    if (e.until) return day >= e.start && day <= e.until && (Date.parse(day) - Date.parse(e.start)) % (7 * DAY * MIN) === 0;
    return day >= e.start && day <= e.end;
}
const plansOn = (uid, day) => events.filter(e => e.uid === uid && (e.type === "class" || e.type === "leave") && happensOn(e, day));

// One person's day: records of that day plus classes and leave from the calendar.
function dayInfo(uid, day, recs, hours) {
    const base = midnight(day);
    const lab = recs.map(r => { const a = (r.start - base) / MIN; return [a, a + minutes(r)]; });
    const plans = plansOn(uid, day);
    const classes = plans.filter(e => e.type === "class" && e.from).map(e => [toMin(e.from), toMin(e.to)]);
    const first = Math.min(...recs.map(r => (r.start - base) / MIN));
    const limit = START[hours] ?? START.B, weekday = new Date(day + "T00:00:00Z").getUTCDay();
    const excused = plans.some(e => !e.from || (toMin(e.from) < first && toMin(e.to) > limit));
    return { lab: union(lab), all: union([...lab, ...classes]), late: weekday > 0 && weekday < 6 && first >= limit + GRACE + 1 && !excused, plans };
}
function byDay(recs) {
    const m = new Map();
    for (const r of [...recs].sort((a, b) => a.start - b.start)) m.set(dayOf(r.start), [...(m.get(dayOf(r.start)) ?? []), r]);
    return m;
}
function monthDays() {
    const list = [], today = dayOf(Date.now());
    for (let ms = Date.parse(month + "-01T00:00:00Z"); ; ms += DAY * MIN) {
        const d = new Date(ms).toISOString().slice(0, 10);
        if (d.slice(0, 7) !== month || d > today) return list;
        list.push(d);
    }
}
function summary(uid, recs, hours) {
    const days = byDay(recs), s = { days: days.size, lab: 0, all: 0, late: 0 };
    for (const d of monthDays()) {
        const i = dayInfo(uid, d, days.get(d) ?? [], hours);
        s.lab += i.lab;
        s.all += i.all;
        if (days.has(d) && i.late) s.late++;
    }
    return s;
}
const people = () => {
    const m = new Map(records.map(r => [r.uid, { uid: r.uid, name: r.name }]));
    for (const p of m.values()) p.hours = p.uid === user.uid ? user.hours : members.find(x => x.name === p.name)?.hours;
    return [...m.values()].sort((a, b) => a.name.localeCompare(b.name));
};

function renderNow() {
    const mine = open.filter(r => r.uid === user.uid && !forgotten(r)).sort((a, b) => a.start - b.start)[0];
    const old = open.filter(r => r.uid === user.uid && forgotten(r));
    $("now").classList.toggle("in", !!mine);
    $("state").textContent = mine ? t("You are checked in", "您已簽到") : t("You are not checked in", "您尚未簽到");
    $("detail").textContent = mine ? t(`Since ${clock(mine.start)}, ${span(minutes(mine))} so far`, `${clock(mine.start)} 簽到，目前 ${span(minutes(mine))}`)
        : nice(dayOf(Date.now()), { weekday: "long", day: "numeric", month: "long" });
    $("punch").textContent = mine ? t("Check out", "簽退") : t("Check in", "簽到");
    $("punch").disabled = busy;
    $("punch").onclick = async () => {
        busy = true;
        renderNow();
        try { if (mine) await store.checkOut(mine.id); else await store.checkIn({ uid: user.uid, name: user.name, month: dayOf(Date.now()).slice(0, 7) }); notice(""); }
        catch (e) { failed(e); }
        busy = false;
        renderNow();
    };
    $("forgot").hidden = !old.length;
    $("forgot").textContent = old.length ? t("No check-out on ", "未簽退日期：") + old.map(r => shortDay(dayOf(r.start))).join(t(", ", "、")) + t(". Please tell Dr. Dahiya the time you left.", "。請告知 Dr. Dahiya 您離開的時間。") : "";
}

const TYPES = { class: t("Class", "上課"), meeting: t("Meeting", "會議"), lab: t("Lab work", "實驗室工作"), leave: t("Leave / Away", "請假／外出"), other: t("Other", "其他") };
function renderUpcoming() {
    const today = dayOf(Date.now()), list = [], seen = new Set();
    for (let i = 0; i <= 14; i++) {
        const day = dayOf(Date.now() + i * DAY * MIN);
        for (const e of events.filter(e => !seen.has(e.id) && happensOn(e, day)).sort((a, b) => a.from.localeCompare(b.from))) { seen.add(e.id); list.push([e, day]); }
    }
    $("upcoming").replaceChildren(...(list.length ? list.slice(0, 8).map(([e, day]) => {
        const box = el("div", `item t-${e.type}`);
        box.append(el("span", "tag", TYPES[e.type] ?? ""), el("strong", "", e.title), el("p", "", `${day === today ? t("Today", "今天") : shortDay(day)}${e.from ? ` ${e.from}–${e.to}` : ""} · ${e.name}`));
        return box;
    }) : [el("p", "muted", t("Nothing in the next two weeks.", "未來兩週沒有行程。"))]));
}

function row(cells, head) {
    const tr = el("tr");
    for (const c of cells) { const td = el(head ? "th" : "td"); if (c instanceof Node) td.append(c); else td.textContent = c; tr.append(td); }
    return tr;
}

function render() {
    if (!user?.approved) return;
    renderNow();
    renderUpcoming();
    renderPeople();
    const [y, m] = month.split("-");
    $("monthTitle").textContent = nice(`${y}-${m}-01`, { month: "long", year: "numeric" });
    $("next").disabled = month >= dayOf(Date.now()).slice(0, 7);
    $("adminBox").hidden = !user.admin;
    if (user.admin) {
        const inside = open.filter(r => !forgotten(r)).sort((a, b) => a.start - b.start), left = open.filter(forgotten);
        $("inside").replaceChildren(...(inside.length ? inside.map(r => el("span", "person", `${r.name} · ${clock(r.start)}`)) : [el("p", "muted", t("Nobody is checked in.", "目前沒有人簽到。"))]));
        $("missing").hidden = !left.length;
        $("missing").replaceChildren(el("strong", "", t("Forgotten check-outs: ", "忘記簽退：")), ...left.map(r => button("b", `${r.name}, ${shortDay(dayOf(r.start))}`, () => openForm(r))));
        const list = people();
        if (only && !list.some(p => p.uid === only)) only = "";
        $("sum").replaceChildren(...list.map(p => {
            const s = summary(p.uid, records.filter(r => r.uid === p.uid), p.hours);
            const tr = row([p.name, p.hours ?? "–", s.days, span(s.lab), span(s.all), s.late]);
            return tr;
        }));
        $("sumEmpty").hidden = list.length > 0;
        $("who2").replaceChildren(new Option(t("Everyone", "所有人"), ""), ...list.map(p => new Option(p.name, p.uid)));
        $("who2").value = only;
    } else {
        const s = summary(user.uid, records, user.hours);
        $("mine").textContent = t(`${s.days} day${s.days === 1 ? "" : "s"} · ${span(s.lab)} in the lab · ${span(s.all)} with classes`, `${s.days} 天 · 在實驗室 ${span(s.lab)} · 含上課 ${span(s.all)}`)
            + (s.late ? t(` · ${s.late} late`, ` · 遲到 ${s.late} 次`) : "");
    }
    $("mine").hidden = user.admin;
    const shown = records.filter(r => !only || r.uid === only).sort((a, b) => b.start - a.start);
    const hoursOf = new Map(people().map(p => [p.uid, p.hours]));
    $("rows").replaceChildren(...shown.map(r => {
        const day = dayOf(r.start), same = records.filter(x => x.uid === r.uid && dayOf(x.start) === day), info = dayInfo(r.uid, day, same, hoursOf.get(r.uid));
        const notes = [];
        if (info.late && same.every(x => x.start >= r.start)) notes.push(t("Late", "遲到"));
        if (forgotten(r)) notes.push(t("No check-out", "未簽退"));
        if (r.edited) notes.push(t("Corrected", "已更正"));
        for (const e of info.plans) notes.push((e.type === "class" ? t("Class", "上課") : t("Leave", "請假")) + (e.from ? ` ${e.from}–${e.to}` : ""));
        const cells = [shortDay(day), r.name, clock(r.start), r.end ? clock(r.end) + (dayOf(r.end) > day ? " (+1)" : "") : "–", span(minutes(r)), notes.join(", ")];
        if (!user.admin) cells.splice(1, 1);
        else cells.push(button("b", t("Correct", "更正"), () => openForm(r)));
        return row(cells);
    }));
    for (const id of ["nameHead", "editHead"]) $(id).hidden = !user.admin;
    $("rowsEmpty").hidden = shown.length > 0;
}

// ---- Member list (admin)
function renderPeople() {
    $("peopleBox").hidden = !user.admin;
    $("people").replaceChildren(...[...members].sort((a, b) => String(a.name).localeCompare(String(b.name))).map(p =>
        row([p.name ?? "", p.email, p.hours ?? "–", p.role === "admin" ? t("Admin", "管理員") : t("Member", "成員"), button("b", t("Edit", "編輯"), () => openMember(p))])));
}
const mf = $("mForm").elements;
let member = null;
async function loadMembers() { const u = user, list = await store.listMembers(); if (user === u) { members = list; render(); } }
function openMember(p) {
    member = p ?? null;
    const me = p?.email === user.email.toLowerCase();
    $("mErr").textContent = "";
    $("mTitle").textContent = p ? t("Edit member", "編輯成員") : t("Add member", "新增成員");
    mf.name.value = p?.name ?? "";
    mf.email.value = p?.email ?? "";
    mf.email.disabled = !!p;
    mf.hours.value = p?.hours ?? "";
    mf.admin.checked = p?.role === "admin";
    mf.admin.disabled = me;
    $("mDel").hidden = !p || me;
    $("mDel").textContent = t("Remove", "移除");
    delete $("mDel").dataset.sure;
    $("mDlg").showModal();
}
$("addMember").onclick = () => openMember();
$("mCancel").onclick = () => $("mDlg").close();
$("mForm").onsubmit = async ev => {
    ev.preventDefault();
    const name = mf.name.value.trim(), email = mf.email.value.trim().toLowerCase();
    $("mErr").textContent = !name ? t("Please write the name.", "請填寫姓名。")
        : !/^[^@\s\/]+@[^@\s\/]+\.[^@\s\/]+$/.test(email) ? t("Please check the email address.", "請檢查電子郵件地址。")
        : !member && members.some(p => p.email === email) ? t("This email is already on the list.", "此電子郵件已在名單中。") : "";
    if ($("mErr").textContent) return;
    const data = { name };
    if (mf.hours.value) data.hours = mf.hours.value;
    if (mf.admin.checked) data.role = "admin";
    try { await store.saveMember(email, data); await loadMembers(); $("mDlg").close(); }
    catch (e) { console.error(e); $("mErr").textContent = t("Could not save. Please try again.", "無法儲存，請再試一次。"); }
};
$("mDel").onclick = async () => {
    if (!$("mDel").dataset.sure) { $("mDel").dataset.sure = "1"; $("mDel").textContent = t("Really remove?", "確定移除？"); return; }
    try { await store.removeMember(member.email); await loadMembers(); $("mDlg").close(); }
    catch (e) { console.error(e); $("mErr").textContent = t("Could not remove. Please try again.", "無法移除，請再試一次。"); }
};

// ---- Corrections (admin)
const form = $("form"), f = form.elements;
const local = ms => ms ? tw(ms).slice(0, 16) : "";
function openForm(r) {
    editing = r;
    $("err").textContent = "";
    $("dlgName").textContent = r.name;
    f.start.value = local(r.start);
    f.end.value = local(r.end);
    $("del").textContent = t("Delete", "刪除");
    delete $("del").dataset.sure;
    $("dlg").showModal();
}
form.onsubmit = async ev => {
    ev.preventDefault();
    const start = Date.parse(f.start.value + ":00+08:00"), end = f.end.value ? Date.parse(f.end.value + ":00+08:00") : null;
    $("err").textContent = !start ? t("Please choose the check-in time.", "請選擇簽到時間。")
        : Math.max(start, end ?? 0) > Date.now() + MIN ? t("The time cannot be in the future.", "時間不能晚於現在。")
        : end !== null && !(end > start) ? t("Check-out must be after check-in.", "簽退時間必須晚於簽到時間。")
        : end !== null && end - start > 24 * 60 * MIN ? t("That is more than 24 hours. Please check the dates.", "超過 24 小時，請檢查日期。") : "";
    if ($("err").textContent) return;
    try { await store.fixAttendance(editing.id, { start, end, month: dayOf(start).slice(0, 7) }); $("dlg").close(); }
    catch (e) { console.error(e); $("err").textContent = t("Could not save. Please try again.", "無法儲存，請再試一次。"); }
};
$("del").onclick = async () => {
    if (!$("del").dataset.sure) { $("del").dataset.sure = "1"; $("del").textContent = t("Really delete?", "確定刪除？"); return; }
    try { await store.removeAttendance(editing.id); $("dlg").close(); }
    catch (e) { console.error(e); $("err").textContent = t("Could not delete. Please try again.", "無法刪除，請再試一次。"); }
};
$("cancel").onclick = () => $("dlg").close();

// ---- Download for Excel (admin)
$("csv").onclick = () => {
    const safe = v => { let s = String(v ?? ""); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return `"${s.replaceAll('"', '""')}"`; };
    const lines = [["Name", "Date", "Check in", "Check out", "Hours", "Late", "Corrected"]];
    const hoursOf = new Map(people().map(p => [p.uid, p.hours]));
    for (const r of [...records].sort((a, b) => a.name.localeCompare(b.name) || a.start - b.start)) {
        const day = dayOf(r.start), same = records.filter(x => x.uid === r.uid && dayOf(x.start) === day);
        const late = dayInfo(r.uid, day, same, hoursOf.get(r.uid)).late && same.every(x => x.start >= r.start);
        lines.push([r.name, day, clock(r.start), r.end ? tw(r.end).slice(0, 16).replace("T", " ") : "", (r.end ? minutes(r) / 60 : 0).toFixed(2), late ? "yes" : "", r.edited ? "yes" : ""]);
    }
    const a = el("a");
    a.href = URL.createObjectURL(new Blob(["\ufeff" + lines.map(l => l.map(safe).join(",")).join("\r\n")], { type: "text/csv" }));
    a.download = `attendance-${month}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
};

function watchMonth() {
    stopMonth();
    records = [];
    stopMonth = store.watchAttendance(user.admin ? null : user.uid, month, list => { records = list; render(); }, failed);
    stopEvents();
    stopEvents = store.watch(month + "-01", list => { events = list; render(); }, e => console.error(e));
    render();
}
let stopEvents = () => {};
function step(n) {
    const [y, m] = month.split("-").map(Number);
    month = new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
    watchMonth();
}
$("prev").onclick = () => step(-1);
$("next").onclick = () => step(1);
$("who2").onchange = () => { only = $("who2").value; render(); };

const store = createStore();
if (store) {
    store.onUser(async u => {
        for (const s of stops) s();
        stops = [];
        stopMonth();
        stopEvents();
        user = u;
        records = [];
        open = [];
        members = [];
        only = "";
        $("loginBar").hidden = !!u;
        $("memberBar").hidden = !u;
        $("page").hidden = !u?.approved;
        $("who").textContent = u?.approved ? t("Hello, ", "您好，") + u.name : "";
        if (u?.failed) return notice(t("Could not check your membership. Please reload the page and try again.", "無法確認您的成員身分，請重新整理頁面後再試一次。"));
        if (u && !u.approved) return notice(u.email + t(" is not on the lab member list yet. Please ask Dr. Dahiya to add it.", " 尚未列入實驗室成員名單，請聯絡 Dr. Dahiya 新增。"));
        notice("");
        if (!u) return;
        stops.push(store.watchOpen(u.admin ? null : u.uid, list => { open = list; render(); }, failed));
        watchMonth();
        if (u.admin) try { await loadMembers(); } catch (e) { console.error(e); }
    });
    setInterval(() => { if (!$("dlg").open && !$("mDlg").open && document.activeElement !== $("who2")) render(); }, 30000);
    $("login").onclick = async () => {
        try { await store.login(); }
        catch (e) {
            if (["auth/popup-closed-by-user", "auth/cancelled-popup-request"].includes(e.code)) return;
            console.error(e);
            notice(e.code === "auth/popup-blocked" ? t("Your browser blocked the login window. Please allow pop-ups for this site.", "瀏覽器封鎖了登入視窗，請允許本網站的彈出式視窗。") : t("Login did not work. Please try again.", "登入失敗，請再試一次。"));
        }
    };
    $("logout").onclick = () => store.logout();
}
