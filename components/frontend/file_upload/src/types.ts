import type { ChangeEventHandler, DragEventHandler, ReactNode } from "react";

export interface UploadContext {
  id: string;
  attempt: number;
  signal: AbortSignal;
  report: (percent: number | null) => void;
}

export type UploadResult<R> = { id: string; attempt: number } & (
  | { status: "success"; value: R }
  | { status: "failed"; code: string }
  | { status: "cancelled"; reason: "cancel" | "remove" | "replace" }
);

export type UploadItem<R> = { file: File; progress: number | null } & (
  | { id: string; attempt: number; status: "queued" | "uploading" }
  | UploadResult<R>
);

export interface UploadOptions<R> {
  upload: (file: File, context: UploadContext) => Promise<R>;
  multiple?: boolean;
  maxFiles?: number;
  maxBytes?: number;
  accept?: string;
  concurrency?: number;
  validate?: (file: File) => string | null;
  isDuplicate?: (file: File, existing: File) => boolean;
  onReject?: (event: { file: File; code: string }) => void;
  onResult?: (event: UploadResult<R>) => void;
}

export interface UploadQueue<R> {
  items: readonly Readonly<UploadItem<R>>[];
  rejections: readonly {
    id: string;
    name: string;
    code: string;
    source: "builtin" | "host";
  }[];
  add: (files: Iterable<File>) => void;
  cancel: (id: string) => void;
  retry: (id: string) => void;
  remove: (id: string) => void;
  inputProps: {
    type: "file";
    multiple: boolean;
    accept?: string;
    onChange: ChangeEventHandler<HTMLInputElement>;
  };
  dropProps: {
    onDragOver: DragEventHandler<HTMLDivElement>;
    onDrop: DragEventHandler<HTMLDivElement>;
  };
}

export interface FileUploadProps<R> extends UploadOptions<R> {
  className?: string;
  renderFile?: (item: Readonly<UploadItem<R>>) => ReactNode;
}
