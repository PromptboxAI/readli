import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { parentSecondary } from "@/components/brand/buttons";
import { FamilyOff, FamilyShell, NeedsGrownUp, PreviewNote } from "@/components/family/FamilyShell";
import { AccountVoiceControls } from "@/components/family/AccountVoiceControls";
import { MyVoiceSharing } from "@/components/family/MyVoiceSharing";
import { currentAdult } from "@/lib/auth/adult";
import { serverConfig } from "@/lib/server/config";
import { VoiceModelUpgrade } from "@/components/family/VoiceModelUpgrade";
import { accountVoiceDeps, voiceModelStatus } from "@/lib/voice/account-voices";
import { familyPage } from "@/lib/family/page-data";
import { myVoices } from "@/lib/family/service";
import { familyStore } from "@/lib/family/session";
import { BackLink } from "@/components/family/BackLink";
import { backFrom } from "@/lib/family/settings-nav";
import { ShareClip } from "@/components/voice/ShareClip";
import { clipSource } from "@/lib/voice/clip-source";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "My voice | Readli" };

export default async function MyVoicePage({ searchParams }: { searchParams: Promise<{ from?: string }> }) {
  const page = await familyPage();
  if (!page.enabled) return <FamilyOff />;
  if (page.session?.actor.kind !== "adult") return <NeedsGrownUp text="Sign in to manage your voice." />;
  const voices = await myVoices((await familyStore(page.session))!, page.session.actor);
  // A signed-in grown-up manages their real recording here; the preview family has none.
  const deps = page.session.account ? accountVoiceDeps(serverConfig()) : null;
  const user = deps ? await currentAdult() : null;
  const recording = deps && user ? await deps.store.findVoice(user.id).catch(() => null) : null;
  const model = deps && user ? await voiceModelStatus(deps, user.id).catch(() => null) : null;
  const me = page.session.actor.adultId;
  const parent = (page.state?.members ?? []).some((m) => m.adultId === me && m.role === "guardian" && m.removedAt === null);
  // Storytellers have their own free Readli Voice home, outside the family portal.
  if (page.session.account && !parent) redirect("/voice");
  const clip = user && recording?.status === "ready" ? await clipSource(user) : null;
  return (
    <FamilyShell>
      <PreviewNote />
      <BackLink {...backFrom((await searchParams).from, { href: "/family", label: "My Family" })} />
      <h1 className="font-display text-4xl font-semibold">My voice</h1>
      {model?.canUpgrade && <VoiceModelUpgrade />}
      {user && <AccountVoiceControls voice={recording && { status: recording.status, version: recording.version, updatedAt: recording.updatedAt }} />}
      {recording?.status === "ready" && (
        <section className="flex flex-col items-start gap-3 rounded-[var(--radius-panel)] bg-sky/40 p-6" data-testid="invite-family-card">
          <h2 className="font-display text-2xl font-semibold">Share your voice with another family</h2>
          <p className="max-w-2xl">
            Invite another family to connect your voice. Their parents choose which children hear you, and you can stop sharing at any time.
          </p>
          <Link href="/voice/invite" className={parentSecondary}>
            Share my voice
          </Link>
          {parent && (
            <p className="text-sm">
              Adding someone to your own family?{" "}
              <Link href="/family/narrators#invite" className="font-semibold underline">
                Invite a storyteller
              </Link>{" "}
              from Family storytellers.
            </p>
          )}
        </section>
      )}
      {clip && <ShareClip previewId={clip.previewId} content={clip.content} />}
      <h2 className="font-display text-2xl font-semibold">Who can use it</h2>
      <p className="max-w-2xl text-lg">
        Your voice is private by default. Sharing it with a family makes it available to that family&apos;s parents,
        who then choose, child by child, whether their kids can hear it. Being connected on a family tree never shares
        it. You can stop sharing at any time.
      </p>
      <MyVoiceSharing initial={voices} recorded={Boolean(recording && recording.status !== "deleted")} />
    </FamilyShell>
  );
}
