"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  UploadCloud,
  Image as ImageIcon,
  X,
  ScanSearch,
  Loader2,
  ShieldCheck,
  ShieldAlert,
  ShieldQuestion,
  AlertTriangle,
  RotateCcw,
  Timer,
  Sparkles,
} from "lucide-react";

/* ------------------------------------------------------------------ */
/*  Types                                                              */
/* ------------------------------------------------------------------ */

type ClassScore = { label: string; score: number };

type DetectSuccess = {
  ok: true;
  aiProbability: number; // 0..1
  humanProbability: number; // 0..1
  breakdown: ClassScore[];
};

type DetectError = {
  ok: false;
  error: string;
  code: "COLD_START" | "AUTH" | "BAD_REQUEST" | "RATE_LIMIT" | "NETWORK" | "UNKNOWN";
  estimated_time?: number; // seconds, present on 503 cold starts
};

type DetectResponse = DetectSuccess | DetectError;

type Verdict = "ai" | "authentic" | "uncertain";

const ACCEPTED = ["image/png", "image/jpeg", "image/webp"];
const MAX_BYTES = 10 * 1024 * 1024; // 10MB

/* ------------------------------------------------------------------ */
/*  Helpers                                                            */
/* ------------------------------------------------------------------ */

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(new Error("Could not read the file."));
    reader.readAsDataURL(file);
  });
}

function verdictFromProbability(aiProb: number): Verdict {
  if (aiProb >= 0.7) return "ai";
  if (aiProb <= 0.3) return "authentic";
  return "uncertain";
}

function pct(n: number): string {
  return `${(n * 100).toFixed(1)}%`;
}

function humanSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const VERDICT_META: Record<
  Verdict,
  {
    title: string;
    accent: string; // text
    ring: string; // border
    bar: string; // progress fill
    glow: string; // soft bg
    Icon: typeof ShieldCheck;
  }
> = {
  ai: {
    title: "Likely AI-Generated",
    accent: "text-red-400",
    ring: "border-red-500/40",
    bar: "bg-red-500",
    glow: "bg-red-500/10",
    Icon: ShieldAlert,
  },
  authentic: {
    title: "Likely Authentic",
    accent: "text-emerald-400",
    ring: "border-emerald-500/40",
    bar: "bg-emerald-500",
    glow: "bg-emerald-500/10",
    Icon: ShieldCheck,
  },
  uncertain: {
    title: "Uncertain",
    accent: "text-amber-400",
    ring: "border-amber-500/40",
    bar: "bg-amber-500",
    glow: "bg-amber-500/10",
    Icon: ShieldQuestion,
  },
};

/* ------------------------------------------------------------------ */
/*  Page                                                               */
/* ------------------------------------------------------------------ */

export default function Home() {
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<DetectSuccess | null>(null);
  const [error, setError] = useState<string | null>(null);

  // 503 cold-start countdown / auto-retry
  const [retryIn, setRetryIn] = useState<number | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const retryTimer = useRef<ReturnType<typeof setInterval> | null>(null);

  // Revoke object URLs to avoid memory leaks
  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  // Cleanup the countdown interval on unmount
  useEffect(() => {
    return () => {
      if (retryTimer.current) clearInterval(retryTimer.current);
    };
  }, []);

  const clearAll = useCallback(() => {
    if (retryTimer.current) clearInterval(retryTimer.current);
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setFile(null);
    setPreviewUrl(null);
    setResult(null);
    setError(null);
    setRetryIn(null);
    setLoading(false);
    if (inputRef.current) inputRef.current.value = "";
  }, [previewUrl]);

  const validateAndSet = useCallback(
    (incoming: File | undefined | null) => {
      if (!incoming) return;
      setError(null);
      setResult(null);

      if (!ACCEPTED.includes(incoming.type)) {
        setError("Unsupported format. Please use PNG, JPG, or WEBP.");
        return;
      }
      if (incoming.size > MAX_BYTES) {
        setError(
          `That file is ${humanSize(incoming.size)}. The maximum is 10MB.`
        );
        return;
      }

      if (previewUrl) URL.revokeObjectURL(previewUrl);
      setFile(incoming);
      setPreviewUrl(URL.createObjectURL(incoming));
    },
    [previewUrl]
  );

  /* ---------------------------- Drag & drop --------------------------- */

  const onDrop = useCallback(
    (e: React.DragEvent<HTMLDivElement>) => {
      e.preventDefault();
      setIsDragging(false);
      validateAndSet(e.dataTransfer.files?.[0]);
    },
    [validateAndSet]
  );

  const onDragOver = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(true);
  }, []);

  const onDragLeave = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
  }, []);

  /* ------------------------------ Analyze ----------------------------- */

  const analyze = useCallback(async () => {
    if (!file) return;
    if (retryTimer.current) clearInterval(retryTimer.current);
    setRetryIn(null);
    setError(null);
    setResult(null);
    setLoading(true);

    try {
      const dataUrl = await fileToDataUrl(file);

      const res = await fetch("/api/detect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ image: dataUrl }),
      });

      const data: DetectResponse = await res.json();

      if (data.ok) {
        setResult(data);
        setLoading(false);
        return;
      }

      // Cold start -> show a live countdown then auto-retry
      if (data.code === "COLD_START") {
        const wait = Math.max(3, Math.ceil(data.estimated_time ?? 20));
        setError(null);
        setRetryIn(wait);

        retryTimer.current = setInterval(() => {
          setRetryIn((prev) => {
            if (prev === null) return null;
            if (prev <= 1) {
              if (retryTimer.current) clearInterval(retryTimer.current);
              // fire the retry on the next tick
              void analyze();
              return null;
            }
            return prev - 1;
          });
        }, 1000);
        // keep the spinner up while we wait
        return;
      }

      // Any other error -> surface it and stop
      setError(data.error);
      setLoading(false);
    } catch {
      setError(
        "The connection dropped before we got a verdict. Check your network and try again."
      );
      setLoading(false);
    }
  }, [file]);

  /* --------------------------- Derived view --------------------------- */

  const verdict = useMemo<Verdict | null>(() => {
    if (!result) return null;
    return verdictFromProbability(result.aiProbability);
  }, [result]);

  const waiting = loading || retryIn !== null;

  /* ------------------------------- Render ----------------------------- */

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-3xl flex-col px-5 py-10 sm:py-16">
      {/* Header */}
      <header className="mb-10 text-center">
        <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-gold-500/25 bg-charcoal px-3.5 py-1.5 text-xs font-medium text-gold-300">
          <Sparkles className="h-3.5 w-3.5" />
          Synthetic media forensics
        </div>
        <h1 className="font-serif text-4xl font-bold tracking-tight text-neutral-50 sm:text-5xl">
          Aegis <span className="text-shimmer">AI Image Detector</span>
        </h1>
        <p className="mx-auto mt-4 max-w-xl text-sm leading-relaxed text-neutral-400 sm:text-base">
          Drop in a photo and get a model-backed read on whether it was
          generated by AI or authentically captured. Nothing is stored.
        </p>
      </header>

      {/* Upload / preview card */}
      <section className="rounded-2xl border border-white/5 bg-panel p-4 shadow-panel sm:p-6">
        {!previewUrl ? (
          <div
            role="button"
            tabIndex={0}
            aria-label="Upload an image"
            onClick={() => inputRef.current?.click()}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") inputRef.current?.click();
            }}
            onDrop={onDrop}
            onDragOver={onDragOver}
            onDragLeave={onDragLeave}
            className={[
              "flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-16 text-center transition-colors",
              isDragging
                ? "border-gold-500 bg-gold-500/5"
                : "border-white/10 hover:border-gold-500/50 hover:bg-white/[0.02]",
            ].join(" ")}
          >
            <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-full border border-gold-500/30 bg-charcoal">
              <UploadCloud className="h-6 w-6 text-gold-400" />
            </div>
            <p className="text-base font-medium text-neutral-100">
              {isDragging ? "Drop to upload" : "Drag & drop an image here"}
            </p>
            <p className="mt-1 text-sm text-neutral-500">
              or{" "}
              <span className="font-medium text-gold-400 underline underline-offset-4">
                browse your files
              </span>
            </p>
            <p className="mt-5 text-xs text-neutral-600">
              PNG · JPG · WEBP — up to 10MB
            </p>

            <input
              ref={inputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="hidden"
              onChange={(e) => validateAndSet(e.target.files?.[0])}
            />
          </div>
        ) : (
          <div className="animate-fade-in">
            <div className="relative overflow-hidden rounded-xl border border-white/10 bg-ink">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={previewUrl}
                alt="Selected preview"
                className="mx-auto max-h-[420px] w-auto object-contain"
              />

              {/* Scanning overlay while waiting */}
              {waiting && (
                <div className="pointer-events-none absolute inset-0 bg-ink/40">
                  <div className="absolute inset-x-0 top-0 h-1/3 animate-shimmer bg-shimmer bg-[length:200%_100%]" />
                </div>
              )}

              <button
                onClick={clearAll}
                disabled={waiting}
                aria-label="Clear image"
                className="absolute right-3 top-3 inline-flex h-9 w-9 items-center justify-center rounded-full border border-white/10 bg-ink/70 text-neutral-300 backdrop-blur transition-colors hover:border-red-500/40 hover:text-red-400 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <X className="h-4.5 w-4.5" />
              </button>
            </div>

            {/* File meta */}
            {file && (
              <div className="mt-3 flex items-center gap-2 text-xs text-neutral-500">
                <ImageIcon className="h-3.5 w-3.5 text-gold-500" />
                <span className="truncate">{file.name}</span>
                <span className="text-neutral-700">·</span>
                <span className="shrink-0">{humanSize(file.size)}</span>
              </div>
            )}

            {/* Actions */}
            <div className="mt-5 flex flex-col gap-3 sm:flex-row">
              <button
                onClick={analyze}
                disabled={waiting}
                className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-gold-500 px-5 py-3 text-sm font-semibold text-ink shadow-gold transition-all hover:bg-gold-400 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {waiting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Analyzing…
                  </>
                ) : (
                  <>
                    <ScanSearch className="h-4 w-4" />
                    Analyze image
                  </>
                )}
              </button>
              <button
                onClick={clearAll}
                disabled={waiting}
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/10 bg-charcoal px-5 py-3 text-sm font-medium text-neutral-300 transition-colors hover:border-white/20 hover:text-neutral-100 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <RotateCcw className="h-4 w-4" />
                Clear
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Cold-start countdown */}
      {retryIn !== null && (
        <div className="mt-5 animate-fade-in rounded-xl border border-amber-500/30 bg-amber-500/5 p-4">
          <div className="flex items-center gap-3">
            <Timer className="h-5 w-5 shrink-0 text-amber-400" />
            <div className="flex-1">
              <p className="text-sm font-medium text-amber-300">
                The model is warming up (cold start).
              </p>
              <p className="text-xs text-neutral-400">
                Retrying automatically in{" "}
                <span className="font-semibold text-amber-300">{retryIn}s</span>
                …
              </p>
            </div>
            <button
              onClick={analyze}
              className="rounded-lg border border-amber-500/40 px-3 py-1.5 text-xs font-medium text-amber-300 transition-colors hover:bg-amber-500/10"
            >
              Retry now
            </button>
          </div>
          <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-charcoal">
            <div className="h-full animate-shimmer bg-shimmer bg-[length:200%_100%]" />
          </div>
        </div>
      )}

      {/* Loading skeleton (first-run, no countdown yet) */}
      {loading && retryIn === null && !result && (
        <div className="mt-5 animate-fade-in space-y-3">
          <div className="shimmer h-6 w-2/3 rounded-lg" />
          <div className="shimmer h-3 w-full rounded-full" />
          <div className="shimmer h-24 w-full rounded-xl" />
        </div>
      )}

      {/* Error */}
      {error && (
        <div className="mt-5 animate-fade-in rounded-xl border border-red-500/30 bg-red-500/5 p-4">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-red-400" />
            <div>
              <p className="text-sm font-medium text-red-300">
                Couldn&apos;t analyze this image
              </p>
              <p className="mt-0.5 text-sm text-neutral-400">{error}</p>
            </div>
          </div>
        </div>
      )}

      {/* Result */}
      {result && verdict && (
        <ResultCard result={result} verdict={verdict} />
      )}

      <footer className="mt-auto pt-12 text-center text-xs text-neutral-600">
        <p>
          Results are probabilistic and provided for guidance only. Powered by
          the{" "}
          <code className="text-neutral-500">umm-maybe/AI-image-detector</code>{" "}
          model on Hugging Face.
        </p>
      </footer>
    </main>
  );
}

/* ------------------------------------------------------------------ */
/*  Result card                                                        */
/* ------------------------------------------------------------------ */

function ResultCard({
  result,
  verdict,
}: {
  result: DetectSuccess;
  verdict: Verdict;
}) {
  const meta = VERDICT_META[verdict];
  const { Icon } = meta;
  const aiPct = result.aiProbability * 100;

  return (
    <section
      className={[
        "mt-6 animate-fade-in overflow-hidden rounded-2xl border bg-panel shadow-panel",
        meta.ring,
      ].join(" ")}
    >
      {/* Verdict banner */}
      <div className={["flex items-center gap-4 p-5 sm:p-6", meta.glow].join(" ")}>
        <div
          className={[
            "flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border bg-ink/40",
            meta.ring,
          ].join(" ")}
        >
          <Icon className={["h-6 w-6", meta.accent].join(" ")} />
        </div>
        <div className="flex-1">
          <p className="text-xs uppercase tracking-wider text-neutral-500">
            Verdict
          </p>
          <h2
            className={[
              "font-serif text-2xl font-bold",
              meta.accent,
            ].join(" ")}
          >
            {meta.title}
          </h2>
        </div>
        <div className="text-right">
          <p className="text-xs uppercase tracking-wider text-neutral-500">
            AI likelihood
          </p>
          <p className={["text-3xl font-bold tabular-nums", meta.accent].join(" ")}>
            {aiPct.toFixed(0)}%
          </p>
        </div>
      </div>

      {/* Progress bar */}
      <div className="px-5 pb-5 sm:px-6">
        <div className="mb-2 flex justify-between text-xs text-neutral-500">
          <span className="text-emerald-400/70">Authentic</span>
          <span className="text-amber-400/70">Uncertain</span>
          <span className="text-red-400/70">AI-Generated</span>
        </div>
        <div
          className="relative h-3 w-full overflow-hidden rounded-full bg-charcoal"
          role="progressbar"
          aria-valuenow={Math.round(aiPct)}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          {/* threshold ticks at 30% and 70% */}
          <div className="absolute left-[30%] top-0 z-10 h-full w-px bg-white/15" />
          <div className="absolute left-[70%] top-0 z-10 h-full w-px bg-white/15" />
          <div
            className={[
              "h-full animate-progress-grow rounded-full transition-all",
              meta.bar,
            ].join(" ")}
            style={{ width: `${Math.min(100, Math.max(2, aiPct))}%` }}
          />
        </div>
      </div>

      {/* Class breakdown */}
      <div className="border-t border-white/5 px-5 py-5 sm:px-6">
        <p className="mb-3 text-xs font-medium uppercase tracking-wider text-neutral-500">
          Raw class breakdown
        </p>
        <ul className="space-y-3">
          {result.breakdown.map((c) => {
            const isAiClass = /(^|[^a-z])(ai|artificial|fake|generated)/i.test(
              c.label
            );
            return (
              <li key={c.label}>
                <div className="mb-1 flex items-center justify-between text-sm">
                  <span className="capitalize text-neutral-300">
                    {c.label}
                  </span>
                  <span className="tabular-nums text-neutral-400">
                    {pct(c.score)}
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-charcoal">
                  <div
                    className={[
                      "h-full rounded-full",
                      isAiClass ? "bg-red-500/70" : "bg-emerald-500/70",
                    ].join(" ")}
                    style={{ width: `${Math.max(2, c.score * 100)}%` }}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
