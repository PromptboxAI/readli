"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { parentPrimary, parentSecondary } from "@/components/brand/buttons";
import { CLIP, clipCaption, clipFileName } from "@/lib/voice/clip";
import { canMakeClips, makeClip, type ClipContent } from "./render-clip";

type Phase = { kind: "idle" } | { kind: "making"; progress: number } | { kind: "ready"; url: string; file: File } | { kind: "error"; message: string };

/**
 * "Share a 20-second clip" on the storyteller's own voice page: a short video of them reading their
 * invitation passage, with a small Readli watermark and end card. Only the voice's owner sees this (the
 * audio route checks it too). The video is made right here in the browser and handed to the phone's share
 * sheet or saved; Readli doesn't keep it.
 */
export function ShareClip({ previewId, content }: { previewId: string | null; content: ClipContent | null }) {
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const [supported, setSupported] = useState(true);
  const [canShareFiles, setCanShareFiles] = useState(false);

  useEffect(() => {
    setSupported(canMakeClips());
  }, []);
  useEffect(() => () => {
    if (phase.kind === "ready") URL.revokeObjectURL(phase.url);
  }, [phase]);

  async function make() {
    if (!previewId || !content) return;
    setPhase({ kind: "making", progress: 0 });
    try {
      const res = await fetch(`/api/voice/clip/${encodeURIComponent(previewId)}`, { cache: "no-store" });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { message?: string } | null;
        throw new Error(body?.message ?? "We couldn't load your reading just now. Please try again.");
      }
      const made = await makeClip(await res.arrayBuffer(), content, (progress) => setPhase({ kind: "making", progress }));
      const file = new File([made.blob], clipFileName(content.name, content.title, made.format.ext), { type: made.blob.type });
      setCanShareFiles(typeof navigator.canShare === "function" && navigator.canShare({ files: [file] }));
      setPhase({ kind: "ready", url: URL.createObjectURL(made.blob), file });
    } catch (err) {
      setPhase({ kind: "error", message: err instanceof Error && err.message ? err.message : "Something went wrong making your clip. Please try again." });
    }
  }

  async function share(file: File) {
    if (!content) return;
    try {
      await navigator.share({ files: [file], title: `${content.name} reads ${content.title}`, text: clipCaption(content.name, content.title) });
    } catch {
      // Closing the share sheet isn't an error.
    }
  }

  return (
    <section className="flex flex-col items-start gap-3 rounded-[var(--radius-panel)] bg-coral/15 p-6" data-testid="share-clip">
      <h2 className="font-display text-2xl font-semibold">Share a 20-second clip</h2>
      {!previewId || !content ? (
        <>
          <p className="max-w-2xl">Choose a story passage to read in your voice, and you can turn it into a short video to post or send.</p>
          <Link href="/voice/invite?step=story" className={parentSecondary}>
            Choose a passage
          </Link>
        </>
      ) : !supported ? (
        <p className="max-w-2xl">This browser can&apos;t make videos. Try Chrome or Safari on your phone or computer.</p>
      ) : (
        <>
          <p className="max-w-2xl">
            A short video of you reading <em>{content.title}</em>, with a small Readli mark. Only you can make clips of your voice,
            and Readli doesn&apos;t keep them, so it&apos;s yours to share where you like.
          </p>
          {phase.kind === "idle" && (
            <button type="button" className={parentPrimary} onClick={make} data-testid="share-clip-make">
              Make my clip
            </button>
          )}
          {phase.kind === "making" && (
            <div className="flex w-full max-w-md flex-col gap-2" role="status" aria-live="polite">
              <p>Making your clip… this takes about {CLIP.seconds} seconds.</p>
              <div className="h-2 w-full overflow-hidden rounded-full bg-ink/10">
                <div className="h-full rounded-full bg-ink transition-[width]" style={{ width: `${Math.round(phase.progress * 100)}%` }} />
              </div>
            </div>
          )}
          {phase.kind === "ready" && (
            <div className="flex w-full flex-col items-start gap-3">
              <video src={phase.url} controls playsInline className="w-full max-w-[260px] rounded-2xl bg-ink" aria-label={`${content.name} reading ${content.title}`} data-testid="share-clip-video" />
              <div className="flex flex-wrap gap-3">
                {canShareFiles && (
                  <button type="button" className={parentPrimary} onClick={() => share(phase.file)} data-testid="share-clip-share">
                    Share
                  </button>
                )}
                <a href={phase.url} download={phase.file.name} className={canShareFiles ? parentSecondary : parentPrimary} data-testid="share-clip-download">
                  Save video
                </a>
                <button type="button" className={parentSecondary} onClick={make}>
                  Make it again
                </button>
              </div>
            </div>
          )}
          {phase.kind === "error" && (
            <div className="flex flex-col items-start gap-3">
              <p role="alert" className="text-coral-deep">
                {phase.message}
              </p>
              <button type="button" className={parentSecondary} onClick={make}>
                Try again
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
