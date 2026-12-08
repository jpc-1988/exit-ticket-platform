// Generated from the Supabase schema. Regenerate after each migration.
export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  __InternalSupabase: {
    PostgrestVersion: "14.18"
  }
  public: {
    Tables: {
      access_log: {
        Row: {
          action: string
          actor_id: string
          at: string
          id: number
          student_id: string
        }
        Insert: {
          action: string
          actor_id: string
          at?: string
          id?: number
          student_id: string
        }
        Update: {
          action?: string
          actor_id?: string
          at?: string
          id?: number
          student_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "access_log_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "teachers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "access_log_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
        ]
      }
      accommodations: {
        Row: {
          extra_time_pct: number
          plain_language: boolean
          read_aloud: boolean
          student_id: string
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          extra_time_pct?: number
          plain_language?: boolean
          read_aloud?: boolean
          student_id: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          extra_time_pct?: number
          plain_language?: boolean
          read_aloud?: boolean
          student_id?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "accommodations_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: true
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "accommodations_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "teachers"
            referencedColumns: ["id"]
          },
        ]
      }
      invites: {
        Row: {
          code: string
          created_at: string
          created_by: string
          expires_at: string
          note: string
          role: string
          used_at: string | null
          used_by: string | null
        }
        Insert: {
          code: string
          created_at?: string
          created_by: string
          expires_at?: string
          note?: string
          role: string
          used_at?: string | null
          used_by?: string | null
        }
        Update: {
          code?: string
          created_at?: string
          created_by?: string
          expires_at?: string
          note?: string
          role?: string
          used_at?: string | null
          used_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "invites_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "teachers"
            referencedColumns: ["id"]
          },
        ]
      }
      section_shares: {
        Row: {
          created_at: string
          section_id: string
          specialist_id: string
        }
        Insert: {
          created_at?: string
          section_id: string
          specialist_id: string
        }
        Update: {
          created_at?: string
          section_id?: string
          specialist_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "section_shares_section_id_fkey"
            columns: ["section_id"]
            isOneToOne: false
            referencedRelation: "sections"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "section_shares_specialist_id_fkey"
            columns: ["specialist_id"]
            isOneToOne: false
            referencedRelation: "teachers"
            referencedColumns: ["id"]
          },
        ]
      }
      support_notes: {
        Row: {
          author_id: string | null
          body: string
          created_at: string
          id: string
          kind: string
          student_id: string
        }
        Insert: {
          author_id?: string | null
          body: string
          created_at?: string
          id?: string
          kind?: string
          student_id: string
        }
        Update: {
          author_id?: string | null
          body?: string
          created_at?: string
          id?: string
          kind?: string
          student_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "support_notes_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "teachers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "support_notes_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
        ]
      }
      support_status: {
        Row: {
          status: string
          student_id: string
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          status?: string
          student_id: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          status?: string
          student_id?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "support_status_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: true
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "support_status_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "teachers"
            referencedColumns: ["id"]
          },
        ]
      }
      teacher_specialists: {
        Row: {
          created_at: string
          specialist_id: string
          teacher_id: string
        }
        Insert: {
          created_at?: string
          specialist_id: string
          teacher_id: string
        }
        Update: {
          created_at?: string
          specialist_id?: string
          teacher_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "teacher_specialists_specialist_id_fkey"
            columns: ["specialist_id"]
            isOneToOne: false
            referencedRelation: "teachers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "teacher_specialists_teacher_id_fkey"
            columns: ["teacher_id"]
            isOneToOne: false
            referencedRelation: "teachers"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_feedback: {
        Row: {
          comment: string | null
          created_at: string
          edit: Json | null
          id: string
          reasons: string[]
          session_id: string
          snapshot: string
          target_id: string
          target_kind: string
          teacher_id: string
          updated_at: string
          verdict: string
        }
        Insert: {
          comment?: string | null
          created_at?: string
          edit?: Json | null
          id?: string
          reasons?: string[]
          session_id: string
          snapshot?: string
          target_id: string
          target_kind: string
          teacher_id?: string
          updated_at?: string
          verdict: string
        }
        Update: {
          comment?: string | null
          created_at?: string
          edit?: Json | null
          id?: string
          reasons?: string[]
          session_id?: string
          snapshot?: string
          target_id?: string
          target_kind?: string
          teacher_id?: string
          updated_at?: string
          verdict?: string
        }
        Relationships: [
          {
            foreignKeyName: "ai_feedback_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "sessions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_feedback_teacher_id_fkey"
            columns: ["teacher_id"]
            isOneToOne: false
            referencedRelation: "teachers"
            referencedColumns: ["id"]
          },
        ]
      }
      assignments: {
        Row: {
          round: number
          started_at: string | null
          answers: Json | null
          completed_at: string | null
          created_at: string
          due_at: string | null
          exercise_set_id: string
          id: string
          optional: boolean
          release_at: string
          status: Database["public"]["Enums"]["assignment_status"]
          student_id: string
        }
        Insert: {
          round?: number
          started_at?: string | null
          answers?: Json | null
          completed_at?: string | null
          created_at?: string
          due_at?: string | null
          exercise_set_id: string
          id?: string
          optional?: boolean
          release_at?: string
          status?: Database["public"]["Enums"]["assignment_status"]
          student_id: string
        }
        Update: {
          round?: number
          started_at?: string | null
          answers?: Json | null
          completed_at?: string | null
          created_at?: string
          due_at?: string | null
          exercise_set_id?: string
          id?: string
          optional?: boolean
          release_at?: string
          status?: Database["public"]["Enums"]["assignment_status"]
          student_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "assignments_exercise_set_id_fkey"
            columns: ["exercise_set_id"]
            isOneToOne: false
            referencedRelation: "exercise_sets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "assignments_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
        ]
      }
      courses: {
        Row: {
          created_at: string
          grade_level: number | null
          id: string
          name: string
          reading_level: string | null
          teacher_id: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          grade_level?: number | null
          id?: string
          name: string
          reading_level?: string | null
          teacher_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          grade_level?: number | null
          id?: string
          name?: string
          reading_level?: string | null
          teacher_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "courses_teacher_id_fkey"
            columns: ["teacher_id"]
            isOneToOne: false
            referencedRelation: "teachers"
            referencedColumns: ["id"]
          },
        ]
      }
      exercise_sets: {
        Row: {
          checker_note: string | null
          group_key: string
          misconceptions: string[]
          checker_passed: boolean | null
          content: Json
          created_at: string
          id: string
          mandatory: boolean
          minutes: number
          misconception_group: string | null
          objective_key: string
          round: number
          session_id: string
          tier: Database["public"]["Enums"]["tier"]
        }
        Insert: {
          checker_note?: string | null
          group_key?: string
          misconceptions?: string[]
          checker_passed?: boolean | null
          content: Json
          created_at?: string
          id?: string
          mandatory: boolean
          minutes: number
          misconception_group?: string | null
          objective_key: string
          round?: number
          session_id: string
          tier: Database["public"]["Enums"]["tier"]
        }
        Update: {
          checker_note?: string | null
          group_key?: string
          misconceptions?: string[]
          checker_passed?: boolean | null
          content?: Json
          created_at?: string
          id?: string
          mandatory?: boolean
          minutes?: number
          misconception_group?: string | null
          objective_key?: string
          round?: number
          session_id?: string
          tier?: Database["public"]["Enums"]["tier"]
        }
        Relationships: [
          {
            foreignKeyName: "exercise_sets_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "sessions"
            referencedColumns: ["id"]
          },
        ]
      }
      flags: {
        Row: {
          created_at: string
          assignment_id: string | null
          details: Json | null
          id: string
          item_id: string | null
          kind: Database["public"]["Enums"]["flag_kind"]
          note: string | null
          resolved_at: string | null
          session_id: string | null
          student_id: string | null
          teacher_id: string
        }
        Insert: {
          created_at?: string
          assignment_id?: string | null
          details?: Json | null
          id?: string
          item_id?: string | null
          kind: Database["public"]["Enums"]["flag_kind"]
          note?: string | null
          resolved_at?: string | null
          session_id?: string | null
          student_id?: string | null
          teacher_id: string
        }
        Update: {
          created_at?: string
          assignment_id?: string | null
          details?: Json | null
          id?: string
          item_id?: string | null
          kind?: Database["public"]["Enums"]["flag_kind"]
          note?: string | null
          resolved_at?: string | null
          session_id?: string | null
          student_id?: string | null
          teacher_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "flags_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "flags_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "sessions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "flags_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "flags_teacher_id_fkey"
            columns: ["teacher_id"]
            isOneToOne: false
            referencedRelation: "teachers"
            referencedColumns: ["id"]
          },
        ]
      }
      items: {
        Row: {
          checker_note: string | null
          explanation: string | null
          checker_passed: boolean | null
          correct_option: number | null
          excluded: boolean
          exclusion_reason: string | null
          id: string
          is_spaced_review: boolean
          misconceptions: Json
          objective_key: string
          options: Json | null
          position: number
          prompt: string
          review_of: Json | null
          rubric: Json | null
          session_id: string
          source_slides: number[]
          teacher_excluded: boolean
          teacher_written: boolean
          type: Database["public"]["Enums"]["item_type"]
        }
        Insert: {
          checker_note?: string | null
          explanation?: string | null
          checker_passed?: boolean | null
          correct_option?: number | null
          excluded?: boolean
          exclusion_reason?: string | null
          id?: string
          is_spaced_review?: boolean
          misconceptions?: Json
          objective_key: string
          options?: Json | null
          position: number
          prompt: string
          review_of?: Json | null
          rubric?: Json | null
          session_id: string
          source_slides?: number[]
          teacher_excluded?: boolean
          teacher_written?: boolean
          type: Database["public"]["Enums"]["item_type"]
        }
        Update: {
          checker_note?: string | null
          explanation?: string | null
          checker_passed?: boolean | null
          correct_option?: number | null
          excluded?: boolean
          exclusion_reason?: string | null
          id?: string
          is_spaced_review?: boolean
          misconceptions?: Json
          objective_key?: string
          options?: Json | null
          position?: number
          prompt?: string
          review_of?: Json | null
          rubric?: Json | null
          session_id?: string
          source_slides?: number[]
          teacher_excluded?: boolean
          teacher_written?: boolean
          type?: Database["public"]["Enums"]["item_type"]
        }
        Relationships: [
          {
            foreignKeyName: "items_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "sessions"
            referencedColumns: ["id"]
          },
        ]
      }
      materials: {
        Row: {
          created_at: string
          extracted_text: string | null
          id: string
          kind: Database["public"]["Enums"]["material_kind"]
          metadata: Json
          storage_path: string | null
          title: string
          unit_id: string
        }
        Insert: {
          created_at?: string
          extracted_text?: string | null
          id?: string
          kind: Database["public"]["Enums"]["material_kind"]
          metadata?: Json
          storage_path?: string | null
          title: string
          unit_id: string
        }
        Update: {
          created_at?: string
          extracted_text?: string | null
          id?: string
          kind?: Database["public"]["Enums"]["material_kind"]
          metadata?: Json
          storage_path?: string | null
          title?: string
          unit_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "materials_unit_id_fkey"
            columns: ["unit_id"]
            isOneToOne: false
            referencedRelation: "units"
            referencedColumns: ["id"]
          },
        ]
      }
      objective_scores: {
        Row: {
          created_at: string
          misconception_group: string | null
          objective_key: string
          score_pct: number
          session_id: string
          student_id: string
          tier: Database["public"]["Enums"]["tier"]
          tier_override: Database["public"]["Enums"]["tier"] | null
        }
        Insert: {
          created_at?: string
          misconception_group?: string | null
          objective_key: string
          score_pct: number
          session_id: string
          student_id: string
          tier: Database["public"]["Enums"]["tier"]
          tier_override?: Database["public"]["Enums"]["tier"] | null
        }
        Update: {
          created_at?: string
          misconception_group?: string | null
          objective_key?: string
          score_pct?: number
          session_id?: string
          student_id?: string
          tier?: Database["public"]["Enums"]["tier"]
          tier_override?: Database["public"]["Enums"]["tier"] | null
        }
        Relationships: [
          {
            foreignKeyName: "objective_scores_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "sessions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "objective_scores_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
        ]
      }
      quiz_results: {
        Row: {
          correct: number
          created_at: string
          errors: string[]
          score_pct: number
          session_id: string
          student_id: string
          tier: Database["public"]["Enums"]["tier"]
          tier_override: Database["public"]["Enums"]["tier"] | null
          total: number
        }
        Insert: {
          correct: number
          created_at?: string
          errors?: string[]
          score_pct: number
          session_id: string
          student_id: string
          tier: Database["public"]["Enums"]["tier"]
          tier_override?: Database["public"]["Enums"]["tier"] | null
          total: number
        }
        Update: {
          correct?: number
          created_at?: string
          errors?: string[]
          score_pct?: number
          session_id?: string
          student_id?: string
          tier?: Database["public"]["Enums"]["tier"]
          tier_override?: Database["public"]["Enums"]["tier"] | null
          total?: number
        }
        Relationships: [
          {
            foreignKeyName: "quiz_results_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "sessions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quiz_results_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
        ]
      }
      rechecks: {
        Row: {
          answers: Json | null
          assignment_id: string
          created_at: string
          id: string
          items: Json
          passed: boolean | null
          round: number
          score_pct: number | null
          student_id: string
        }
        Insert: {
          answers?: Json | null
          assignment_id: string
          created_at?: string
          id?: string
          items: Json
          passed?: boolean | null
          round: number
          score_pct?: number | null
          student_id: string
        }
        Update: {
          answers?: Json | null
          assignment_id?: string
          created_at?: string
          id?: string
          items?: Json
          passed?: boolean | null
          round?: number
          score_pct?: number | null
          student_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "rechecks_assignment_id_fkey"
            columns: ["assignment_id"]
            isOneToOne: false
            referencedRelation: "assignments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rechecks_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
        ]
      }
      reports: {
        Row: {
          content: Json
          created_at: string
          id: string
          kind: Database["public"]["Enums"]["report_kind"]
          section_id: string
          session_id: string | null
        }
        Insert: {
          content: Json
          created_at?: string
          id?: string
          kind: Database["public"]["Enums"]["report_kind"]
          section_id: string
          session_id?: string | null
        }
        Update: {
          content?: Json
          created_at?: string
          id?: string
          kind?: Database["public"]["Enums"]["report_kind"]
          section_id?: string
          session_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "reports_section_id_fkey"
            columns: ["section_id"]
            isOneToOne: false
            referencedRelation: "sections"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reports_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "sessions"
            referencedColumns: ["id"]
          },
        ]
      }
      responses: {
        Row: {
          answer: Json
          error_key: string | null
          graded_by: string | null
          item_id: string
          score: number | null
          student_id: string
          updated_at: string
        }
        Insert: {
          answer: Json
          error_key?: string | null
          graded_by?: string | null
          item_id: string
          score?: number | null
          student_id: string
          updated_at?: string
        }
        Update: {
          answer?: Json
          error_key?: string | null
          graded_by?: string | null
          item_id?: string
          score?: number | null
          student_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "responses_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "responses_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
        ]
      }
      sections: {
        Row: {
          difficulty: string
          fragile_threshold: number
          language: string
          passed_threshold: number
          quiz_items: number
          quiz_minutes: number
          short_items: number
          class_code: string
          course_id: string
          created_at: string
          current_unit_id: string | null
          id: string
          last_slide_covered: number
          name: string
        }
        Insert: {
          difficulty?: string
          fragile_threshold?: number
          language?: string
          passed_threshold?: number
          quiz_items?: number
          quiz_minutes?: number
          short_items?: number
          class_code: string
          course_id: string
          created_at?: string
          current_unit_id?: string | null
          id?: string
          last_slide_covered?: number
          name: string
        }
        Update: {
          difficulty?: string
          fragile_threshold?: number
          language?: string
          passed_threshold?: number
          quiz_items?: number
          quiz_minutes?: number
          short_items?: number
          class_code?: string
          course_id?: string
          created_at?: string
          current_unit_id?: string | null
          id?: string
          last_slide_covered?: number
          name?: string
        }
        Relationships: [
          {
            foreignKeyName: "sections_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sections_current_unit_id_fkey"
            columns: ["current_unit_id"]
            isOneToOne: false
            referencedRelation: "units"
            referencedColumns: ["id"]
          },
        ]
      }
      session_absences: {
        Row: {
          session_id: string
          student_id: string
        }
        Insert: {
          session_id: string
          student_id: string
        }
        Update: {
          session_id?: string
          student_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "session_absences_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "sessions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "session_absences_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
        ]
      }
      sessions: {
        Row: {
          due_at: string | null
          exercises_error: string | null
          exercises_status: string | null
          settings: Json
          error: string | null
          errors: Json
          generation: Json
          objectives: Json
          closed_at: string | null
          brief: Json | null
          brief_claimed_at: string | null
          prep_claimed_at: string | null
          brief_stage: string | null
          archive_stats: Json | null
          created_at: string
          duration_seconds: number
          id: string
          is_fallback: boolean
          join_code: string | null
          opened_at: string | null
          section_id: string
          slide_from: number
          slide_to: number
          status: Database["public"]["Enums"]["session_status"]
          unit_id: string
          voice_note: string | null
        }
        Insert: {
          due_at?: string | null
          exercises_error?: string | null
          exercises_status?: string | null
          settings?: Json
          error?: string | null
          errors?: Json
          generation?: Json
          objectives?: Json
          closed_at?: string | null
          brief?: Json | null
          brief_claimed_at?: string | null
          prep_claimed_at?: string | null
          brief_stage?: string | null
          archive_stats?: Json | null
          created_at?: string
          duration_seconds?: number
          id?: string
          is_fallback?: boolean
          join_code?: string | null
          opened_at?: string | null
          section_id: string
          slide_from: number
          slide_to: number
          status?: Database["public"]["Enums"]["session_status"]
          unit_id: string
          voice_note?: string | null
        }
        Update: {
          due_at?: string | null
          exercises_error?: string | null
          exercises_status?: string | null
          settings?: Json
          error?: string | null
          errors?: Json
          generation?: Json
          objectives?: Json
          closed_at?: string | null
          brief?: Json | null
          brief_claimed_at?: string | null
          prep_claimed_at?: string | null
          brief_stage?: string | null
          archive_stats?: Json | null
          created_at?: string
          duration_seconds?: number
          id?: string
          is_fallback?: boolean
          join_code?: string | null
          opened_at?: string | null
          section_id?: string
          slide_from?: number
          slide_to?: number
          status?: Database["public"]["Enums"]["session_status"]
          unit_id?: string
          voice_note?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "sessions_section_id_fkey"
            columns: ["section_id"]
            isOneToOne: false
            referencedRelation: "sections"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sessions_unit_id_fkey"
            columns: ["unit_id"]
            isOneToOne: false
            referencedRelation: "units"
            referencedColumns: ["id"]
          },
        ]
      }
      slides: {
        Row: {
          id: string
          image_path: string | null
          material_id: string | null
          notes: string | null
          number: number
          text: string | null
          unit_id: string
          video_transcript: string | null
          video_urls: string[]
        }
        Insert: {
          id?: string
          image_path?: string | null
          material_id?: string | null
          notes?: string | null
          number: number
          text?: string | null
          unit_id: string
          video_transcript?: string | null
          video_urls?: string[]
        }
        Update: {
          id?: string
          image_path?: string | null
          material_id?: string | null
          notes?: string | null
          number?: number
          text?: string | null
          unit_id?: string
          video_transcript?: string | null
          video_urls?: string[]
        }
        Relationships: [
          {
            foreignKeyName: "slides_material_id_fkey"
            columns: ["material_id"]
            isOneToOne: false
            referencedRelation: "materials"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "slides_unit_id_fkey"
            columns: ["unit_id"]
            isOneToOne: false
            referencedRelation: "units"
            referencedColumns: ["id"]
          },
        ]
      }
      students: {
        Row: {
          active: boolean
          auth_user_id: string | null
          created_at: string
          first_name: string
          id: string
          last_initial: string
          login_code: string
          section_id: string
        }
        Insert: {
          active?: boolean
          auth_user_id?: string | null
          created_at?: string
          first_name: string
          id?: string
          last_initial?: string
          login_code: string
          section_id: string
        }
        Update: {
          active?: boolean
          auth_user_id?: string | null
          created_at?: string
          first_name?: string
          id?: string
          last_initial?: string
          login_code?: string
          section_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "students_section_id_fkey"
            columns: ["section_id"]
            isOneToOne: false
            referencedRelation: "sections"
            referencedColumns: ["id"]
          },
        ]
      }
      submissions: {
        Row: {
          session_id: string
          started_at: string
          student_id: string
          submitted_at: string | null
        }
        Insert: {
          session_id: string
          started_at?: string
          student_id: string
          submitted_at?: string | null
        }
        Update: {
          session_id?: string
          started_at?: string
          student_id?: string
          submitted_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "submissions_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "sessions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "submissions_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
        ]
      }
      teachers: {
        Row: {
          created_at: string
          display_name: string
          id: string
          language: string
          monthly_ai_budget_usd: number
          role: string
        }
        Insert: {
          created_at?: string
          display_name?: string
          id: string
          language?: string
          monthly_ai_budget_usd?: number
          role?: string
        }
        Update: {
          created_at?: string
          display_name?: string
          id?: string
          language?: string
          monthly_ai_budget_usd?: number
          role?: string
        }
        Relationships: []
      }
      units: {
        Row: {
          course_id: string
          created_at: string
          id: string
          objectives: Json
          position: number
          summary: string | null
          title: string
          updated_at: string
        }
        Insert: {
          course_id: string
          created_at?: string
          id?: string
          objectives?: Json
          position?: number
          summary?: string | null
          title: string
          updated_at?: string
        }
        Update: {
          course_id?: string
          created_at?: string
          id?: string
          objectives?: Json
          position?: number
          summary?: string | null
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "units_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
        ]
      }
      year_closures: {
        Row: { closed_at: string; id: string; sections: number; sessions: number; students: number; teacher_id: string }
        Insert: { closed_at?: string; id?: string; sections: number; sessions: number; students: number; teacher_id: string }
        Update: { closed_at?: string; id?: string; sections?: number; sessions?: number; students?: number; teacher_id?: string }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      invite_role: { Args: { c: string }; Returns: string }
      close_year: { Args: { p_sections: string[] }; Returns: Json }
      student_login_attempt: { Args: { p_class_code: string; p_ip_hash: string | null }; Returns: number | null }
      student_login_succeeded: { Args: { p_attempt: number }; Returns: undefined }
      student_login_blocked: { Args: { p_class_code: string }; Returns: boolean }
      student_login_unblock: { Args: { p_class_code: string }; Returns: undefined }
    }
    Enums: {
      assignment_status: "assigned" | "in_progress" | "completed"
      flag_kind: "bad_item" | "missing_mandatory" | "recheck_failed" | "bad_exercise"
      item_type: "mcq" | "short"
      material_kind:
        | "slides"
        | "reading"
        | "worksheet"
        | "rubric"
        | "transcript"
        | "other"
      report_kind: "daily" | "weekly"
      session_status:
        | "draft"
        | "generating"
        | "ready"
        | "open"
        | "closed"
        | "failed"
      tier: "passed" | "fragile" | "not_understood"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type PublicSchema = Database["public"]

export type Tables<T extends keyof PublicSchema["Tables"]> =
  PublicSchema["Tables"][T]["Row"]
export type TablesInsert<T extends keyof PublicSchema["Tables"]> =
  PublicSchema["Tables"][T]["Insert"]
export type TablesUpdate<T extends keyof PublicSchema["Tables"]> =
  PublicSchema["Tables"][T]["Update"]
export type Enums<T extends keyof PublicSchema["Enums"]> = PublicSchema["Enums"][T]
