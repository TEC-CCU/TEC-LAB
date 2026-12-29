// Login and storage for the lab calendar (Google Firebase).
import { initializeApp } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js";
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";
import { getFirestore, collection, doc, getDoc, addDoc, updateDoc, deleteDoc, onSnapshot, query, where, orderBy, limit } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import { firebaseConfig } from "./firebase-config.js";

export function createStore() {
    if (!firebaseConfig.apiKey) return null;
    const app = initializeApp(firebaseConfig);
    const auth = getAuth(app);
    const db = getFirestore(app);
    const events = collection(db, "events");
    const activities = collection(db, "activities");

    return {
        // Calls back with null (logged out) or { uid, email, approved, name, admin }.
        onUser(cb) {
            onAuthStateChanged(auth, async user => {
                if (!user) return cb(null);
                let member = null, failed = false;
                try {
                    const snap = await getDoc(doc(db, "members", user.email.toLowerCase()));
                    if (snap.exists()) member = snap.data();
                } catch (e) { console.error(e); failed = true; }
                if (auth.currentUser !== user) return;
                cb({ uid: user.uid, email: user.email, failed, approved: !!(member && member.name), name: member?.name, admin: member?.role === "admin" });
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
        removeActivity: id => deleteDoc(doc(activities, id))
    };
}
