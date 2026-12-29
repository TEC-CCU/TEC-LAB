// Lab calendar page. Dates are "YYYY-MM-DD" and times "HH:MM", in Taiwan time.
import { createStore } from "./calendar-store.js";

const $ = id => document.getElementById(id);
const ZH = document.documentElement.lang === "zh-Hant";
const t = (en, zh) => ZH ? zh : en;   // English page text, Chinese page text
const TYPES = ZH
    ? { class: "上課", meeting: "會議", lab: "實驗室工作", leave: "請假／外出", other: "其他" }
    : { class: "Class", meeting: "Meeting", lab: "Lab work", leave: "Leave / Away", other: "Other" };
const DAY = 86400000;
const toMs = s => Date.parse(s + "T00:00:00Z");
const toStr = ms => new Date(ms).toISOString().slice(0, 10);
const addDays = (s, n) => toStr(toMs(s) + n * DAY);
const nice = (s, opts) => new Intl.DateTimeFormat(ZH ? "zh-TW" : "en-GB", { timeZone: "UTC", ...opts }).format(toMs(s));
const shortDay = s => nice(s, { weekday: "short", day: "numeric", month: "short" });
const todayStr = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Taipei", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

let selected = todayStr();
let month = selected.slice(0, 7);
let events = [], loaded = false, user = null, editing = null, stopWatch = () => {};
const hiddenTypes = new Set();

function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
}
function button(cls, text, onclick) {
    const b = el("button", cls, text);
    b.type = "button";
    b.onclick = onclick;
    return b;
}
function notice(text) { $("notice").textContent = text; $("notice").hidden = !text; }

function happensOn(e, day) {
    if (e.until) return day >= e.start && day <= e.until && (toMs(day) - toMs(e.start)) % (7 * DAY) === 0;
    return day >= e.start && day <= e.end;
}
const eventsOn = day => events.filter(e => !hiddenTypes.has(e.type) && happensOn(e, day))
    .sort((a, b) => a.from.localeCompare(b.from) || a.title.localeCompare(b.title));
const canEdit = e => !!user?.approved && (user.admin || e.uid === user.uid);

// First day, from today on, when a schedule happens.
function nextDay(e) {
    const today = todayStr();
    if (e.start >= today) return e.start;
    if (!e.until) return today;
    const left = (toMs(today) - toMs(e.start)) % (7 * DAY);
    return left ? addDays(today, 7 - left / DAY) : today;
}

function gridStart() {
    const first = month + "-01";
    return addDays(first, -new Date(toMs(first)).getUTCDay());
}

function renderPickers() {
    const [y, m] = month.split("-").map(Number), now = Number(todayStr().slice(0, 4));
    if (!$("pickMonth").options.length)
        for (let i = 1; i <= 12; i++) $("pickMonth").add(new Option(nice(`2026-${String(i).padStart(2, "0")}-01`, { month: "long" }), i));
    const years = [];
    for (let i = Math.min(now - 3, y); i <= Math.max(now + 5, y); i++) years.push(i);
    if ($("pickYear").options.length !== years.length || !years.includes(Number($("pickYear").options[0]?.value)))
        $("pickYear").replaceChildren(...years.map(i => new Option(t(String(i), i + "年"), i)));
    $("pickMonth").value = m;
    $("pickYear").value = y;
}

function render() {
    renderPickers();
    const focused = document.activeElement?.dataset?.day;
    const start = gridStart(), today = todayStr();
    const cells = [];
    for (let i = 0; i < 42; i++) {
        const day = addDays(start, i);
        if (i === 35 && day.slice(0, 7) !== month) break;
        const list = eventsOn(day);
        const c = button("day", undefined, () => {
            selected = day;
            if (day.slice(0, 7) !== month) goTo(day.slice(0, 7)); else render();
        });
        c.dataset.day = day;
        c.classList.toggle("out", day.slice(0, 7) !== month);
        c.classList.toggle("weekend", i % 7 === 0 || i % 7 === 6);
        c.classList.toggle("today", day === today);
        c.classList.toggle("sel", day === selected);
        c.setAttribute("aria-pressed", day === selected);
        c.setAttribute("aria-label", nice(day, { day: "numeric", month: "long" }) + t(`, ${list.length} schedule${list.length === 1 ? "" : "s"}`, `，${list.length} 個行程`));
        c.append(el("span", "num", Number(day.slice(8))));
        const shown = list.length > 3 ? 2 : 3;
        for (const e of list.slice(0, shown)) c.append(el("span", `chip t-${e.type}`, `${e.name}: ${e.title}`));
        if (list.length > shown) c.append(el("span", "more", `+${list.length - shown}`));
        cells.push(c);
    }
    $("grid").replaceChildren(...cells);
    if (focused) $("grid").querySelector(`[data-day="${focused}"]`)?.focus();
    renderDay();
    renderUpcoming();
    renderNew();
}

function renderDay() {
    $("dayTitle").textContent = nice(selected, { weekday: "long", day: "numeric", month: "long" });
    const items = eventsOn(selected).map(e => {
        const box = el("div", `item t-${e.type}`);
        box.append(el("span", "tag", TYPES[e.type]), el("strong", "", e.title), el("p", "", e.name));
        let when = e.from ? `${e.from}–${e.to}` : t("All day", "全天");
        if (e.end > e.start) when += t(", ", "，") + nice(e.start, { day: "numeric", month: "short" }) + t(" to ", " 至 ") + nice(e.end, { day: "numeric", month: "short" });
        if (e.until) when += t(", every week until ", "，每週重複至 ") + nice(e.until, { day: "numeric", month: "short", year: "numeric" });
        box.append(el("p", "", when));
        if (canEdit(e)) {
            const del = button("b b-danger", t("Delete", "刪除"), async () => {
                if (del.dataset.sure !== "1") {
                    del.dataset.sure = "1";
                    del.textContent = e.until ? t("Delete all weeks?", "刪除所有週次？") : t("Really delete?", "確定刪除？");
                    return;
                }
                del.disabled = true;
                try { await store.remove(e.id); notice(""); }
                catch (err) { console.error(err); notice(t("Could not delete the schedule. Please try again.", "無法刪除行程，請再試一次。")); render(); }
            });
            box.append(button("b", t("Edit", "編輯"), () => openForm(e)), del);
        }
        return box;
    });
    if (!items.length) items.push(el("p", "muted", t("No schedule on this day.", "這一天沒有行程。")));
    if (user?.approved) items.push(button("b wide", t("Add on this day", "在這一天新增"), () => openForm()));
    $("dayList").replaceChildren(...items);
}

// One line that opens the day of a schedule.
function row(e, day) {
    const b = button(`row t-${e.type}`, undefined, () => { selected = day; goTo(day.slice(0, 7)); });
    const text = el("span", "rowText");
    text.append(el("strong", "", e.title), el("span", "", `${shortDay(day)}${e.from ? " " + e.from : ""} · ${e.name}`));
    b.append(el("span", "dot"), text);
    return b;
}

function renderUpcoming() {
    const today = todayStr(), limit = addDays(today, 14);
    const list = events.filter(e => e.last >= today && !hiddenTypes.has(e.type)).map(e => [e, nextDay(e)])
        .filter(([, day]) => day <= limit)
        .sort((a, b) => a[1].localeCompare(b[1]) || a[0].from.localeCompare(b[0].from)).slice(0, 5);
    $("upcoming").replaceChildren(...(list.length ? list.map(([e, day]) => row(e, day))
        : [el("p", "muted", t("Nothing in the next two weeks.", "未來兩週沒有行程。"))]));
}

// "New" list for members: schedules by others that this browser has not shown before.
const SEEN = "tecCalendarSeen";
const comingIds = () => events.filter(e => e.last >= todayStr()).map(e => e.id);
function readSeen() { try { return JSON.parse(localStorage.getItem(SEEN)); } catch { return null; } }
function saveSeen() { try { localStorage.setItem(SEEN, JSON.stringify(comingIds())); } catch { /* storage is off */ } }
function renderNew() {
    let list = [];
    if (loaded && user?.approved) {
        const seen = readSeen();
        if (!Array.isArray(seen)) saveSeen();
        else list = events.filter(e => e.last >= todayStr() && e.uid !== user.uid && !seen.includes(e.id));
    }
    $("newBox").hidden = !list.length;
    $("newCount").textContent = list.length;
    $("newList").replaceChildren(...list.slice(0, 8).map(e => row(e, nextDay(e))));
}
$("markRead").onclick = () => { saveSeen(); renderNew(); };

function renderTypes() {
    $("types").replaceChildren(...Object.entries(TYPES).map(([k, name]) => {
        const b = button(`type t-${k}`, undefined, () => {
            if (!hiddenTypes.delete(k)) hiddenTypes.add(k);
            renderTypes();
            render();
            $("types").querySelector(`.t-${k}`).focus();
        });
        b.setAttribute("aria-pressed", !hiddenTypes.has(k));
        b.append(el("span", "dot"), name);
        return b;
    }));
}

function renderUser() {
    $("loginBar").hidden = !!user;
    $("logout").hidden = !user;
    $("add").hidden = $("attendance").hidden = !user?.approved;
    $("who").textContent = user?.approved ? t("Hello, ", "您好，") + user.name : "";
    if (user?.failed) notice(t("Could not check your membership. Please reload the page and try again.", "無法確認您的成員身分，請重新整理頁面後再試一次。"));
    else if (user && !user.approved) notice(user.email + t(" is not on the lab member list yet. Please ask Dr. Dahiya to add it.", " 尚未列入實驗室成員名單，請聯絡 Dr. Dahiya 新增。"));
    else notice("");
    render();
}

const form = $("form"), f = form.elements;
function syncForm() {
    const allDay = f.allDay.checked;
    if (f.weekly.checked) f.end.value = f.start.value;
    $("timeBox").hidden = allDay;
    $("endBox").hidden = !allDay || f.weekly.checked;
    $("startLbl").textContent = $("endBox").hidden ? t("Date", "日期") : t("First day", "第一天");
    $("untilBox").hidden = !f.weekly.checked;
}
function openForm(e) {
    editing = e || null;
    form.reset();
    $("err").textContent = "";
    $("dlgTitle").textContent = e ? t("Edit schedule", "編輯行程") : t("Add schedule", "新增行程");
    f.title.value = e?.title ?? "";
    f.type.value = e?.type ?? "class";
    f.start.value = e?.start ?? selected;
    f.end.value = e?.end ?? selected;
    f.allDay.checked = e ? !e.from : false;
    f.from.value = e?.from || "09:00";
    f.to.value = e?.to || "10:00";
    f.weekly.checked = !!e?.until;
    f.until.value = e?.until || addDays(f.start.value, 7 * 17);
    syncForm();
    $("dlg").showModal();
}
function readForm() {
    const allDay = f.allDay.checked, weekly = f.weekly.checked;
    const d = { title: f.title.value.trim(), type: f.type.value, start: f.start.value };
    d.end = allDay && !weekly ? f.end.value : d.start;
    d.from = allDay ? "" : f.from.value.slice(0, 5);
    d.to = allDay ? "" : f.to.value.slice(0, 5);
    d.until = weekly ? f.until.value : "";
    d.last = d.until || d.end;
    if (!d.title) return t("Please write a title.", "請填寫標題。");
    if (!d.start || !d.end || (weekly && !d.until)) return t("Please choose the date.", "請選擇日期。");
    if ([d.start, d.last].some(x => x.length !== 10 || x < "2000-01-01")) return t("Please check the year.", "請檢查年份。");
    if (d.end < d.start) return t("The last day is before the first day.", "最後一天早於第一天。");
    if (weekly && d.until < d.start) return t("\"Repeat until\" is before the date.", "「重複至」早於開始日期。");
    if (!allDay && (!d.from || !d.to)) return t("Please choose the time.", "請選擇時間。");
    if (!allDay && d.to <= d.from) return t("The end time must be after the start time.", "結束時間必須晚於開始時間。");
    return d;
}

form.oninput = syncForm;
form.onsubmit = async ev => {
    ev.preventDefault();
    const d = readForm();
    if (typeof d === "string") { $("err").textContent = d; return; }
    $("err").textContent = "";
    $("save").disabled = true;
    try {
        if (editing) await store.update(editing.id, d);
        else await store.add({ ...d, uid: user.uid, name: user.name });
        $("dlg").close();
        selected = d.start;
        goTo(d.start.slice(0, 7));
    } catch (e) {
        console.error(e);
        $("err").textContent = t("Could not save. Please check your internet connection and try again.", "無法儲存，請檢查網路連線後再試一次。");
    } finally { $("save").disabled = false; }
};
$("cancel").onclick = () => $("dlg").close();
$("add").onclick = () => openForm();

function goTo(m) {
    const moved = m !== month;
    month = m;
    if (selected.slice(0, 7) !== m) selected = m === todayStr().slice(0, 7) ? todayStr() : m + "-01";
    render();
    if (moved) watch();
}
function step(n) {
    const [y, m] = month.split("-").map(Number);
    goTo(new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7));
}
$("prev").onclick = () => step(-1);
$("next").onclick = () => step(1);
$("today").onclick = () => { selected = todayStr(); goTo(selected.slice(0, 7)); };
$("pickMonth").onchange = $("pickYear").onchange = () => goTo(`${$("pickYear").value}-${$("pickMonth").value.padStart(2, "0")}`);

function watch() {
    stopWatch();
    if (!store) return;
    const from = gridStart() < todayStr() ? gridStart() : todayStr();
    stopWatch = store.watch(from, list => { events = list; loaded = true; render(); },
        e => { console.error(e); notice(t("Could not load the calendar. Please reload the page.", "無法載入行事曆，請重新整理頁面。")); });
}

const store = createStore();
renderTypes();
render();
if (store) {
    watch();
    store.onUser(u => { user = u; renderUser(); });
    $("login").onclick = async () => {
        try { await store.login(); }
        catch (e) {
            if (["auth/popup-closed-by-user", "auth/cancelled-popup-request"].includes(e.code)) return;
            console.error(e);
            notice(e.code === "auth/popup-blocked" ? t("Your browser blocked the login window. Please allow pop-ups for this site.", "瀏覽器封鎖了登入視窗，請允許本網站的彈出式視窗。") : t("Login did not work. Please try again.", "登入失敗，請再試一次。"));
        }
    };
    $("logout").onclick = () => store.logout();
} else {
    notice(t("The calendar is being set up. Please come back soon.", "行事曆設定中，請稍後再來。"));
}
