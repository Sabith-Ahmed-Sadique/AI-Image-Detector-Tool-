# Aegis — AI Image Detector

A production-ready **Next.js 15** app that tells you whether an image was
**AI-generated** or **authentically captured**, backed by the
[`umm-maybe/AI-image-detector`](https://huggingface.co/umm-maybe/AI-image-detector)
model on Hugging Face. Built for one-click deploy to Vercel.

**Stack:** Next.js 15 (App Router) · TypeScript · Tailwind CSS · Lucide React

## Features

- Drag-and-drop upload (PNG / JPG / WEBP, max 10MB) with client-side validation
- Live preview with Analyze / Clear controls
- Cold-start handling: on a `503` the UI shows a **live countdown** and
  **auto-retries** when the model finishes loading
- Color-coded verdict — Red (Likely AI ≥ 70%), Emerald (Likely Authentic ≤ 30%),
  Amber (Uncertain) — with a progress bar and raw class breakdown
- Dark, gold-accented design system with a custom shimmer animation

## Local development

```bash
npm install
cp .env.example .env.local   # then paste your Hugging Face token
npm run dev                  # http://localhost:3000
```

Get a free token at https://huggingface.co/settings/tokens (role: **read**).

## Deploy to Vercel

1. Push this folder to a Git repo and **Import** it in Vercel.
2. In **Project Settings → Environment Variables**, add:
   - `HF_API_TOKEN` = your Hugging Face token
3. Deploy. No other configuration is required — `app/api/detect/route.ts`
   already sets `maxDuration = 60` for cold starts.

## How the backend works

`app/api/detect/route.ts` receives the image as a **base64 string in a JSON
body** and forwards it to Hugging Face as `{ inputs: base64String }`. This is
deliberate: sending binary bodies (`File` / `Buffer` / `ArrayBuffer`) through
`fetch` can crash the Next.js 15 runtime. It explicitly handles `503`
(cold start, with `estimated_time`), `401/403` (bad token), `429` (rate limit),
and network failures, always returning JSON.

## Files

| File | Purpose |
|------|---------|
| `tailwind.config.ts` | Palette (ink/charcoal/panel/gold) + shimmer animation |
| `app/globals.css` | Base styles, shimmer/skeleton components |
| `app/layout.tsx` | Playfair Display + Inter via `next/font/google` |
| `app/page.tsx` | Upload, preview, loading/countdown, results UI |
| `app/api/detect/route.ts` | HF inference proxy + error handling |
