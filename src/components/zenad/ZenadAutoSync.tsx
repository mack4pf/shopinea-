"use client";
/* eslint-disable @typescript-eslint/no-explicit-any -- Firestore user record */

// Keeps Zenad campaigns in step while the seller uses the dashboard (any page): every minute it
// sends the store's traffic to Zenad and brings back status, spend and traffic recorded in Zenad.
// Shows nothing. Does nothing for sellers who have not connected a Zenad API key.
// While Zenad practice mode is on it syncs every 30 seconds, so practice orders arrive quickly.
import { useEffect } from "react";
import { onAuthStateChanged } from "firebase/auth";
import { doc, onSnapshot } from "firebase/firestore";
import { auth, db } from "@/lib/firebase/config";
import { runZenadSync } from "./zenad-sync";

export default function ZenadAutoSync() {
    useEffect(() => {
        let stopUser = () => {};
        let timer: number | undefined;
        let key = "";
        let uid = "";
        let fast = false;
        const schedule = () => { window.clearInterval(timer); timer = window.setInterval(tick, fast ? 30000 : 60000); };
        const tick = () => {
            if (!uid || !key || document.visibilityState !== "visible") return;
            runZenadSync({ uid, apiKey: key }).then((r) => { const f = !!r?.practiceOn; if (f !== fast) { fast = f; schedule(); } }).catch(() => {});
        };
        const stopAuth = onAuthStateChanged(auth, (user: { uid: string } | null) => {
            stopUser();
            window.clearInterval(timer);
            uid = user?.uid || "";
            if (!user) return;
            stopUser = onSnapshot(doc(db, "users", user.uid), (snap: { data: () => any }) => {
                const next = typeof snap.data()?.zenadApiKey === "string" ? snap.data()!.zenadApiKey : "";
                const changed = next !== key;
                key = next;
                if (changed && key) tick();
            });
            schedule();
        });
        return () => { stopAuth(); stopUser(); window.clearInterval(timer); };
    }, []);
    return null;
}
