// Login and storage for the lab calendar (Google Firebase).
import { initializeApp } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js";
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";
import { getFirestore, collection, doc, getDoc, setDoc, addDoc, updateDoc, deleteDoc, onSnapshot, query, where, orderBy, limit, getDocs, serverTimestamp, Timestamp } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import { firebaseConfig } from "./firebase-config.js";

export function createStore() {
    if (!firebaseConfig.apiKey) return null;
    const app = initializeApp(firebaseConfig);
    const auth = getAuth(app);
    const db = getFirestore(app);
    const events = collection(db, "events");
    const activities = collection(db, "activities");
    const attendance = collection(db, "attendance");
    // Attendance records with times as numbers (milliseconds).
    const records = snap => snap.docs.map(d => {
        const r = d.data({ serverTimestamps: "estimate" });
        return { ...r, id: d.id, start: r.start.toMillis(), end: r.end ? r.end.toMillis() : null };
    });

    return {
        // Calls back with null (logged out) or { uid, email, approved, name, admin, hours }.
        onUser(cb) {
            onAuthStateChanged(auth, async user => {
                if (!user) return cb(null);
                let member = null, failed = false;
                try {
                    const snap = await getDoc(doc(db, "members", user.email.toLowerCase()));
                    if (snap.exists()) member = snap.data();
                } catch (e) { console.error(e); failed = true; }
                if (auth.currentUser !== user) return;
                cb({ uid: user.uid, email: user.email, failed, approved: !!(member && member.name), name: member?.name, admin: member?.role === "admin", hours: member?.hours });
            });
        },
        login() {
            const google = new GoogleAuthProvider();
            google.setCustomParameters({ prompt: "select_account" });
            return signInWithPopup(auth, google);
        },
        logout: () => signOut(auth),
        // Live list of schedules that end on or after fromDate. Returns a stop function.
        watch: (fromDate, cb, onError) => onSnapshot(query(events, where("last", ">=", fromDate)),
            snap => cb(snap.docs.map(d => ({ id: d.id, ...d.data() }))), onError),
        add: data => addDoc(events, data),
        update: (id, data) => updateDoc(doc(events, id), data),
        remove: id => deleteDoc(doc(events, id)),
        // Activities page: newest first. Returns a stop function.
        watchActivities: (count, cb, onError) => onSnapshot(query(activities, orderBy("date", "desc"), limit(count)),
            snap => cb(snap.docs.map(d => ({ id: d.id, ...d.data() }))), onError),
        addActivity: data => addDoc(activities, data),
        removeActivity: id => deleteDoc(doc(activities, id)),
        // Attendance page. uid null means everyone (admin only). Both return a stop function.
        watchAttendance: (uid, month, cb, onError) => onSnapshot(
            uid ? query(attendance, where("uid", "==", uid), where("month", "==", month)) : query(attendance, where("month", "==", month)),
            snap => cb(records(snap)), onError),
        watchOpen: (uid, cb, onError) => onSnapshot(
            uid ? query(attendance, where("uid", "==", uid), where("end", "==", null)) : query(attendance, where("end", "==", null)),
            snap => cb(records(snap)), onError),
        checkIn: data => addDoc(attendance, { ...data, start: serverTimestamp(), end: null, edited: false }),
        checkOut: id => updateDoc(doc(attendance, id), { end: serverTimestamp() }),
        fixAttendance: (id, { start, end, month }) => updateDoc(doc(attendance, id),
            { start: Timestamp.fromMillis(start), end: end === null ? null : Timestamp.fromMillis(end), month, edited: true }),
        removeAttendance: id => deleteDoc(doc(attendance, id)),
        listMembers: async () => (await getDocs(collection(db, "members"))).docs.map(d => ({ ...d.data(), email: d.id })),
        saveMember: (email, data) => setDoc(doc(db, "members", email), data),
        removeMember: email => deleteDoc(doc(db, "members", email))
    };
}
