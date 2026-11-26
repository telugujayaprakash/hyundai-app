"use client";

import { createClient } from "@/lib/supabase/client";
import type { BrochureDocument } from "@/lib/documents";

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, { ...init, headers: { "Content-Type": "application/json", ...init?.headers } });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error ?? `Request failed (${res.status})`);
  }
  return res.status === 204 ? (undefined as T) : res.json();
}

/**
 * Uploads one brochure:
 *  1. register it (server picks the storage path),
 *  2. send the PDF straight to Supabase Storage with progress events,
 *  3. ask the server to start processing.
 * If the file upload fails, the registration is rolled back.
 */
export async function uploadBrochure(
  file: File,
  meta: { title: string; vehicleModel: string | null },
  onProgress: (fraction: number) => void,
): Promise<BrochureDocument> {
  const { document } = await api<{ document: BrochureDocument }>("/api/documents", {
    method: "POST",
    body: JSON.stringify({ title: meta.title, fileName: file.name, fileSize: file.size, vehicleModel: meta.vehicleModel }),
  });

  try {
    await putToStorage(file, `${document.uploaded_by}/${document.id}.pdf`, onProgress);
  } catch (error) {
    await api(`/api/documents/${document.id}`, { method: "DELETE" }).catch(() => {});
    throw error;
  }

  await api(`/api/documents/${document.id}/process`, { method: "POST" }).catch(() => {
    // Not fatal: the library page re-kicks documents that haven't started.
  });
  return { ...document, status: "processing", status_message: "Starting…" };
}

async function putToStorage(file: File, path: string, onProgress: (f: number) => void) {
  const supabase = createClient();
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error("Your session expired. Please sign in again.");

  const url = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/brochures/${path}`;

  // XHR (not fetch) so we get upload progress for large brochures.
  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", url);
    xhr.setRequestHeader("Authorization", `Bearer ${token}`);
    xhr.setRequestHeader("apikey", process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!);
    xhr.setRequestHeader("Content-Type", "application/pdf");
    xhr.setRequestHeader("x-upsert", "false");
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) return resolve();
      let message = `Upload failed (${xhr.status})`;
      try {
        const body = JSON.parse(xhr.responseText);
        if (/size/i.test(body.message ?? "")) message = "File is larger than the 50 MB limit.";
        else if (/mime|type/i.test(body.message ?? "")) message = "Only PDF files are allowed.";
      } catch {}
      reject(new Error(message));
    };
    xhr.onerror = () => reject(new Error("Network error while uploading."));
    xhr.send(file);
  });
  onProgress(1);
}

export const documentsApi = {
  list: () => api<{ documents: BrochureDocument[] }>("/api/documents"),
  remove: (id: string) => api<void>(`/api/documents/${id}`, { method: "DELETE" }),
  retry: (id: string) => api(`/api/documents/${id}/retry`, { method: "POST" }),
  kick: (id: string) => api(`/api/documents/${id}/process`, { method: "POST" }),
  update: (id: string, fields: { title?: string; vehicleModel?: string | null }) =>
    api<{ document: BrochureDocument }>(`/api/documents/${id}`, { method: "PATCH", body: JSON.stringify(fields) }),
};
