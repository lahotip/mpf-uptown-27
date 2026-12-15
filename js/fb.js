import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut, onAuthStateChanged }
  from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import { getFirestore, doc, getDoc, setDoc, deleteDoc, collection, getDocs, serverTimestamp, writeBatch, query, where }
  from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { firebaseConfig } from "./firebase-config.js";

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);

export const login = () => {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });   // always show the account chooser
  return signInWithPopup(auth, provider);
};
export const logout = () => signOut(auth);
export const onUser = (cb) => onAuthStateChanged(auth, cb);

// path helpers: 'collection/doc'
export async function get(path) {
  const s = await getDoc(doc(db, ...path.split('/')));
  return s.exists() ? s.data() : null;
}
export async function put(path, data, merge = true) {
  await setDoc(doc(db, ...path.split('/')), { ...data, updatedAt: serverTimestamp() }, { merge });
}
export async function del(path) { await deleteDoc(doc(db, ...path.split('/'))); }
export async function list(col, field, value) {
  const ref = field ? query(collection(db, col), where(field, '==', value)) : collection(db, col);
  const s = await getDocs(ref);
  return s.docs.map((d) => ({ id: d.id, ...d.data() }));
}
export async function putMany(items) {
  const b = writeBatch(db);
  for (const [path, data] of items) b.set(doc(db, ...path.split('/')), { ...data, updatedAt: serverTimestamp() }, { merge: true });
  await b.commit();
}
