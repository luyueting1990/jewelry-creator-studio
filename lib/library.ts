"use client";

import type { Brief } from "./brief";
import { supabaseBrowser } from "./supabase/client";

export type SavedShoot = {
  id: string;
  created_at: string;
  jewelry_type: string;
  piece_count: number;
  brief: Brief;
  shots: { id: string; slot: number; version: number; path: string; revision: string | null; url?: string }[];
};

async function currentUserId(): Promise<string | null> {
  const supabase = supabaseBrowser();
  if (!supabase) return null;
  const { data } = await supabase.auth.getUser();
  return data.user?.id ?? null;
}

async function dataUrlToBlob(url: string): Promise<Blob> {
  return (await fetch(url)).blob();
}

/** Starts a saved shoot for the signed-in user. Returns its id, or null when signed out. */
export async function createShoot(input: { jewelryType: string; pieceCount: number; brief: Brief; scale: string }) {
  const supabase = supabaseBrowser();
  const uid = await currentUserId();
  if (!supabase || !uid) return null;
  const { data, error } = await supabase
    .from("shoots")
    .insert({ jewelry_type: input.jewelryType, piece_count: input.pieceCount, brief: input.brief, scale: input.scale })
    .select("id")
    .single();
  if (error) throw new Error(error.message);
  return data.id as string;
}

/** Uploads one generated photo into the user's private folder and records it. */
export async function saveShot(shootId: string, shot: { url?: string; blob?: Blob; slot: number; version: number; revision?: string }) {
  const supabase = supabaseBrowser();
  const uid = await currentUserId();
  if (!supabase || !uid) return;
  // A Blob is passed straight through: fetching a large video blob: URL can fail in the browser.
  const blob = shot.blob ?? (await dataUrlToBlob(shot.url ?? ""));
  const ext = blob.type === "video/mp4" ? "mp4" : blob.type === "image/jpeg" ? "jpg" : "png";
  const path = `${uid}/${shootId}/${shot.slot + 1}-v${shot.version}.${ext}`;
  const up = await supabase.storage.from("shoots").upload(path, blob, { contentType: blob.type, upsert: true });
  if (up.error) throw new Error(up.error.message);
  const { error } = await supabase
    .from("shots")
    .insert({ shoot_id: shootId, slot: shot.slot, version: shot.version, path, revision: shot.revision ?? null });
  if (error) throw new Error(error.message);
}

/** The signed-in user's shoots, newest first, with signed links to each photo (valid 1 hour). */
export async function listShoots(): Promise<SavedShoot[]> {
  const supabase = supabaseBrowser();
  if (!supabase) return [];
  const { data, error } = await supabase
    .from("shoots")
    .select("id, created_at, jewelry_type, piece_count, brief, shots(id, slot, version, path, revision)")
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) throw new Error(error.message);
  const shoots = (data ?? []) as SavedShoot[];
  const paths = shoots.flatMap((s) => s.shots.map((x) => x.path));
  if (paths.length) {
    const { data: signed } = await supabase.storage.from("shoots").createSignedUrls(paths, 3600);
    const byPath = new Map((signed ?? []).map((s) => [s.path, s.signedUrl]));
    shoots.forEach((s) => s.shots.forEach((x) => (x.url = byPath.get(x.path) ?? undefined)));
  }
  shoots.forEach((s) => s.shots.sort((a, b) => a.slot - b.slot || a.version - b.version));
  return shoots;
}

/** Deletes a shoot, its rows and its files. */
export async function deleteShoot(shoot: SavedShoot) {
  const supabase = supabaseBrowser();
  if (!supabase) return;
  const paths = shoot.shots.map((s) => s.path);
  if (paths.length) await supabase.storage.from("shoots").remove(paths);
  const { error } = await supabase.from("shoots").delete().eq("id", shoot.id);
  if (error) throw new Error(error.message);
}
