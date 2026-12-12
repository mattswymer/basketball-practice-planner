// Firebase connection for the Basketball Practice Planner.
// Android uses native Google sign-in, then exchanges its ID token with the
// Firebase JavaScript SDK so the existing Firestore sync remains unchanged.

import { Capacitor } from "@capacitor/core";
import { FirebaseAuthentication } from "@capacitor-firebase/authentication";
import { initializeApp } from "firebase/app";
import {
  getAuth,
  initializeAuth,
  indexedDBLocalPersistence,
  browserLocalPersistence,
  setPersistence,
  onAuthStateChanged,
  GoogleAuthProvider,
  signInWithCredential,
  signInWithPopup,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  signOut
} from "firebase/auth";
import {
  getFirestore,
  doc,
  getDoc,
  setDoc,
  onSnapshot,
  serverTimestamp
} from "firebase/firestore";

const firebaseConfig = {
  apiKey: "AIzaSyDX06_qZyVXmgaw-L4vdxk9hgqfhDLtHQg",
  authDomain: "basketball-practice-plan-377a3.firebaseapp.com",
  projectId: "basketball-practice-plan-377a3",
  storageBucket: "basketball-practice-plan-377a3.firebasestorage.app",
  messagingSenderId: "802672268243",
  appId: "1:802672268243:web:62dda2462dfc146b065526",
  measurementId: "G-N5R4HCPXT"
};

let servicesPromise = null;

export async function initializeCloud() {
  if (!servicesPromise) {
    servicesPromise = (async () => {
      const app = initializeApp(firebaseConfig);
      const native = Capacitor.isNativePlatform();
      const auth = native
        ? initializeAuth(app, { persistence: indexedDBLocalPersistence })
        : getAuth(app);
      if (!native) await setPersistence(auth, browserLocalPersistence);
      const db = getFirestore(app);
      const plannerDocument = userId => doc(db, "users", userId, "planner", "state");

      return {
        auth,
        onAuthStateChanged: callback => onAuthStateChanged(auth, callback),

        signInGoogle: async () => {
          if (native) {
            const result = await FirebaseAuthentication.signInWithGoogle({
              useCredentialManager: false
            });
            const idToken = result.credential?.idToken;
            if (!idToken) throw new Error("Google sign-in did not return an ID token.");
            return signInWithCredential(auth, GoogleAuthProvider.credential(idToken));
          }
          return signInWithPopup(auth, new GoogleAuthProvider());
        },

        signInEmail: (email, password) =>
          signInWithEmailAndPassword(auth, email, password),

        createEmailAccount: (email, password) =>
          createUserWithEmailAndPassword(auth, email, password),

        sendPasswordReset: email => sendPasswordResetEmail(auth, email),

        signOut: async () => {
          if (native) await FirebaseAuthentication.signOut();
          return signOut(auth);
        },

        getPlannerState: async userId => {
          const snapshot = await getDoc(plannerDocument(userId));
          return snapshot.exists() ? snapshot.data() : null;
        },

        savePlannerState: (userId, state, clientId) =>
          setDoc(plannerDocument(userId), {
            schemaVersion: 1,
            state,
            clientId,
            updatedAt: serverTimestamp(),
            updatedAtClient: new Date().toISOString()
          }),

        watchPlannerState: (userId, onChange, onError) =>
          onSnapshot(
            plannerDocument(userId),
            { includeMetadataChanges: true },
            snapshot => {
              if (snapshot.exists()) onChange(snapshot.data(), snapshot.metadata);
            },
            onError
          )
      };
    })().catch(error => {
      servicesPromise = null;
      throw error;
    });
  }
  return servicesPromise;
}
