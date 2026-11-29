import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { supportProblems } from "./problems";

type Row = Record<string, unknown>;

/** Just enough of the Supabase query builder for the problems queue. */
function fakeDb(tables: Record<string, Row[]>, emails: Record<string, string>) {
  const from = (table: string) => {
    const tests: ((r: Row) => boolean)[] = [];
    const add = (t: (r: Row) => boolean) => {
      tests.push(t);
      return builder;
    };
    const builder = {
      select: () => builder,
      eq: (k: string, v: unknown) => add((r) => r[k] === v),
      in: (k: string, v: unknown[]) => add((r) => v.includes(r[k])),
      is: (k: string, v: unknown) => add((r) => (r[k] ?? null) === v),
      gte: (k: string, v: string) => add((r) => String(r[k]) >= v),
      gt: (k: string, v: string) => add((r) => String(r[k]) > v),
      not: () => builder,
      order: () => builder,
      limit: () => builder,
      then: (resolve: (v: unknown) => unknown) => Promise.resolve({ data: (tables[table] ?? []).filter((r) => tests.every((t) => t(r))), error: null }).then(resolve),
    };
    return builder;
  };
  const auth = { admin: { getUserById: async (id: string) => ({ data: { user: emails[id] ? { email: emails[id] } : null } }) } };
  return { from, auth } as unknown as SupabaseClient;
}

describe("problems queue", () => {
  const now = new Date("2026-11-28T12:00:00Z");

  it("shows who, which voice and why for a failed preparation, even after it let go of its sentences", async () => {
    const db = fakeDb(
      {
        narration_jobs: [
          {
            id: "j1",
            library_key: "lib1",
            household_id: "h1",
            requested_by: "u1",
            scope: "book",
            sentence_ids: ["s1", "s2", "s3"],
            reservations: { s1: [{ lotId: "l", credits: 1 }] },
            status: "failed",
            created_at: "2026-11-27T10:00:00Z",
            finished_at: "2026-11-27T10:05:00Z",
          },
        ],
        narration_segments: [
          { library_key: "lib1", sentence_id: "s1", job_id: "j1", status: "ready", storage_key: "a", ready_at: "2026-11-27T10:01:00Z", error: null },
          { library_key: "lib1", sentence_id: "s2", job_id: null, status: "failed", storage_key: null, ready_at: null, error: "quota_exceeded" },
          { library_key: "lib1", sentence_id: "s3", job_id: null, status: "failed", storage_key: null, ready_at: null, error: "quota_exceeded" },
          { library_key: "lib1", sentence_id: "other", job_id: null, status: "failed", storage_key: null, ready_at: null, error: "not this job" },
        ],
        households: [{ id: "h1", name: "The Parks" }],
        narration_libraries: [{ key: "lib1", book_slug: "no-such-book", voice_id: "v1" }],
        voice_profiles: [{ id: "v1", display_name: "Grandma" }],
        narration_credit_lots: [],
      },
      { u1: "sam@example.com" },
    );
    const { failed } = await supportProblems(db, now);
    expect(failed).toHaveLength(1);
    expect(failed[0]).toMatchObject({
      family: "The Parks",
      voice: "Grandma",
      voiceId: "v1",
      requestedBy: "sam@example.com",
      requestedById: "u1",
      chapter: null,
      ready: 1,
      sentences: 3,
      error: "quota_exceeded",
      failedSentences: 2,
      free: false,
    });
  });
});
