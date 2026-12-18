"use server";

import { createClient } from "@/lib/supabase/server";
import { revalidatePath } from "next/cache";

import { PROFILE_MAX_CHARS } from "./limits";
import { isInterviewState, type InterviewState } from "./interview";

export type ReadResult<T> = { data: T; error: string | null };

export async function getProfileContent(): Promise<ReadResult<string>> {
  const supabase = await createClient();
  const { data: userData, error: authError } = await supabase.auth.getUser();
  if (authError || !userData.user) {
    return { data: "", error: "Could not read your profile facts: not signed in." };
  }

  const { data, error } = await supabase
    .from("user_profile")
    .select("content")
    .eq("user_id", userData.user.id)
    .maybeSingle();

  if (error) {
    return { data: "", error: `Could not read your profile facts: ${error.message}` };
  }
  if (!data) return { data: "", error: null };
  return { data: data.content ?? "", error: null };
}

/** Where the owner is in the scripted interview, or null if it was never
 *  started. The web app may only read this table (PS-12's policy), so the card
 *  links to chat rather than writing a pause itself. */
export async function getInterviewState(): Promise<ReadResult<InterviewState | null>> {
  const supabase = await createClient();
  const { data: userData, error: authError } = await supabase.auth.getUser();
  if (authError || !userData.user) {
    return { data: null, error: "Could not read your interview progress: not signed in." };
  }

  const { data, error } = await supabase
    .from("interview_state")
    .select("status,group_idx,q_idx,updated_at")
    .eq("user_id", userData.user.id)
    .maybeSingle();

  if (error) {
    return { data: null, error: `Could not read your interview progress: ${error.message}` };
  }
  if (!data || !isInterviewState(data)) return { data: null, error: null };
  return { data, error: null };
}

export type Directive = {
  id: string;
  directive: string;
  scope: string;
  source: string;
  weight: number;
  created_at: string;
};

/** Active learned directives, strongest first — the same order the worker
 *  renders them into the system prompt. */
export async function getDirectives(): Promise<ReadResult<Directive[]>> {
  const supabase = await createClient();
  const { data: userData, error: authError } = await supabase.auth.getUser();
  if (authError || !userData.user) {
    return { data: [], error: "Could not read your learned rules: not signed in." };
  }

  const { data, error } = await supabase
    .from("brain_directives")
    .select("id, directive, scope, source, weight, created_at")
    .eq("user_id", userData.user.id)
    .eq("active", true)
    .order("weight", { ascending: false })
    .order("created_at", { ascending: true });

  if (error) {
    return { data: [], error: `Could not read your learned rules: ${error.message}` };
  }
  return { data: (data ?? []) as Directive[], error: null };
}

/** Retire a directive. Soft-delete: the row stays for audit, matching the
 *  project's no-hard-deletes rule. The worker picks the change up within 10s
 *  via its brain poll. */
export async function retireDirective(id: string): Promise<{ success: boolean; error?: string }> {
  const supabase = await createClient();
  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) return { success: false, error: "Not authenticated" };

  const { error } = await supabase
    .from("brain_directives")
    .update({ active: false })
    .eq("id", id)
    .eq("user_id", userData.user.id);

  if (error) return { success: false, error: error.message };

  revalidatePath("/profile");
  return { success: true };
}

export async function saveProfileContent(content: string): Promise<{ success: boolean; error?: string }> {
  if (content.length > PROFILE_MAX_CHARS) {
    return { success: false, error: `Too long: ${content.length} of ${PROFILE_MAX_CHARS} characters. Trim it first.` };
  }
  const supabase = await createClient();
  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) return { success: false, error: "Not authenticated" };

  const { error } = await supabase
    .from("user_profile")
    .upsert({ 
      user_id: userData.user.id, 
      content 
    }, { onConflict: "user_id" });

  if (error) {
    return { success: false, error: error.message };
  }
  
  revalidatePath("/profile");
  return { success: true };
}
