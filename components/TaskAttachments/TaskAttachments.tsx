"use client";

import { useEffect, useMemo, useState } from "react";
import type { FileObject } from "@supabase/storage-js";
import { Button } from "@/components/ui/button";
import { createClient } from "@/lib/supabase/client";

const BUCKET = "task-attachments";
const MAX_BYTES = 5 * 1024 * 1024;
const ALLOWED_TYPES = [
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
  "application/pdf",
  "text/plain",
];

// Stored names look like "<uuid>-<original name>".
function displayName(stored: string) {
  return stored.replace(/^[0-9a-f-]{36}-/, "");
}

function createStoreName(prefix: string, stored: string) {
  return `${prefix}/${stored}`;
}

export function TaskAttachments({
  workspaceId,
  taskId,
}: {
  workspaceId: string;
  taskId: string;
}) {
  const supabase = useMemo(() => createClient(), []);
  const prefix = `${workspaceId}/${taskId}`;
  const [files, setFiles] = useState<FileObject[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [version, setVersion] = useState(0); // bump to reload the list

  useEffect(() => {
    let cancelled = false;
    supabase.storage
      .from(BUCKET)
      .list(prefix, { sortBy: { column: "created_at", order: "asc" } })
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error) {
          setError("Could not load attachments");
          return;
        }
        setFiles(data ?? []);
      });
    return () => {
      cancelled = true;
    };
  }, [supabase, prefix, version]);

  async function onPick(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    if (!ALLOWED_TYPES.includes(file.type)) {
      setError("Allowed files: PNG, JPEG, WebP, GIF, PDF or plain text");
      return;
    }
    if (file.size > MAX_BYTES) {
      setError("File is larger than 5 MB");
      return;
    }

    setBusy(true);
    setError(null);
    const safeName = file.name.replace(/[^A-Za-z0-9._-]+/g, "_");
    const path = `${prefix}/${crypto.randomUUID()}-${safeName}`;
    const { error } = await supabase.storage
      .from(BUCKET)
      .upload(path, file, { contentType: file.type, upsert: false });
    setBusy(false);

    if (error) {
      setError("Upload failed");
    } else {
      setVersion((v) => v + 1);
    }
  }

  async function download(stored: string) {
    setError(null);
    const { data, error } = await supabase.storage
      .from(BUCKET)
      .createSignedUrl(createStoreName(prefix, stored), 60, {
        download: displayName(stored),
      });
    if (error || !data) {
      setError("Could not create a download link");
      return;
    }
    window.location.assign(data.signedUrl);
  }

  async function remove(stored: string) {
    setError(null);
    const { data, error } = await supabase.storage
      .from(BUCKET)
      .remove([createStoreName(prefix, stored)]);
    if (error || !data?.length) {
      setError("Only the uploader or an admin can delete this file");
      return;
    }
    setVersion((v) => v + 1);
  }

  return (
    <div className="flex flex-col gap-2 border-t pt-2">
      {files === null ? (
        <p className="text-xs text-muted-foreground">Loading files...</p>
      ) : files.length === 0 ? (
        <p className="text-xs text-muted-foreground">No files yet.</p>
      ) : (
        <ul className="flex flex-col gap-1">
          {files.map((f) => (
            <li key={f.name} className="flex items-center justify-between gap-2 text-xs">
              <span className="truncate">{displayName(f.name)}</span>
              <span className="flex shrink-0 gap-1">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => download(f.name)}
                >
                  Download
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => remove(f.name)}
                >
                  Delete
                </Button>
              </span>
            </li>
          ))}
        </ul>
      )}

      <label className="text-xs">
        <span className="sr-only">Upload a file</span>
        <input
          type="file"
          accept={ALLOWED_TYPES.join(",")}
          disabled={busy}
          onChange={onPick}
          className="text-xs"
        />
      </label>
      {busy && <p className="text-xs text-muted-foreground">Uploading...</p>}
      {error && <p className="text-xs text-red-600">{error}</p>}
    </div>
  );
}