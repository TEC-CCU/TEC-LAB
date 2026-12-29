// Lab activities page: photos and short stories added by lab members.
import { createStore } from "./calendar-store.js?v=2";

const $ = id => document.getElementById(id);
const ZH = document.documentElement.lang === "zh-Hant";
const t = (en, zh) => ZH ? zh : en;   // English page text, Chinese page text
const nice = d => new Intl.DateTimeFormat(ZH ? "zh-TW" : "en-GB", { timeZone: "UTC", day: "numeric", month: "long", year: "numeric" }).format(Date.parse(d + "T00:00:00Z"));
const PAGE = 9, MAX_PHOTOS = 4, MAX_CHARS = 235000;   // one activity must stay under Firestore's 1 MB limit
let items = [], user = null, count = PAGE, stop = () => {}, viewing = null;

function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
}
function notice(text) { $("notice").textContent = text; $("notice").hidden = !text; }
const photosOf = a => (Array.isArray(a.photos) ? a.photos : []).filter(p => typeof p === "string" && p.startsWith("data:image/jpeg;base64,"));

function render() {
    $("list").replaceChildren(...items.map(a => {
        const card = el("article", "act"), photos = photosOf(a), body = el("div", "body");
        if (photos.length) {
            const b = el("button", "pic"), img = el("img");
            b.type = "button";
            b.setAttribute("aria-label", t("Open photos: ", "開啟照片：") + a.title);
            img.src = photos[0];
            img.alt = a.title;
            b.append(img);
            if (photos.length > 1) b.append(el("span", "count", t(`${photos.length} photos`, `${photos.length} 張照片`)));
            b.onclick = () => { viewing = { a, photos, i: 0 }; show(); $("view").showModal(); };
            card.append(b);
        }
        body.append(el("div", "date", nice(a.date)), el("h2", "", a.title));
        if (a.text) body.append(el("p", "text", a.text));
        body.append(el("p", "muted by", t("Added by ", "新增者：") + a.name));
        if (user?.approved && (user.admin || user.uid === a.uid)) {
            const del = el("button", "b b-danger", t("Delete", "刪除"));
            del.type = "button";
            del.onclick = async () => {
                if (!del.dataset.sure) { del.dataset.sure = "1"; del.textContent = t("Really delete?", "確定刪除？"); return; }
                del.disabled = true;
                try { await store.removeActivity(a.id); }
                catch (e) { console.error(e); notice(t("Could not delete. Please try again.", "無法刪除，請再試一次。")); render(); }
            };
            body.append(del);
        }
        card.append(body);
        return card;
    }));
    $("empty").hidden = items.length > 0;
    $("more").hidden = items.length < count;
}

function show() {
    const { a, photos, i } = viewing;
    $("big").src = photos[i];
    $("big").alt = a.title;
    $("vCount").textContent = `${i + 1} / ${photos.length}`;
    $("vPrev").disabled = $("vNext").disabled = photos.length < 2;
}
function turn(n) { viewing.i = (viewing.i + n + viewing.photos.length) % viewing.photos.length; show(); }
$("vPrev").onclick = () => turn(-1);
$("vNext").onclick = () => turn(1);
$("vClose").onclick = () => $("view").close();

// Makes a photo small enough to store. Drawing it again also removes hidden data such as GPS location.
async function shrink(file) {
    const bmp = await createImageBitmap(file);
    for (const [side, quality] of [[1280, 0.82], [1280, 0.7], [1080, 0.65], [900, 0.6], [720, 0.55], [560, 0.5]]) {
        const k = Math.min(1, side / Math.max(bmp.width, bmp.height)), c = document.createElement("canvas");
        c.width = Math.max(1, Math.round(bmp.width * k));
        c.height = Math.max(1, Math.round(bmp.height * k));
        const g = c.getContext("2d");
        g.fillStyle = "#fff";
        g.fillRect(0, 0, c.width, c.height);
        g.drawImage(bmp, 0, 0, c.width, c.height);
        const url = c.toDataURL("image/jpeg", quality);
        if (url.length <= MAX_CHARS) return url;
    }
    throw new Error("photo too large");
}

const form = $("form"), f = form.elements;
$("add").onclick = () => {
    form.reset();
    $("err").textContent = "";
    f.date.value = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Taipei", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
    $("dlg").showModal();
};
$("cancel").onclick = () => $("dlg").close();
form.onsubmit = async ev => {
    ev.preventDefault();
    const title = f.title.value.trim(), files = [...f.photos.files];
    const problem = !title ? t("Please write a title.", "請填寫標題。")
        : !/^20\d\d-\d\d-\d\d$/.test(f.date.value) ? t("Please choose the date.", "請選擇日期。")
        : !files.length ? t("Please choose at least one photo.", "請至少選擇一張照片。")
        : files.length > MAX_PHOTOS ? t("Please choose 4 photos or fewer.", "最多只能選擇 4 張照片。") : "";
    $("err").textContent = problem;
    if (problem) return;
    $("save").disabled = true;
    $("save").textContent = t("Saving…", "儲存中…");
    try {
        let photos;
        try { photos = await Promise.all(files.map(shrink)); }
        catch (e) { console.error(e); $("err").textContent = t("One photo could not be opened. Please use JPG or PNG photos.", "有照片無法開啟，請使用 JPG 或 PNG 格式。"); return; }
        await store.addActivity({ title, date: f.date.value, text: f.text.value.trim(), photos, uid: user.uid, name: user.name });
        $("dlg").close();
        notice("");
    } catch (e) {
        console.error(e);
        $("err").textContent = e.code === "permission-denied"
            ? t("Saving is not switched on yet. Please ask Dr. Dahiya to update the Firestore rules.", "尚未開放儲存，請聯絡 Dr. Dahiya 更新 Firestore 規則。")
            : t("Could not save. Please check your internet connection and try again.", "無法儲存，請檢查網路連線後再試一次。");
    } finally {
        $("save").disabled = false;
        $("save").textContent = t("Save", "儲存");
    }
};

function watch() {
    stop();
    stop = store.watchActivities(count, list => { items = list; render(); }, e => { console.error(e); $("empty").hidden = false; });
}
$("more").onclick = () => { count += PAGE; watch(); };

const store = createStore();
if (store) {
    watch();
    store.onUser(u => {
        user = u;
        $("loginBar").hidden = !!u;
        $("memberBar").hidden = !u;
        $("add").hidden = !u?.approved;
        $("who").textContent = u?.approved ? t("Hello, ", "您好，") + u.name : "";
        if (u?.failed) notice(t("Could not check your membership. Please reload the page and try again.", "無法確認您的成員身分，請重新整理頁面後再試一次。"));
        else if (u && !u.approved) notice(u.email + t(" is not on the lab member list yet. Please ask Dr. Dahiya to add it.", " 尚未列入實驗室成員名單，請聯絡 Dr. Dahiya 新增。"));
        else notice("");
        render();
        if (!items.length) $("empty").hidden = false;
    });
    $("login").onclick = async () => {
        try { await store.login(); }
        catch (e) {
            if (["auth/popup-closed-by-user", "auth/cancelled-popup-request"].includes(e.code)) return;
            console.error(e);
            notice(e.code === "auth/popup-blocked" ? t("Your browser blocked the login window. Please allow pop-ups for this site.", "瀏覽器封鎖了登入視窗，請允許本網站的彈出式視窗。") : t("Login did not work. Please try again.", "登入失敗，請再試一次。"));
        }
    };
    $("logout").onclick = () => store.logout();
} else $("empty").hidden = false;
