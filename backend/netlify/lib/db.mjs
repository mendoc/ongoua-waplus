import { initializeApp } from "firebase/app";
import { getFirestore, connectFirestoreEmulator } from "firebase/firestore";

const firebaseConfig = {
  apiKey: "AIzaSyAv7GsdNRBtVl7cDtSxnZzI0En3GA69wGQ",
  authDomain: "enonce-4c66f.firebaseapp.com",
  databaseURL: "https://enonce-4c66f.firebaseio.com",
  projectId: "enonce-4c66f",
  storageBucket: "enonce-4c66f.firebasestorage.app",
  messagingSenderId: "708241487718",
  appId: "1:708241487718:web:623c6846f18a7423347aa7",
  measurementId: "G-RYJY9RQGNG",
};

export const db = getFirestore(initializeApp(firebaseConfig));

// En local (netlify dev), on n'écrit jamais dans la base de production
if (process.env.NETLIFY_DEV) {
  connectFirestoreEmulator(db, "127.0.0.1", 8085);
}
