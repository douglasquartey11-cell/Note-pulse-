/**
 * Stage 5 (Priority 5) Foundation: Optional Collaborative & Social Domain Model.
 *
 * All user data in NotePulse defaults to strictly private (RLS user_id = auth.uid()).
 * Future collaborative features (Study Groups, Shared Flashcard Decks, Shared Quizzes,
 * Quiz Battles, and Opt-In Leaderboards) must require explicit user opt-in and
 * clear visibility/permission scopes defined below.
 */

export type ShareVisibility = "private" | "study_group" | "unlisted_link";

export type StudyGroupRole = "owner" | "moderator" | "member";

export interface StudyGroup {
  id: string;
  name: string;
  course_code: string | null;
  created_by: string;
  invite_code: string;
  is_leaderboard_enabled: boolean;
  created_at: string;
}

export interface StudyGroupMember {
  group_id: string;
  user_id: string;
  role: StudyGroupRole;
  display_on_leaderboard: boolean; // Explicit opt-in privacy toggle
  joined_at: string;
}

export interface SharedDeckPermission {
  id: string;
  owner_user_id: string;
  course_id: string;
  visibility: ShareVisibility;
  study_group_id: string | null;
  allow_clone_to_library: boolean;
  expires_at: string | null;
  created_at: string;
}

export interface SharedQuizChallenge {
  id: string;
  quiz_id: string;
  study_group_id: string | null;
  host_user_id: string;
  mode: "async_challenge" | "live_quiz_battle";
  status: "open" | "in_progress" | "completed";
  created_at: string;
}
