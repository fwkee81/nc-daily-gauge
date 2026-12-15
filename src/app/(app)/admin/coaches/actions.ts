"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getCurrentCoach, getCurrentUser } from "@/lib/auth";
import { SUPER_ADMIN_EMAIL } from "@/lib/constants";
import type { CoachLevel, NcPosition } from "@/lib/types/database";

export interface CoachFormInput {
  name: string;
  contact: string;
  dob: string;
  sponsorId: string | null;
  memberId: string;
  level: CoachLevel;
  ncPosition: NcPosition;
  // A name, not an id — same find-or-create-by-name as onboarding
  // (completeOnboarding() in src/app/onboarding/actions.ts), since this is
  // the only way to move a coach to a brand-new club (e.g. an Internship
  // graduating to run their own) without them going through onboarding
  // again on their existing account.
  ncClubName: string;
}

// RLS already enforces this (coaches_update_admin requires is_super_admin()),
// but checking here too gives a clear error instead of a raw Postgres one.
async function requireSuperAdmin() {
  const user = await getCurrentUser();
  return user?.email === SUPER_ADMIN_EMAIL;
}

export async function updateCoach(id: string, input: CoachFormInput) {
  const coach = await getCurrentCoach();
  if (!coach || !coach.is_admin) {
    return { error: "Not authorized." };
  }
  if (!(await requireSuperAdmin())) {
    return { error: "Only the network admin can edit coach profiles." };
  }

  const supabase = await createClient();

  // Same find-or-create-by-name as completeOnboarding() — resolves to the
  // existing club if one matches (case-insensitive), otherwise creates it.
  const trimmedClubName = input.ncClubName.trim();
  if (!trimmedClubName) return { error: "Nutrition club name is required." };

  const { data: existingClub } = await supabase
    .from("nc_clubs")
    .select("id")
    .ilike("name", trimmedClubName)
    .maybeSingle();

  let clubId = existingClub?.id as string | undefined;
  if (!clubId) {
    const { data: newClub, error: clubError } = await supabase
      .from("nc_clubs")
      .insert({ name: trimmedClubName })
      .select("id")
      .single();

    if (clubError || !newClub) {
      return { error: clubError?.message ?? "Could not create the nutrition club." };
    }
    clubId = newClub.id as string;
  }

  const { error } = await supabase
    .from("coaches")
    .update({
      name: input.name,
      contact: input.contact,
      dob: input.dob,
      sponsor_id: input.sponsorId,
      member_id: input.memberId.trim(),
      level: input.level,
      nc_position: input.ncPosition,
      nc_club_id: clubId,
    })
    .eq("id", id);

  if (error) return { error: error.message };

  revalidatePath("/admin/coaches");
  return { success: true };
}

// Soft delete, same reasoning as customers: checkins/customers reference
// coaches, so "removing" a coach sets active = false instead of deleting.
export async function deactivateCoach(id: string) {
  const coach = await getCurrentCoach();
  if (!coach || !coach.is_admin) {
    return { error: "Not authorized." };
  }
  if (!(await requireSuperAdmin())) {
    return { error: "Only the network admin can remove a coach." };
  }
  if (coach.id === id) {
    return { error: "You can't deactivate your own coach account." };
  }

  const supabase = await createClient();
  const { error } = await supabase.from("coaches").update({ active: false }).eq("id", id);

  if (error) return { error: error.message };

  revalidatePath("/admin/coaches");
  return { success: true };
}
