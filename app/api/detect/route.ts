import { NextResponse } from "next/server";

/**
 * Vercel serverless configuration.
 * maxDuration keeps the function alive long enough for a Hugging Face
 * cold start; runtime is nodejs so Buffer / base64 handling is available.
 */
export const maxDuration = 60;
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const HF_MODEL_URL =
  "https://api-inference.huggingface.co/models/umm-maybe/AI-image-detector";

/* ------------------------------------------------------------------ */
/*  Types                                                              */
/* ------------------------------------------------------------------ */

type HFClass = { label: string; score: number };

/* ------------------------------------------------------------------ */
/*  Helpers                                                            */
/* ------------------------------------------------------------------ */

/** Strip a `data:*;base64,` prefix if present and return the raw base64. */
function extractBase64(input: string): string {
  const comma = input.indexOf(",");
  if (input.startsWith("data:") && comma !== -1) {
    return input.slice(comma + 1);
  }
  return input;
}

/** Is this label one of the model's "AI / artificial" classes? */
function isAiLabel(label: string): boolean {
  return /(^|[^a-z])(ai|artificial|fake|generated|synthetic)/i.test(label);
}

function jsonError(
  status: number,
  code:
    | "COLD_START"
    | "AUTH"
    | "BAD_REQUEST"
    | "RATE_LIMIT"
    | "NETWORK"
    | "UNKNOWN",
  error: string,
  extra: Record<string, unknown> = {}
) {
  return NextResponse.json({ ok: false, code, error, ...extra }, { status });
}

/* ------------------------------------------------------------------ */
/*  Route                                                              */
/* ------------------------------------------------------------------ */

export async function POST(req: Request) {
  const token = process.env.HF_API_TOKEN;

  if (!token) {
    return jsonError(
      500,
      "AUTH",
      "Server is missing the HF_API_TOKEN environment variable. Add it in your Vercel project settings."
    );
  }

  // ---- Parse & validate the incoming JSON body -------------------------
  let base64: string;
  try {
    const body = (await req.json()) as { image?: string; inputs?: string };
    const raw = body.image ?? body.inputs;
    if (!raw || typeof raw !== "string") {
      return jsonError(
        400,
        "BAD_REQUEST",
        "No image was provided. Send a base64 image string in the `image` field."
      );
    }
    base64 = extractBase64(raw);
  } catch {
    return jsonError(400, "BAD_REQUEST", "Request body was not valid JSON.");
  }

  // ---- Call Hugging Face ----------------------------------------------
  //
  // Next.js 15 NOTE: sending binary bodies (File / Buffer / ArrayBuffer)
  // through fetch can crash the runtime. We deliberately send the image as
  // a base64 string inside a JSON body instead:
  //     body: JSON.stringify({ inputs: base64String })
  //
  let hfRes: Response;
  try {
    hfRes = await fetch(HF_MODEL_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        inputs: base64,
        // Ask HF to queue rather than reject while the model spins up.
        options: { wait_for_model: false, use_cache: true },
      }),
    });
  } catch {
    return jsonError(
      502,
      "NETWORK",
      "Could not reach the inference service. Please try again in a moment."
    );
  }

  // ---- Handle non-200 responses ---------------------------------------

  // 503 = model cold start. HF returns an estimated_time we forward so the
  // client can show a live countdown and auto-retry.
  if (hfRes.status === 503) {
    let estimated_time = 20;
    try {
      const payload = (await hfRes.json()) as { estimated_time?: number };
      if (typeof payload.estimated_time === "number") {
        estimated_time = payload.estimated_time;
      }
    } catch {
      /* keep the default */
    }
    return jsonError(
      503,
      "COLD_START",
      "The model is loading (cold start). It will be ready shortly.",
      { estimated_time }
    );
  }

  // 401 / 403 = bad or missing token / permission.
  if (hfRes.status === 401 || hfRes.status === 403) {
    return jsonError(
      hfRes.status,
      "AUTH",
      "The Hugging Face token was rejected. Check that HF_API_TOKEN is valid and has inference access."
    );
  }

  // 429 = rate limited.
  if (hfRes.status === 429) {
    return jsonError(
      429,
      "RATE_LIMIT",
      "Rate limit reached on the inference API. Please wait a bit and try again."
    );
  }

  if (!hfRes.ok) {
    let detail = "";
    try {
      const text = await hfRes.text();
      detail = text.slice(0, 200);
    } catch {
      /* ignore */
    }
    return jsonError(
      502,
      "UNKNOWN",
      `The inference service returned an error (${hfRes.status}).${
        detail ? ` ${detail}` : ""
      }`
    );
  }

  // ---- Parse a successful prediction ----------------------------------
  let data: unknown;
  try {
    data = await hfRes.json();
  } catch {
    return jsonError(
      502,
      "UNKNOWN",
      "The inference service returned an unreadable response."
    );
  }

  // HF image-classification returns either ClassScore[] or [ClassScore[]].
  let classes: HFClass[] = [];
  if (Array.isArray(data)) {
    if (data.length > 0 && Array.isArray(data[0])) {
      classes = data[0] as HFClass[];
    } else {
      classes = data as HFClass[];
    }
  }

  classes = classes.filter(
    (c): c is HFClass =>
      c != null &&
      typeof c.label === "string" &&
      typeof c.score === "number"
  );

  if (classes.length === 0) {
    return jsonError(
      502,
      "UNKNOWN",
      "The model did not return any classifications for this image."
    );
  }

  // Aggregate into AI vs. human probabilities.
  let aiProbability = 0;
  let humanProbability = 0;
  for (const c of classes) {
    if (isAiLabel(c.label)) aiProbability += c.score;
    else humanProbability += c.score;
  }

  // Normalize in case scores don't sum to exactly 1.
  const total = aiProbability + humanProbability || 1;
  aiProbability = aiProbability / total;
  humanProbability = humanProbability / total;

  return NextResponse.json({
    ok: true,
    aiProbability,
    humanProbability,
    breakdown: classes
      .slice()
      .sort((a, b) => b.score - a.score)
      .map((c) => ({ label: c.label, score: c.score })),
  });
}
