"use client";
import * as tus from "tus-js-client";
import { supabaseBrowser } from "@/lib/supabase/client";

// Upload retomável direto para o Storage (o RLS só deixa gravar na pasta do próprio usuário).
export async function uploadVideo(opts: { supabaseUrl: string; bucket: string; path: string; blob: Blob; contentType: string; onProgress: (pct: number) => void }) {
  const { data } = await supabaseBrowser().auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error("Sua sessão expirou. Entre de novo.");
  const projectRef = new URL(opts.supabaseUrl).hostname.split(".")[0];
  const endpoint = opts.supabaseUrl.includes("supabase.co")
    ? `https://${projectRef}.storage.supabase.co/storage/v1/upload/resumable`
    : `${opts.supabaseUrl}/storage/v1/upload/resumable`;

  await new Promise<void>((resolve, reject) => {
    const upload = new tus.Upload(opts.blob, {
      endpoint,
      retryDelays: [0, 2000, 5000, 10000, 20000],
      headers: { authorization: `Bearer ${token}`, "x-upsert": "true" },
      uploadDataDuringCreation: true,
      removeFingerprintOnSuccess: true,
      chunkSize: 6 * 1024 * 1024, // exigido pelo Supabase
      metadata: { bucketName: opts.bucket, objectName: opts.path, contentType: opts.contentType, cacheControl: "3600" },
      onError: (e) => reject(new Error(`Falha no envio: ${e.message}`)),
      onProgress: (sent, total) => opts.onProgress(Math.round((sent / total) * 100)),
      onSuccess: () => resolve(),
    });
    upload.findPreviousUploads().then((prev) => {
      if (prev.length) upload.resumeFromPreviousUpload(prev[0]);
      upload.start();
    });
  });
}
