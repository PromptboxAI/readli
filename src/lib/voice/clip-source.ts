import { invitationContext } from "@/lib/invitations/context";
import { contributorState } from "@/lib/invitations/server";
import { findCatalogBook } from "@/lib/library/catalog";

export interface ClipSource {
  /** The storyteller's own preview the clip reads, or null when they haven't chosen a passage yet. */
  previewId: string | null;
  content: { name: string; title: string; coverUrl: string | null } | null;
}

/**
 * What the "Share a 20-second clip" card on the storyteller's own voice page needs: their approved
 * invitation preview (or the draft they're trying out) and its book. Null where invitations aren't set up.
 */
export async function clipSource(user: { id: string; name: string }): Promise<ClipSource | null> {
  const ctx = invitationContext();
  if (!ctx) return null;
  const state = await contributorState(ctx.db, ctx.deps, user).catch(() => null);
  if (!state || state.blocker === "no_voice" || state.blocker === "voice_processing") return null;
  const preview = state.approved ?? state.draft;
  const book = preview ? findCatalogBook(preview.book) : null;
  if (!preview || !book) return { previewId: null, content: null };
  return { previewId: preview.id, content: { name: state.displayName, title: book.title, coverUrl: book.coverUrl } };
}
