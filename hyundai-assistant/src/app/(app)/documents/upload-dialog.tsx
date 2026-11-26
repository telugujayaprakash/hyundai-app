"use client";

import { useRef, useState } from "react";
import { CheckCircle2, FileUp, Loader2, Trash2, Upload, XCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { formatBytes, titleFromFileName } from "@/lib/format";
import { MAX_UPLOAD_BYTES, type BrochureDocument } from "@/lib/documents";
import { VEHICLE_MODELS_SORTED, normalizeVehicleModel } from "@/lib/vehicles";
import { uploadBrochure } from "./upload";

type Item = {
  key: string;
  file: File;
  title: string;
  vehicleModel: string; // "" = detect automatically
  state: "pending" | "uploading" | "done" | "error";
  progress: number;
  error?: string;
};

export function UploadDialog({
  open,
  onOpenChange,
  onUploaded,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onUploaded: (doc: BrochureDocument) => void;
}) {
  const [items, setItems] = useState<Item[]>([]);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const patch = (key: string, fields: Partial<Item>) =>
    setItems((prev) => prev.map((it) => (it.key === key ? { ...it, ...fields } : it)));

  const addFiles = (files: FileList | File[]) => {
    const next: Item[] = [];
    for (const file of Array.from(files)) {
      const isPdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
      if (!isPdf) {
        toast.error(`${file.name} isn't a PDF`);
        continue;
      }
      if (file.size > MAX_UPLOAD_BYTES) {
        toast.error(`${file.name} is larger than 50 MB`);
        continue;
      }
      next.push({
        key: `${file.name}-${file.size}-${file.lastModified}`,
        file,
        title: titleFromFileName(file.name),
        vehicleModel: normalizeVehicleModel(file.name) ?? "",
        state: "pending",
        progress: 0,
      });
    }
    setItems((prev) => [...prev, ...next.filter((n) => !prev.some((p) => p.key === n.key))]);
  };

  const startUpload = async () => {
    setBusy(true);
    let ok = 0;
    for (const item of items) {
      if (item.state === "done") continue;
      patch(item.key, { state: "uploading", progress: 0, error: undefined });
      try {
        const doc = await uploadBrochure(
          item.file,
          { title: item.title.trim() || titleFromFileName(item.file.name), vehicleModel: item.vehicleModel || null },
          (progress) => patch(item.key, { progress }),
        );
        patch(item.key, { state: "done", progress: 1 });
        onUploaded(doc);
        ok++;
      } catch (error) {
        patch(item.key, { state: "error", error: (error as Error).message });
      }
    }
    setBusy(false);
    if (ok > 0) {
      toast.success(`${ok} brochure${ok > 1 ? "s" : ""} uploaded — processing has started.`);
    }
    setItems((prev) => {
      const remaining = prev.filter((it) => it.state !== "done");
      if (remaining.length === 0) onOpenChange(false);
      return remaining;
    });
  };

  const close = (next: boolean) => {
    if (busy) return; // keep open while uploading
    if (!next) setItems([]);
    onOpenChange(next);
  };

  const pendingCount = items.filter((i) => i.state !== "done").length;

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Upload brochures</DialogTitle>
          <DialogDescription>
            PDF brochures up to 50 MB. Each one is read page by page, including spec tables, and indexed for
            the assistant.
          </DialogDescription>
        </DialogHeader>

        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            addFiles(e.dataTransfer.files);
          }}
          disabled={busy}
          className={cn(
            "flex w-full flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed px-6 py-8 text-center transition-colors",
            "focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-60",
            dragging ? "border-primary bg-accent" : "border-border hover:border-primary/50 hover:bg-muted/50",
          )}
        >
          <span className="grid size-10 place-items-center rounded-full bg-accent text-accent-foreground">
            <FileUp className="size-5" aria-hidden />
          </span>
          <span className="text-sm font-medium">Drop PDFs here or click to browse</span>
          <span className="text-xs text-muted-foreground">You can add several brochures at once</span>
        </button>
        <input
          ref={inputRef}
          type="file"
          accept="application/pdf,.pdf"
          multiple
          hidden
          onChange={(e) => {
            if (e.target.files) addFiles(e.target.files);
            e.target.value = "";
          }}
        />

        {items.length > 0 && (
          <ul className="max-h-72 space-y-2 overflow-y-auto pr-1">
            {items.map((item) => (
              <li key={item.key} className="rounded-lg border p-3">
                <div className="flex items-start gap-3">
                  <StateIcon state={item.state} />
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                      <span className="truncate">{item.file.name}</span>
                      <span className="shrink-0">{formatBytes(item.file.size)}</span>
                    </div>
                    <div className="grid gap-2 sm:grid-cols-[1fr_11rem]">
                      <Input
                        aria-label="Brochure name"
                        value={item.title}
                        onChange={(e) => patch(item.key, { title: e.target.value })}
                        disabled={item.state === "uploading" || busy}
                        className="h-8"
                      />
                      <select
                        aria-label="Vehicle model"
                        value={item.vehicleModel}
                        onChange={(e) => patch(item.key, { vehicleModel: e.target.value })}
                        disabled={item.state === "uploading" || busy}
                        className="h-8 rounded-lg border border-input bg-background px-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50"
                      >
                        <option value="">Auto-detect model</option>
                        {VEHICLE_MODELS_SORTED.map((m) => (
                          <option key={m} value={m}>
                            {m}
                          </option>
                        ))}
                      </select>
                    </div>
                    {item.state === "uploading" && (
                      <div className="h-1.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={Math.round(item.progress * 100)} aria-valuemin={0} aria-valuemax={100} aria-label={`Uploading ${item.file.name}`}>
                        <div className="h-full bg-primary transition-[width]" style={{ width: `${Math.max(4, item.progress * 100)}%` }} />
                      </div>
                    )}
                    {item.error && <p className="text-xs text-destructive">{item.error}</p>}
                  </div>
                  {!busy && (
                    <button
                      type="button"
                      onClick={() => setItems((prev) => prev.filter((p) => p.key !== item.key))}
                      className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                      aria-label={`Remove ${item.file.name}`}
                    >
                      <Trash2 className="size-4" />
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => close(false)} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={startUpload} disabled={busy || pendingCount === 0}>
            {busy ? <Loader2 className="animate-spin" /> : <Upload />}
            {busy ? "Uploading…" : pendingCount > 1 ? `Upload ${pendingCount} brochures` : "Upload"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function StateIcon({ state }: { state: Item["state"] }) {
  if (state === "uploading") return <Loader2 className="mt-0.5 size-4 shrink-0 animate-spin text-primary" aria-label="Uploading" />;
  if (state === "done") return <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-600" aria-label="Uploaded" />;
  if (state === "error") return <XCircle className="mt-0.5 size-4 shrink-0 text-destructive" aria-label="Failed" />;
  return <FileUp className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />;
}
