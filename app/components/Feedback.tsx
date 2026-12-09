"use client";

import { useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";

/** A small button in the corner that sends a note to the feedback table. */
export function Feedback() {
  const supabase = supabaseBrowser();
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "sent" | "error">("idle");

  if (!supabase) return null;

  async function send() {
    if (!supabase || !message.trim()) return;
    setState("sending");
    const { data } = await supabase.auth.getUser();
    const { error } = await supabase.from("feedback").insert({
      message: message.trim().slice(0, 2000),
      page: window.location.pathname,
      user_id: data.user?.id ?? null,
      email: data.user?.email ?? null,
    });
    setState(error ? "error" : "sent");
    if (!error) setMessage("");
  }

  return (
    <div className="fixed bottom-4 right-4 z-50">
      {open ? (
        <div className="w-72 rounded-2xl border border-black/10 bg-white p-4 shadow-lg">
          <div className="flex items-center justify-between">
            <p className="font-display text-lg font-bold">Feedback</p>
            <button type="button" onClick={() => setOpen(false)} aria-label="Close" className="px-1 text-stone-500 hover:text-black">
              ×
            </button>
          </div>
          {state === "sent" ? (
            <p className="mt-2 text-sm">Thank you! We read every note.</p>
          ) : (
            <>
              <textarea
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                rows={4}
                maxLength={2000}
                placeholder="What worked, what didn't, what you wish it did…"
                className="mt-2 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm outline-none focus:border-black"
              />
              <button
                type="button"
                onClick={send}
                disabled={!message.trim() || state === "sending"}
                className="mt-2 w-full rounded-full bg-black px-4 py-2 text-sm font-medium text-white disabled:opacity-40"
              >
                {state === "sending" ? "Sending…" : "Send"}
              </button>
              {state === "error" && <p className="mt-2 text-xs">Couldn&apos;t send. Please try again.</p>}
            </>
          )}
        </div>
      ) : (
        <button
          type="button"
          onClick={() => {
            setOpen(true);
            setState("idle");
          }}
          className="rounded-full bg-black px-4 py-2 text-sm font-medium text-white shadow-lg"
        >
          Feedback
        </button>
      )}
    </div>
  );
}
