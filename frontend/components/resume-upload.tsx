"use client";

import { useId, useRef, useState } from "react";
import type { DragEvent } from "react";

const maxBytes = 5 * 1024 * 1024;

type Props = { file: File | null; onChange: (file: File | null) => void };

export function ResumeUpload({ file, onChange }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const helpId = useId();
  const errorId = useId();
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState("");

  function choose(files: FileList | null) {
    if (!files?.length) return;
    const candidate = files[0];
    if (files.length > 1) {
      setError("Choose one PDF at a time.");
    } else if (!candidate.name.toLowerCase().endsWith(".pdf") ||
        (candidate.type && !["application/pdf", "application/octet-stream"].includes(candidate.type))) {
      setError("Choose a PDF file.");
    } else if (!candidate.size || candidate.size > maxBytes) {
      setError("Choose a non-empty PDF up to 5 MB.");
    } else {
      setError("");
      onChange(candidate);
    }
  }

  function drop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragging(false);
    choose(event.dataTransfer.files);
  }

  return (
    <div>
      <p className="field-label mb-2.5">Resume PDF</p>
      <div
        className="dropzone"
        data-dragging={dragging}
        onDragOver={(event) => {
          event.preventDefault();
          event.dataTransfer.dropEffect = "copy";
          setDragging(true);
        }}
        onDragLeave={(event) => {
          if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) {
            setDragging(false);
          }
        }}
        onDrop={drop}
      >
        <input
          ref={input}
          type="file"
          accept=".pdf,application/pdf"
          className="hidden"
          aria-label="Resume PDF"
          onChange={(event) => {
            choose(event.currentTarget.files);
            event.currentTarget.value = "";
          }}
        />
        <button
          type="button"
          className="upload-trigger"
          aria-describedby={error ? `${helpId} ${errorId}` : helpId}
          onClick={() => input.current?.click()}
        >
          <span className="upload-icon" aria-hidden="true">{file ? "✓" : "↑"}</span>
          <span className="upload-title">{file ? file.name : "Drop your resume here"}</span>
          <span id={helpId} className="text-xs text-[var(--muted)]">
            {file ? `${Math.max(1, Math.round(file.size / 1024))} KB · Click to replace` : "Browse files · PDF up to 5 MB"}
          </span>
        </button>
        {file && (
          <button
            type="button"
            className="remove-file"
            onClick={() => {
              onChange(null);
              setError("");
            }}
          >
            Remove
          </button>
        )}
      </div>
      {error && <p id={errorId} role="alert" className="mt-2 text-xs text-[var(--danger)]">{error}</p>}
    </div>
  );
}
