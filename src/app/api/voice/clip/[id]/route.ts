import { withContributor } from "@/lib/invitations/http";
import { ownPreviewAudioUrl, track } from "@/lib/invitations/server";
import { fail } from "@/lib/server/http";

export const dynamic = "force-dynamic";

/**
 * The audio for a shareable clip: the signed-in storyteller's own preview, and nobody else's (Kevin chose
 * owner-only clips). Served from here rather than a storage link so the browser can turn it into a video.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return withContributor(
    async (ctx, user) => {
      const url = await ownPreviewAudioUrl(ctx.db, ctx.deps, user.id, id);
      if (!url) return fail(404, "no_preview", "That reading isn't available any more. Choose a passage again.");
      const res = await fetch(url);
      if (!res.ok) return fail(502, "audio_unavailable", "We couldn't load your reading just now. Please try again.");
      await track(ctx.db, "voice_clip_audio", { preview: id }, user.id);
      return new Response(await res.arrayBuffer(), {
        headers: { "content-type": res.headers.get("content-type") ?? "audio/mpeg", "cache-control": "private, no-store" },
      });
    },
    { key: "voice-clip", limit: 6 },
  );
}
