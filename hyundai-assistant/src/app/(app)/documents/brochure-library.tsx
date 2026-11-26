"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  CarFront,
  CheckCircle2,
  Clock,
  ExternalLink,
  Loader2,
  MessageCircle,
  MoreHorizontal,
  Pencil,
  RotateCcw,
  Search,
  Trash2,
  Upload,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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
import { formatBytes, formatDate } from "@/lib/format";
import { isActive, type BrochureDocument } from "@/lib/documents";
import { VEHICLE_MODELS_SORTED } from "@/lib/vehicles";
import { documentsApi } from "./upload";
import { UploadDialog } from "./upload-dialog";
import { ChatWidget } from "../chat-widget";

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

  const [query, setQuery] = useState("");
  const [modelFilter, setModelFilter] = useState<string | null>(null);
  const [chat, setChat] = useState<{ open: boolean; seed?: string; nonce: number }>({ open: false, nonce: 0 });

  const models = useMemo(
    () => [...new Set(documents.map((d) => d.vehicle_model).filter((m): m is string => !!m))].sort(),
    [documents],
  );
  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return documents.filter(
      (d) =>
        (!modelFilter || d.vehicle_model === modelFilter) &&
        (!q || d.title.toLowerCase().includes(q) || (d.vehicle_model ?? "").toLowerCase().includes(q)),
    );
  }, [documents, query, modelFilter]);
  const readyCount = documents.filter((d) => d.status === "ready").length;

  const askAbout = (doc: BrochureDocument) => {
    const name = doc.vehicle_model ? `the Hyundai ${doc.vehicle_model}` : `"${doc.title}"`;
    setChat((c) => ({ open: true, seed: `What are the key features of ${name}?`, nonce: c.nonce + 1 }));
  };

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
    <main className="mx-auto w-full max-w-7xl flex-1 px-4 pt-8 pb-28 sm:px-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Brochures</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {documents.length === 0
              ? "Official Hyundai brochures the assistant answers from."
              : `${readyCount} of ${documents.length} brochure${documents.length === 1 ? "" : "s"} ready to ask about${models.length ? ` · ${models.length} model${models.length === 1 ? "" : "s"}` : ""}`}
          </p>
        </div>
        <Button onClick={() => setUploadOpen(true)} className="h-9 self-start sm:self-auto">
          <Upload /> Upload brochure
        </Button>
      </div>

      {documents.length > 0 && (
        <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="relative sm:w-72">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search brochures"
              aria-label="Search brochures"
              className="h-9 pl-9"
            />
          </div>
          {models.length > 1 && (
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter by model">
              {[null, ...models].map((m) => {
                const active = modelFilter === m;
                return (
                  <button
                    key={m ?? "all"}
                    type="button"
                    onClick={() => setModelFilter(m)}
                    aria-pressed={active}
                    className={cn(
                      "h-8 rounded-full border px-3 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-ring",
                      active ? "border-primary bg-primary text-primary-foreground" : "bg-background text-foreground/80 hover:bg-muted",
                    )}
                  >
                    {m ?? "All models"}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {documents.length === 0 ? (
        <EmptyState onUpload={() => setUploadOpen(true)} />
      ) : visible.length === 0 ? (
        <p className="mt-16 text-center text-sm text-muted-foreground">No brochures match your search.</p>
      ) : (
        <ul className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {visible.map((doc) => (
            <li key={doc.id}>
              <BrochureCard
                doc={doc}
                isOwner={doc.uploaded_by === userId}
                onAsk={askAbout}
                onRetry={retry}
                onDelete={setDeleting}
                onEdit={setEditing}
              />
            </li>
          ))}
        </ul>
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
      <ChatWidget
        open={chat.open}
        onOpenChange={(open) => setChat((c) => ({ ...c, open }))}
        seed={chat.seed}
        seedNonce={chat.nonce}
      />
    </main>
  );
}

function BrochureCard({
  doc,
  isOwner,
  onAsk,
  onRetry,
  onDelete,
  onEdit,
}: {
  doc: BrochureDocument;
  isOwner: boolean;
  onAsk: (d: BrochureDocument) => void;
  onRetry: (d: BrochureDocument) => void;
  onDelete: (d: BrochureDocument) => void;
  onEdit: (d: BrochureDocument) => void;
}) {
  const ready = doc.status === "ready";
  return (
    <article className="group flex h-full flex-col overflow-hidden rounded-xl border bg-card transition-shadow hover:shadow-md">
      <div className="relative aspect-[4/3] overflow-hidden bg-muted">
        <Cover doc={doc} />
        {doc.vehicle_model && (
          <span className="absolute top-3 left-3 rounded-full bg-white/90 px-2.5 py-1 text-xs font-semibold text-slate-900 shadow-sm backdrop-blur">
            {doc.vehicle_model}
          </span>
        )}
        <div className="absolute top-2 right-2">
          <CardMenu doc={doc} isOwner={isOwner} onRetry={onRetry} onDelete={onDelete} onEdit={onEdit} />
        </div>
      </div>

      <div className="flex flex-1 flex-col p-4">
        <h2 className="truncate font-medium" title={doc.title}>
          {doc.title}
        </h2>
        <p className="mt-0.5 text-xs text-muted-foreground">
          {[doc.page_count ? `${doc.page_count} pages` : null, formatBytes(doc.file_size_bytes), formatDate(doc.created_at)]
            .filter(Boolean)
            .join(" · ")}
        </p>

        <div className="mt-3 flex-1">
          <StatusLine doc={doc} />
        </div>

        <div className="mt-4 flex gap-2">
          {ready ? (
            <Button className="h-9 flex-1" onClick={() => onAsk(doc)}>
              <MessageCircle /> Ask about this car
            </Button>
          ) : doc.status === "failed" && isOwner ? (
            <Button variant="outline" className="h-9 flex-1" onClick={() => onRetry(doc)}>
              <RotateCcw /> Retry
            </Button>
          ) : (
            <Button variant="outline" className="h-9 flex-1" disabled>
              {doc.status === "failed" ? "Unavailable" : "Getting ready…"}
            </Button>
          )}
          <Button
            variant="outline"
            size="icon"
            className="size-9"
            aria-label={`Open ${doc.title} PDF`}
            title="Open PDF"
            onClick={() => window.open(`/api/documents/${doc.id}/file`, "_blank", "noopener")}
          >
            <ExternalLink />
          </Button>
        </div>
      </div>
    </article>
  );
}

/** Brochure cover (page 1, rendered server-side); a branded placeholder until it loads or if it fails. */
function Cover({ doc }: { doc: BrochureDocument }) {
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const imgRef = useRef<HTMLImageElement>(null);
  // An image that finished loading before hydration never fires onLoad — check on mount.
  useEffect(() => {
    const img = imgRef.current;
    if (img?.complete) {
      if (img.naturalWidth > 0) setLoaded(true);
      else setFailed(true);
    }
  }, []);
  return (
    <>
      <div
        aria-hidden
        className={cn(
          "absolute inset-0 grid place-items-center bg-[linear-gradient(135deg,oklch(0.3_0.08_255),oklch(0.45_0.12_245))] text-white transition-opacity",
          loaded && !failed && "opacity-0",
        )}
      >
        <div className="text-center">
          <CarFront className="mx-auto size-10 opacity-80" />
          <p className="mt-2 text-sm font-medium opacity-90">{doc.vehicle_model ?? "Hyundai"}</p>
        </div>
      </div>
      {!failed && (
        // eslint-disable-next-line @next/next/no-img-element -- same-origin API image; next/image adds nothing here
        <img
          ref={imgRef}
          src={`/api/documents/${doc.id}/cover`}
          alt={`${doc.vehicle_model ?? doc.title} brochure cover`}
          loading="lazy"
          decoding="async"
          onLoad={() => setLoaded(true)}
          onError={() => setFailed(true)}
          className={cn(
            "absolute inset-0 size-full object-cover object-[center_72%] transition-[opacity,transform] duration-500 group-hover:scale-[1.03] motion-reduce:transition-none",
            loaded ? "opacity-100" : "opacity-0",
          )}
        />
      )}
    </>
  );
}

function StatusLine({ doc }: { doc: BrochureDocument }) {
  if (doc.status === "ready") {
    return (
      <p className="inline-flex items-center gap-1.5 text-sm text-emerald-700 dark:text-emerald-400">
        <CheckCircle2 className="size-4" aria-hidden /> Ready to ask
      </p>
    );
  }
  if (doc.status === "failed") {
    return (
      <div className="text-sm">
        <p className="inline-flex items-center gap-1.5 font-medium text-destructive">
          <AlertTriangle className="size-4" aria-hidden /> Couldn&apos;t be read
        </p>
        {doc.status_message && <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{doc.status_message}</p>}
      </div>
    );
  }
  const total = doc.page_count ?? 0;
  const pct = total ? Math.round((doc.pages_processed / total) * 100) : 0;
  return (
    <div className="space-y-1.5">
      <p className="inline-flex items-center gap-1.5 text-sm font-medium text-primary">
        {doc.status === "uploaded" ? <Clock className="size-4" aria-hidden /> : <Loader2 className="size-4 animate-spin" aria-hidden />}
        {total ? `Reading pages · ${doc.pages_processed}/${total}` : "Preparing brochure"}
      </p>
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
      <p className="text-xs text-muted-foreground">Usually takes 3–6 minutes</p>
    </div>
  );
}

function CardMenu({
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
  if (!isOwner) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            className="bg-white/85 text-slate-900 shadow-sm backdrop-blur hover:bg-white"
            aria-label={`Manage ${doc.title}`}
          />
        }
      >
        <MoreHorizontal />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48">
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
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function EmptyState({ onUpload }: { onUpload: () => void }) {
  return (
    <div className="mt-8 flex flex-col items-center rounded-2xl border border-dashed px-6 py-16 text-center">
      <span className="grid size-14 place-items-center rounded-2xl bg-accent text-accent-foreground">
        <CarFront className="size-7" aria-hidden />
      </span>
      <h2 className="mt-4 text-lg font-semibold">No brochures yet</h2>
      <p className="mt-1 max-w-sm text-sm text-muted-foreground">
        Upload official Hyundai PDF brochures, such as the Alcazar, Creta, i20 and Aura, and the assistant will be
        ready to compare them.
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
