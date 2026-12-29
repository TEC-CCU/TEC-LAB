// Lab calendar page. Dates are "YYYY-MM-DD" and times "HH:MM", in Taiwan time.
import { createStore } from "./calendar-store.js";

const $ = id => document.getElementById(id);
const TYPES = { class: "Class", meeting: "Meeting", lab: "Lab work", leave: "Leave / Away", other: "Other" };
const DAY = 86400000;
const toMs = s => Date.parse(s + "T00:00:00Z");
const toStr = ms => new Date(ms).toISOString().slice(0, 10);
const addDays = (s, n) => toStr(toMs(s) + n * DAY);
const nice = (s, opts) => new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", ...opts }).format(toMs(s));
const todayStr = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Taipei", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

let selected = todayStr();
let month = selected.slice(0, 7);
let events = [], user = null, editing = null, stopWatch = () => {};

function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
}
function notice(text) { $("notice").textContent = text; $("notice").hidden = !text; }

function happensOn(e, day) {
    if (e.until) return day >= e.start && day <= e.until && (toMs(day) - toMs(e.start)) % (7 * DAY) === 0;
    return day >= e.start && day <= e.end;
}
const eventsOn = day => events.filter(e => happensOn(e, day))
    .sort((a, b) => a.from.localeCompare(b.from) || a.title.localeCompare(b.title));
const canEdit = e => !!user?.approved && (user.admin || e.uid === user.uid);

function gridStart() {
    const first = month + "-01";
    return addDays(first, -new Date(toMs(first)).getUTCDay());
}

function render() {
    $("month").textContent = nice(month + "-01", { month: "long", year: "numeric" });
    const focused = document.activeElement?.dataset?.day;
    const start = gridStart(), today = todayStr();
    const cells = [];
    for (let i = 0; i < 42; i++) {
        const day = addDays(start, i);
        if (i === 35 && day.slice(0, 7) !== month) break;
        const list = eventsOn(day);
        const c = el("button", "day");
        c.type = "button";
        c.dataset.day = day;
        c.classList.toggle("out", day.slice(0, 7) !== month);
        c.classList.toggle("today", day === today);
        c.classList.toggle("sel", day === selected);
        c.setAttribute("aria-pressed", day === selected);
        c.setAttribute("aria-label", `${nice(day, { day: "numeric", month: "long" })}, ${list.length} schedule${list.length === 1 ? "" : "s"}`);
        c.append(el("span", "num", Number(day.slice(8))));
        const shown = list.length > 3 ? 2 : 3;
        for (const e of list.slice(0, shown)) c.append(el("span", `chip t-${e.type}`, `${e.name}: ${e.title}`));
        if (list.length > shown) c.append(el("span", "more", `+${list.length - shown}`));
        c.onclick = () => { selected = day; render(); };
        cells.push(c);
    }
    $("grid").replaceChildren(...cells);
    if (focused) $("grid").querySelector(`[data-day="${focused}"]`)?.focus();
    renderDay();
}

function renderDay() {
    $("dayTitle").textContent = nice(selected, { weekday: "long", day: "numeric", month: "long" });
    const items = eventsOn(selected).map(e => {
        const box = el("div", "item");
        box.append(el("span", `tag t-${e.type}`, TYPES[e.type]), el("strong", "", e.title), el("p", "", e.name));
        let when = e.from ? `${e.from}–${e.to}` : "All day";
        if (e.end > e.start) when += `, ${nice(e.start, { day: "numeric", month: "short" })} to ${nice(e.end, { day: "numeric", month: "short" })}`;
        if (e.until) when += `, every week until ${nice(e.until, { day: "numeric", month: "short", year: "numeric" })}`;
        box.append(el("p", "", when));
        if (canEdit(e)) {
            const edit = el("button", "b", "Edit"), del = el("button", "b b-danger", "Delete");
            edit.onclick = () => openForm(e);
            del.onclick = async () => {
                if (del.dataset.sure !== "1") {
                    del.dataset.sure = "1";
                    del.textContent = e.until ? "Delete all weeks?" : "Really delete?";
                    return;
                }
                del.disabled = true;
                try { await store.remove(e.id); notice(""); }
                catch (err) { console.error(err); notice("Could not delete the schedule. Please try again."); render(); }
            };
            box.append(edit, del);
        }
        return box;
    });
    $("dayList").replaceChildren(...(items.length ? items : [el("p", "muted", "No schedule on this day.")]));
}

function renderUser() {
    $("login").hidden = !!user;
    $("logout").hidden = !user;
    $("add").hidden = !user?.approved;
    $("who").textContent = user?.approved ? `Hello, ${user.name}` : "";
    if (user?.failed) notice("Could not check your membership. Please reload the page and try again.");
    else if (user && !user.approved) notice(`${user.email} is not on the lab member list yet. Please ask Dr. Dahiya to add it.`);
    else notice("");
    render();
}

const form = $("form"), f = form.elements;
function syncForm() {
    const allDay = f.allDay.checked;
    if (f.weekly.checked) f.end.value = f.start.value;
    $("timeBox").hidden = allDay;
    $("endBox").hidden = !allDay || f.weekly.checked;
    $("startLbl").textContent = $("endBox").hidden ? "Date" : "First day";
    $("untilBox").hidden = !f.weekly.checked;
}
function openForm(e) {
    editing = e || null;
    form.reset();
    $("err").textContent = "";
    $("dlgTitle").textContent = e ? "Edit schedule" : "Add schedule";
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
    if (!d.title) return "Please write a title.";
    if (!d.start || !d.end || (weekly && !d.until)) return "Please choose the date.";
    if ([d.start, d.last].some(x => x.length !== 10 || x < "2000-01-01")) return "Please check the year.";
    if (d.end < d.start) return "The last day is before the first day.";
    if (weekly && d.until < d.start) return "\"Repeat until\" is before the date.";
    if (!allDay && (!d.from || !d.to)) return "Please choose the time.";
    if (!allDay && d.to <= d.from) return "The end time must be after the start time.";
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
        if (month !== d.start.slice(0, 7)) goTo(d.start.slice(0, 7)); else render();
    } catch (e) {
        console.error(e);
        $("err").textContent = "Could not save. Please check your internet connection and try again.";
    } finally { $("save").disabled = false; }
};
$("cancel").onclick = () => $("dlg").close();
$("add").onclick = () => openForm();

function goTo(m) {
    month = m;
    if (selected.slice(0, 7) !== m) selected = m === todayStr().slice(0, 7) ? todayStr() : m + "-01";
    render();
    watch();
}
function step(n) {
    const [y, m] = month.split("-").map(Number);
    goTo(new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7));
}
$("prev").onclick = () => step(-1);
$("next").onclick = () => step(1);
$("today").onclick = () => { selected = todayStr(); goTo(selected.slice(0, 7)); };

function watch() {
    stopWatch();
    if (!store) return;
    stopWatch = store.watch(gridStart(), list => { events = list; render(); },
        e => { console.error(e); notice("Could not load the calendar. Please reload the page."); });
}

const store = createStore();
render();
if (store) {
    watch();
    store.onUser(u => { user = u; renderUser(); });
    $("login").onclick = async () => {
        try { await store.login(); }
        catch (e) {
            if (["auth/popup-closed-by-user", "auth/cancelled-popup-request"].includes(e.code)) return;
            console.error(e);
            notice(e.code === "auth/popup-blocked" ? "Your browser blocked the login window. Please allow pop-ups for this site." : "Login did not work. Please try again.");
        }
    };
    $("logout").onclick = () => store.logout();
} else {
    notice("The calendar is being set up. Please come back soon.");
}
