/** Shape of a brochure as the UI sees it (shared by server and client). */
export type DocumentStatus = "uploaded" | "processing" | "ready" | "failed";

export type BrochureDocument = {
  id: string;
  title: string;
  file_name: string;
  file_size_bytes: number;
  vehicle_model: string | null;
  status: DocumentStatus;
  status_message: string | null;
  page_count: number | null;
  pages_processed: number;
  chunk_count: number;
  uploaded_by: string | null;
  created_at: string;
  updated_at: string;
  processed_at: string | null;
  lease_until: string | null;
  cover_path: string | null;
};

export const DOCUMENT_COLUMNS =
  "id,title,file_name,file_size_bytes,vehicle_model,status,status_message,page_count,pages_processed,chunk_count,uploaded_by,created_at,updated_at,processed_at,lease_until,cover_path";

export const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;

export const isActive = (d: Pick<BrochureDocument, "status">) =>
  d.status === "uploaded" || d.status === "processing";
