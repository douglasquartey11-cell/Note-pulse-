export type CourseColor = "indigo" | "emerald" | "amber" | "rose" | "sky" | "violet";

export type WeekdayKey = "mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun";

export type WeeklyAvailabilityMinutes = Record<WeekdayKey, number>;

export const DEFAULT_WEEKLY_AVAILABILITY: WeeklyAvailabilityMinutes = {
  mon: 45,
  tue: 45,
  wed: 45,
  thu: 45,
  fri: 45,
  sat: 60,
  sun: 60,
};

export type StudyLevel = "university" | "high_school" | "self_learning";
export type TeachingMode = "professor" | "beginner" | "exam" | "buddy" | "socratic";
export type DocumentKind = "lecture" | "past_paper" | "notes";
export type FlashcardMode = "recall" | "explain" | "apply" | "compare";
export type CognitiveLevel = 1 | 2 | 3 | 4 | 5;

export interface NotificationPreferences {
  due_cards: boolean;
  exam_reminders: boolean;
  streak_reminders: boolean;
  progress_updates: boolean;
}

export interface Profile {
  id: string;
  email: string | null;
  full_name: string | null;
  weekly_availability_minutes: WeeklyAvailabilityMinutes;
  daily_new_card_limit: number;
  study_level?: StudyLevel | null;
  subjects?: string[];
  daily_study_minutes?: number;
  preferred_teaching_mode?: TeachingMode;
  notification_preferences?: NotificationPreferences;
  onboarding_completed_at?: string | null;
  created_at: string;
  updated_at: string;
}

export interface Course {
  id: string;
  user_id: string;
  title: string;
  description: string | null;
  exam_date: string | null;
  semester?: string | null;
  color: CourseColor;
  created_at: string;
  updated_at: string;
}

export type DocumentStatus = "uploading" | "uploaded" | "processing" | "ready" | "failed";

export interface StudyDocument {
  id: string;
  user_id: string;
  course_id: string;
  file_name: string;
  storage_path: string;
  file_size_bytes: number;
  page_count: number | null;
  status: DocumentStatus;
  error_message: string | null;
  module_label?: string | null;
  document_kind?: DocumentKind;
  created_at: string;
  updated_at: string;
}

export type GenerationJobType = "flashcards" | "quiz";
export type GenerationJobStatus =
  | "queued"
  | "extracting"
  | "generating"
  | "validating"
  | "completed"
  | "failed";

export interface GenerationJob {
  id: string;
  user_id: string;
  course_id: string;
  document_id: string | null;
  job_type: GenerationJobType;
  status: GenerationJobStatus;
  progress: number;
  stage_message: string | null;
  result_count: number;
  result_id: string | null;
  error_message: string | null;
  model_used: string | null;
  attempts: number;
  inngest_event_id: string | null;
  started_at: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface Flashcard {
  id: string;
  user_id: string;
  course_id: string;
  document_id: string | null;
  front: string;
  back: string;
  source_page: number;
  source_excerpt: string | null;
  card_mode?: FlashcardMode;
  due_at: string;
  stability: number;
  difficulty: number;
  elapsed_days: number;
  scheduled_days: number;
  learning_steps: number;
  reps: number;
  lapses: number;
  state: 0 | 1 | 2 | 3;
  last_review_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface ReviewLog {
  id: string;
  user_id: string;
  flashcard_id: string;
  course_id: string;
  rating: 1 | 2 | 3 | 4;
  state: 0 | 1 | 2 | 3;
  due_at: string;
  stability: number;
  difficulty: number;
  elapsed_days: number;
  scheduled_days: number;
  reviewed_at: string;
}

export interface Quiz {
  id: string;
  user_id: string;
  course_id: string;
  document_id: string | null;
  title: string;
  question_count: number;
  created_at: string;
}

export interface QuizQuestion {
  id: string;
  user_id: string;
  quiz_id: string;
  position: number;
  question: string;
  options: [string, string, string, string];
  correct_index: 0 | 1 | 2 | 3;
  explanation: string;
  source_page: number;
  cognitive_level?: CognitiveLevel;
  concept_title?: string | null;
}

export interface QuizAttempt {
  id: string;
  user_id: string;
  quiz_id: string;
  course_id: string;
  answers: Array<{
    question_id: string;
    selected_index: number;
    is_correct: boolean;
  }>;
  score: number;
  total_questions: number;
  completed_at: string;
}

export interface ScheduleCompletion {
  id: string;
  user_id: string;
  course_id: string;
  scheduled_date: string;
  block_type: "review_cards" | "new_cards" | "practice_quiz";
  completed_at: string;
}

export interface DocumentSummaryRecord {
  id: string;
  user_id: string;
  course_id: string | null;
  document_id: string | null;
  source_name: string;
  source_kind: "pdf" | "pptx" | "ppt" | "epub" | "txt";
  unit_label: "page" | "slide" | "chapter" | "section";
  page_count: number;
  depth: "executive" | "comprehensive" | "deep_dive";
  title: string;
  overview: string;
  key_takeaways: string[];
  sections: Array<{
    heading: string;
    page_range: string;
    summary: string;
    key_points: string[];
  }>;
  key_terms: Array<{
    term: string;
    definition: string;
    source_page?: number | null;
  }>;
  study_questions: Array<{
    question: string;
    hint: string;
  }>;
  calculations?: Array<{
    title: string;
    formula: string;
    variables?: Array<{
      symbol: string;
      meaning: string;
      unit?: string | null;
    }>;
    steps: string[];
    result: string;
    source_page?: number | null;
  }>;
  diagrams?: Array<{
    title: string;
    caption: string;
    svg_markup: string;
    source_page?: number | null;
  }>;
  source_images?: Array<{
    id: string;
    pageNumber: number;
    mimeType: string;
    dataUrl: string;
    caption: string;
  }>;
  model_used: string;
  created_at: string;
}

export interface ConceptMasteryRecord {
  id: string;
  user_id: string;
  course_id: string;
  document_id: string | null;
  concept_key: string;
  concept_title: string;
  module_label: string | null;
  understanding_score: number;
  recall_score: number;
  application_score: number;
  accuracy_score: number;
  confidence_score: number;
  mastery_score: number;
  mistake_count: number;
  difficulty_level: CognitiveLevel;
  review_interval_days: number;
  last_reviewed_at: string | null;
  next_review_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface MistakeLogRecord {
  id: string;
  user_id: string;
  course_id: string;
  document_id: string | null;
  concept_title: string;
  question: string;
  user_answer: string;
  correct_answer: string;
  misconception: string | null;
  memory_hook: string | null;
  retry_passed: boolean;
  source_page: number | null;
  created_at: string;
}

export interface StudySessionRecord {
  id: string;
  user_id: string;
  course_id: string | null;
  target_minutes: number;
  duration_seconds: number;
  accuracy_pct: number | null;
  concepts_improved: number;
  needs_review_count: number;
  missions: Array<{ id: string; label: string; completed: boolean }>;
  completed_at: string;
}
