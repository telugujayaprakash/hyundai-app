"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileText,
  Loader2,
  MoreHorizontal,
  Pencil,
  RotateCcw,
  Trash2,
  Upload,
} from "lucide-react";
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { formatBytes, formatDate, formatDateTime } from "@/lib/format";
import { isActive, type BrochureDocument } from "@/lib/documents";
import { VEHICLE_MODELS_SORTED } from "@/lib/vehicles";
import { documentsApi } from "./upload";
import { UploadDialog } from "./upload-dialog";

const POLL_MS = 3000;
const STALL_MS = 20_000;
const KICK_COOLDOWN_MS = 30_000;

export function BrochureLibrary({
  initialDocuments,
  userId,
}: {
  initialDocuments: BrochureDocument[];
  userId: string;
}) {
  const [documents, setDocuments] = useState(initialDocuments);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [deleting, setDeleting] = useState<BrochureDocument | null>(null);
  const [editing, setEditing] = useState<BrochureDocument | null>(null);
  const lastKick = useRef(new Map<string, number>());

  const refresh = useCallback(async () => {
    try {
      const { documents } = await documentsApi.list();
      setDocuments(documents);
      return documents;
    } catch {
      return null;
    }
  }, []);

  // Poll while anything is processing; re-start processing that has stalled
  // (e.g. a serverless run was cut off before it could schedule the next batch).
  const anyActive = documents.some(isActive);
  useEffect(() => {
    if (!anyActive) return;
    const timer = setInterval(async () => {
      const docs = await refresh();
      if (!docs) return;
      const now = Date.now();
      for (const d of docs.filter(isActive)) {
        const leaseLive = d.lease_until && new Date(d.lease_until).getTime() > now;
        const idleFor = now - new Date(d.updated_at).getTime();
        const kickedAgo = now - (lastKick.current.get(d.id) ?? 0);
        if (!leaseLive && idleFor > STALL_MS && kickedAgo > KICK_COOLDOWN_MS) {
          lastKick.current.set(d.id, now);
          documentsApi.kick(d.id).catch(() => {});
        }
      }
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [anyActive, refresh]);

  const stats = useMemo(() => {
    const ready = documents.filter((d) => d.status === "ready");
    return {
      total: documents.length,
      ready: ready.length,
      processing: documents.filter(isActive).length,
      models: new Set(ready.map((d) => d.vehicle_model).filter(Boolean)).size,
    };
  }, [documents]);

  const onUploaded = (doc: BrochureDocument) =>
    setDocuments((prev) => [doc, ...prev.filter((d) => d.id !== doc.id)]);

  const retry = async (doc: BrochureDocument) => {
    try {
      await documentsApi.retry(doc.id);
      setDocuments((prev) =>
        prev.map((d) => (d.id === doc.id ? { ...d, status: "processing", status_message: "Queued for retry" } : d)),
      );
      toast.success("Processing restarted");
    } catch (error) {
      toast.error((error as Error).message);
    }
  };

  return (
    <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Brochures</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            The assistant answers only from brochures listed here. The library is shared by everyone signed in.
          </p>
        </div>
        <Button onClick={() => setUploadOpen(true)} className="h-9 self-start sm:self-auto">
          <Upload /> Upload brochures
        </Button>
      </div>

      <dl className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Brochures" value={stats.total} />
        <Stat label="Ready" value={stats.ready} />
        <Stat label="Processing" value={stats.processing} />
        <Stat label="Models covered" value={stats.models} />
      </dl>

      {documents.length === 0 ? (
        <EmptyState onUpload={() => setUploadOpen(true)} />
      ) : (
        <div className="mt-6 overflow-hidden rounded-xl border">
          {/* Desktop table */}
          <table className="hidden w-full text-sm md:table">
            <thead className="bg-muted/50 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="px-4 py-3 font-medium">Brochure</th>
                <th className="px-4 py-3 font-medium">Model</th>
                <th className="px-4 py-3 font-medium">Uploaded</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="w-12 px-4 py-3"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {documents.map((doc) => (
                <tr key={doc.id} className="align-top hover:bg-muted/30">
                  <td className="px-4 py-3">
                    <DocTitle doc={doc} />
                  </td>
                  <td className="px-4 py-3">
                    <ModelBadge model={doc.vehicle_model} active={isActive(doc)} />
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-muted-foreground" title={formatDateTime(doc.created_at)}>
                    {formatDate(doc.created_at)}
                  </td>
                  <td className="px-4 py-3">
                    <StatusCell doc={doc} />
                  </td>
                  <td className="px-4 py-3 text-right">
                    <RowActions
                      doc={doc}
                      isOwner={doc.uploaded_by === userId}
                      onRetry={retry}
                      onDelete={setDeleting}
                      onEdit={setEditing}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          {/* Mobile cards */}
          <ul className="divide-y md:hidden">
            {documents.map((doc) => (
              <li key={doc.id} className="space-y-3 p-4">
                <div className="flex items-start justify-between gap-3">
                  <DocTitle doc={doc} />
                  <RowActions
                    doc={doc}
                    isOwner={doc.uploaded_by === userId}
                    onRetry={retry}
                    onDelete={setDeleting}
                    onEdit={setEditing}
                  />
                </div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-xs text-muted-foreground">
                  <ModelBadge model={doc.vehicle_model} active={isActive(doc)} />
                  <span>{formatDate(doc.created_at)}</span>
                </div>
                <StatusCell doc={doc} />
              </li>
            ))}
          </ul>
        </div>
      )}

      <UploadDialog open={uploadOpen} onOpenChange={setUploadOpen} onUploaded={onUploaded} />
      <DeleteDialog
        doc={deleting}
        onClose={() => setDeleting(null)}
        onDeleted={(id) => setDocuments((prev) => prev.filter((d) => d.id !== id))}
      />
      <EditModelDialog
        doc={editing}
        onClose={() => setEditing(null)}
        onSaved={(doc) => setDocuments((prev) => prev.map((d) => (d.id === doc.id ? doc : d)))}
      />
    </main>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-xl border bg-card px-4 py-3">
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      <dd className="mt-1 text-2xl font-semibold tabular-nums">{value}</dd>
    </div>
  );
}

function DocTitle({ doc }: { doc: BrochureDocument }) {
  return (
    <div className="flex min-w-0 items-start gap-3">
      <span className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-lg bg-accent text-accent-foreground">
        <FileText className="size-4" aria-hidden />
      </span>
      <div className="min-w-0">
        <p className="truncate font-medium" title={doc.title}>{doc.title}</p>
        <p className="truncate text-xs text-muted-foreground" title={doc.file_name}>
          {doc.file_name} · {formatBytes(doc.file_size_bytes)}
          {doc.page_count ? ` · ${doc.page_count} pages` : ""}
        </p>
      </div>
    </div>
  );
}

function ModelBadge({ model, active }: { model: string | null; active: boolean }) {
  if (!model) {
    return (
      <span className="inline-flex items-center rounded-md border border-dashed px-2 py-0.5 text-xs text-muted-foreground">
        {active ? "Detecting…" : "Not set"}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center rounded-md bg-accent px-2 py-0.5 text-xs font-medium text-accent-foreground">
      {model}
    </span>
  );
}

function StatusCell({ doc }: { doc: BrochureDocument }) {
  if (doc.status === "ready") {
    return (
      <div className="space-y-0.5">
        <span className="inline-flex items-center gap-1.5 text-sm font-medium text-emerald-700 dark:text-emerald-400">
          <CheckCircle2 className="size-4" aria-hidden /> Ready
        </span>
        <p className="text-xs text-muted-foreground">{doc.chunk_count} passages indexed</p>
      </div>
    );
  }
  if (doc.status === "failed") {
    return (
      <div className="max-w-xs space-y-0.5">
        <span className="inline-flex items-center gap-1.5 text-sm font-medium text-destructive">
          <AlertTriangle className="size-4" aria-hidden /> Failed
        </span>
        {doc.status_message && <p className="text-xs text-muted-foreground">{doc.status_message}</p>}
      </div>
    );
  }

  const total = doc.page_count ?? 0;
  const pct = total ? Math.round((doc.pages_processed / total) * 100) : 0;
  const queued = doc.status === "uploaded";
  return (
    <div className="w-full max-w-56 space-y-1.5">
      <span className="inline-flex items-center gap-1.5 text-sm font-medium text-primary">
        {queued ? <Clock className="size-4" aria-hidden /> : <Loader2 className="size-4 animate-spin" aria-hidden />}
        {queued ? "Queued" : total ? `Processing · ${doc.pages_processed}/${total} pages` : "Processing"}
      </span>
      <div
        className="h-1.5 overflow-hidden rounded-full bg-muted"
        role="progressbar"
        aria-label="Processing progress"
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div
          className={cn("h-full rounded-full bg-primary transition-[width] duration-700", !total && "w-1/3 animate-pulse")}
          style={total ? { width: `${Math.max(4, pct)}%` } : undefined}
        />
      </div>
      {doc.status_message && <p className="text-xs text-muted-foreground">{doc.status_message}</p>}
    </div>
  );
}

function RowActions({
  doc,
  isOwner,
  onRetry,
  onDelete,
  onEdit,
}: {
  doc: BrochureDocument;
  isOwner: boolean;
  onRetry: (d: BrochureDocument) => void;
  onDelete: (d: BrochureDocument) => void;
  onEdit: (d: BrochureDocument) => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button variant="ghost" size="icon-sm" aria-label={`Actions for ${doc.title}`} />}
      >
        <MoreHorizontal />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48">
        <DropdownMenuItem onClick={() => window.open(`/api/documents/${doc.id}/file`, "_blank", "noopener")}>
          <ExternalLink /> Open PDF
        </DropdownMenuItem>
        {isOwner && (
          <>
            <DropdownMenuItem onClick={() => onEdit(doc)}>
              <Pencil /> Change model
            </DropdownMenuItem>
            {doc.status === "failed" && (
              <DropdownMenuItem onClick={() => onRetry(doc)}>
                <RotateCcw /> Retry processing
              </DropdownMenuItem>
            )}
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onClick={() => onDelete(doc)}>
              <Trash2 /> Delete
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function EmptyState({ onUpload }: { onUpload: () => void }) {
  return (
    <div className="mt-6 flex flex-col items-center rounded-xl border border-dashed px-6 py-16 text-center">
      <span className="grid size-12 place-items-center rounded-full bg-accent text-accent-foreground">
        <FileText className="size-6" aria-hidden />
      </span>
      <h2 className="mt-4 text-lg font-semibold">No brochures yet</h2>
      <p className="mt-1 max-w-sm text-sm text-muted-foreground">
        Upload official Hyundai PDF brochures — for example the Alcazar, Creta, i20 and Aura — so the assistant has
        something to answer from.
      </p>
      <Button onClick={onUpload} className="mt-6 h-9">
        <Upload /> Upload your first brochure
      </Button>
    </div>
  );
}

function DeleteDialog({
  doc,
  onClose,
  onDeleted,
}: {
  doc: BrochureDocument | null;
  onClose: () => void;
  onDeleted: (id: string) => void;
}) {
  const [pending, setPending] = useState(false);
  const confirm = async () => {
    if (!doc) return;
    setPending(true);
    try {
      await documentsApi.remove(doc.id);
      onDeleted(doc.id);
      toast.success(`Deleted “${doc.title}”`);
      onClose();
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setPending(false);
    }
  };
  return (
    <Dialog open={!!doc} onOpenChange={(o) => !o && !pending && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Delete this brochure?</DialogTitle>
          <DialogDescription>
            “{doc?.title}” and its {doc?.chunk_count ?? 0} indexed passages will be permanently removed. The assistant
            will no longer use it. This can’t be undone.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button variant="destructive" onClick={confirm} disabled={pending}>
            {pending ? <Loader2 className="animate-spin" /> : <Trash2 />} Delete
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function EditModelDialog({
  doc,
  onClose,
  onSaved,
}: {
  doc: BrochureDocument | null;
  onClose: () => void;
  onSaved: (doc: BrochureDocument) => void;
}) {
  const [value, setValue] = useState("");
  const [pending, setPending] = useState(false);
  const [lastDocId, setLastDocId] = useState<string | null>(null);
  if (doc && doc.id !== lastDocId) {
    setLastDocId(doc.id);
    setValue(doc.vehicle_model ?? "");
  }

  const save = async () => {
    if (!doc) return;
    setPending(true);
    try {
      const { document } = await documentsApi.update(doc.id, { vehicleModel: value || null });
      onSaved(document);
      toast.success("Model updated");
      onClose();
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setPending(false);
    }
  };

  return (
    <Dialog open={!!doc} onOpenChange={(o) => !o && !pending && onClose()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Change vehicle model</DialogTitle>
          <DialogDescription>Used to keep comparisons accurate when the assistant searches by model.</DialogDescription>
        </DialogHeader>
        <select
          aria-label="Vehicle model"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          className="h-9 w-full rounded-lg border border-input bg-background px-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          <option value="">Not set</option>
          {VEHICLE_MODELS_SORTED.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button onClick={save} disabled={pending}>
            {pending && <Loader2 className="animate-spin" />} Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
