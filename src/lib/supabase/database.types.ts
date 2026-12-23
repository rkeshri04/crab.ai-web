
export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "13.0.5"
  }
  public: {
    Tables: {
      ai_conversations: {
        Row: {
          messages: Json
          recording_id: string
          updated_at: string
          user_id: string
        }
        Insert: {
          messages?: Json
          recording_id: string
          updated_at?: string
          user_id: string
        }
        Update: {
          messages?: Json
          recording_id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "ai_conversations_recording_id_fkey"
            columns: ["recording_id"]
            isOneToOne: true
            referencedRelation: "recordings"
            referencedColumns: ["id"]
          },
        ]
      }
      chat_messages: {
        Row: {
          chat_id: string
          content: string
          context: Json | null
          created_at: string
          id: string
          mentions: Json
          role: string
          seq: number
          status: string
        }
        Insert: {
          chat_id: string
          content: string
          context?: Json | null
          created_at?: string
          id?: string
          mentions?: Json
          role: string
          seq: number
          status?: string
        }
        Update: {
          chat_id?: string
          content?: string
          context?: Json | null
          created_at?: string
          id?: string
          mentions?: Json
          role?: string
          seq?: number
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "chat_messages_chat_id_fkey"
            columns: ["chat_id"]
            isOneToOne: false
            referencedRelation: "chats"
            referencedColumns: ["id"]
          },
        ]
      }
      chats: {
        Row: {
          answer_started_at: string | null
          answer_token: string | null
          created_at: string
          id: string
          title: string
          updated_at: string
          user_id: string
        }
        Insert: {
          answer_started_at?: string | null
          answer_token?: string | null
          created_at?: string
          id?: string
          title: string
          updated_at?: string
          user_id?: string
        }
        Update: {
          answer_started_at?: string | null
          answer_token?: string | null
          created_at?: string
          id?: string
          title?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      chunks: {
        Row: {
          chunk_index: number
          created_at: string
          end_time: number
          id: string
          recording_id: string
          start_time: number
          transcript: string | null
        }
        Insert: {
          chunk_index: number
          created_at?: string
          end_time: number
          id?: string
          recording_id: string
          start_time: number
          transcript?: string | null
        }
        Update: {
          chunk_index?: number
          created_at?: string
          end_time?: number
          id?: string
          recording_id?: string
          start_time?: number
          transcript?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "chunks_recording_id_fkey"
            columns: ["recording_id"]
            isOneToOne: false
            referencedRelation: "recordings"
            referencedColumns: ["id"]
          },
        ]
      }
      folders: {
        Row: {
          created_at: string
          deleted_at: string | null
          deleted_with: string | null
          id: string
          name: string
          parent_id: string | null
          updated_at: string
          user_id: string
        }
        Insert: {
          created_at?: string
          deleted_at?: string | null
          deleted_with?: string | null
          id?: string
          name: string
          parent_id?: string | null
          updated_at?: string
          user_id?: string
        }
        Update: {
          created_at?: string
          deleted_at?: string | null
          deleted_with?: string | null
          id?: string
          name?: string
          parent_id?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "folders_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "folders"
            referencedColumns: ["id"]
          },
        ]
      }
      planner_hints: {
        Row: {
          created_at: string
          id: string
          quote: string
          recording_id: string
          text: string
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          quote: string
          recording_id: string
          text: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          quote?: string
          recording_id?: string
          text?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "planner_hints_recording_id_fkey"
            columns: ["recording_id"]
            isOneToOne: false
            referencedRelation: "recordings"
            referencedColumns: ["id"]
          },
        ]
      }
      planner_items: {
        Row: {
          created_at: string
          date_words: string | null
          done_at: string | null
          due_date: string | null
          due_time: string | null
          folder_id: string | null
          id: string
          notes: string | null
          proposed: Json | null
          quote: string | null
          recording_id: string | null
          status: string
          title: string
          type: string
          updated_at: string
          user_id: string
        }
        Insert: {
          created_at?: string
          date_words?: string | null
          done_at?: string | null
          due_date?: string | null
          due_time?: string | null
          folder_id?: string | null
          id?: string
          notes?: string | null
          proposed?: Json | null
          quote?: string | null
          recording_id?: string | null
          status?: string
          title: string
          type: string
          updated_at?: string
          user_id?: string
        }
        Update: {
          created_at?: string
          date_words?: string | null
          done_at?: string | null
          due_date?: string | null
          due_time?: string | null
          folder_id?: string | null
          id?: string
          notes?: string | null
          proposed?: Json | null
          quote?: string | null
          recording_id?: string | null
          status?: string
          title?: string
          type?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "planner_items_folder_id_fkey"
            columns: ["folder_id"]
            isOneToOne: false
            referencedRelation: "folders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "planner_items_recording_id_fkey"
            columns: ["recording_id"]
            isOneToOne: false
            referencedRelation: "recordings"
            referencedColumns: ["id"]
          },
        ]
      }
      planner_scans: {
        Row: {
          finished_at: string | null
          recording_id: string
          started_at: string
          text_hash: string
          user_id: string
        }
        Insert: {
          finished_at?: string | null
          recording_id: string
          started_at?: string
          text_hash: string
          user_id: string
        }
        Update: {
          finished_at?: string | null
          recording_id?: string
          started_at?: string
          text_hash?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "planner_scans_recording_id_fkey"
            columns: ["recording_id"]
            isOneToOne: true
            referencedRelation: "recordings"
            referencedColumns: ["id"]
          },
        ]
      }
      plans: {
        Row: {
          chat_answers_per_day: number | null
          id: string
          name: string
          planner_scans_per_day: number | null
          recording_answers_per_day: number | null
          recordings_per_day: number | null
          recordings_per_month: number | null
          summaries_per_day: number | null
        }
        Insert: {
          chat_answers_per_day?: number | null
          id: string
          name: string
          planner_scans_per_day?: number | null
          recording_answers_per_day?: number | null
          recordings_per_day?: number | null
          recordings_per_month?: number | null
          summaries_per_day?: number | null
        }
        Update: {
          chat_answers_per_day?: number | null
          id?: string
          name?: string
          planner_scans_per_day?: number | null
          recording_answers_per_day?: number | null
          recordings_per_day?: number | null
          recordings_per_month?: number | null
          summaries_per_day?: number | null
        }
        Relationships: []
      }
      profiles: {
        Row: {
          avatar_url: string | null
          created_at: string
          default_language: string
          full_name: string | null
          id: string
          updated_at: string
        }
        Insert: {
          avatar_url?: string | null
          created_at?: string
          default_language?: string
          full_name?: string | null
          id: string
          updated_at?: string
        }
        Update: {
          avatar_url?: string | null
          created_at?: string
          default_language?: string
          full_name?: string | null
          id?: string
          updated_at?: string
        }
        Relationships: []
      }
      recording_ai: {
        Row: {
          clean_transcript: string | null
          indexed_at: string | null
          recording_id: string
          summary: string | null
          summary_updated_at: string | null
        }
        Insert: {
          clean_transcript?: string | null
          indexed_at?: string | null
          recording_id: string
          summary?: string | null
          summary_updated_at?: string | null
        }
        Update: {
          clean_transcript?: string | null
          indexed_at?: string | null
          recording_id?: string
          summary?: string | null
          summary_updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "recording_ai_recording_id_fkey"
            columns: ["recording_id"]
            isOneToOne: true
            referencedRelation: "recordings"
            referencedColumns: ["id"]
          },
        ]
      }
      recording_marks: {
        Row: {
          at_seconds: number
          created_at: string
          recording_id: string
        }
        Insert: {
          at_seconds: number
          created_at?: string
          recording_id: string
        }
        Update: {
          at_seconds?: number
          created_at?: string
          recording_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "recording_marks_recording_id_fkey"
            columns: ["recording_id"]
            isOneToOne: false
            referencedRelation: "recordings"
            referencedColumns: ["id"]
          },
        ]
      }
      recording_passages: {
        Row: {
          embedding: string
          recording_id: string
          seq: number
          start: number
          user_id: string
        }
        Insert: {
          embedding: string
          recording_id: string
          seq: number
          start: number
          user_id: string
        }
        Update: {
          embedding?: string
          recording_id?: string
          seq?: number
          start?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "recording_passages_recording_id_fkey"
            columns: ["recording_id"]
            isOneToOne: false
            referencedRelation: "recordings"
            referencedColumns: ["id"]
          },
        ]
      }
      recordings: {
        Row: {
          created_at: string
          deleted_at: string | null
          deleted_with: string | null
          duration: number | null
          folder_id: string | null
          id: string
          language: string
          status: string
          title: string
          updated_at: string
          user_id: string
        }
        Insert: {
          created_at?: string
          deleted_at?: string | null
          deleted_with?: string | null
          duration?: number | null
          folder_id?: string | null
          id?: string
          language?: string
          status?: string
          title: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          deleted_at?: string | null
          deleted_with?: string | null
          duration?: number | null
          folder_id?: string | null
          id?: string
          language?: string
          status?: string
          title?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "recordings_folder_id_fkey"
            columns: ["folder_id"]
            isOneToOne: false
            referencedRelation: "folders"
            referencedColumns: ["id"]
          },
        ]
      }
      subscriptions: {
        Row: {
          plan_id: string
          updated_at: string
          user_id: string
        }
        Insert: {
          plan_id: string
          updated_at?: string
          user_id: string
        }
        Update: {
          plan_id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "subscriptions_plan_id_fkey"
            columns: ["plan_id"]
            isOneToOne: false
            referencedRelation: "plans"
            referencedColumns: ["id"]
          },
        ]
      }
      usage: {
        Row: {
          count: number
          day: string
          metric: string
          user_id: string
        }
        Insert: {
          count: number
          day: string
          metric: string
          user_id: string
        }
        Update: {
          count?: number
          day?: string
          metric?: string
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      append_ai_messages: {
        Args: { p_messages: Json; p_recording_id: string }
        Returns: undefined
      }
      claim_chat_answer: { Args: { p_chat_id: string }; Returns: string }
      claim_planner_scan: { Args: { p_recording_id: string }; Returns: undefined }
      consume_quota: { Args: { p_metric: string }; Returns: undefined }
      delete_forever: { Args: { p_id: string }; Returns: string[] }
      delete_my_account: { Args: never; Returns: string[] }
      empty_trash: { Args: never; Returns: string[] }
      filter_inappropriate_words: { Args: { p_text: string }; Returns: string }
      finalize_recording: {
        Args: { p_chunks: Json; p_duration: number; p_recording_id: string }
        Returns: undefined
      }
      finish_chat_answer: {
        Args: {
          p_chat_id: string
          p_content: string
          p_context?: Json
          p_status?: string
          p_token: string
        }
        Returns: boolean
      }
      finish_planner_scan: {
        Args: {
          p_hints?: Json
          p_items?: Json
          p_proposals?: Json
          p_recording_id: string
        }
        Returns: boolean
      }
      get_chat_sources: {
        Args: { p_folder_ids?: string[]; p_recording_ids?: string[] }
        Returns: Json
      }
      get_chat_texts: { Args: { p_requests: Json }; Returns: Json }
      get_dashboard_data: { Args: never; Returns: Json }
      get_my_limits: { Args: never; Returns: Json }
      get_trash: { Args: never; Returns: Json }
      rank_chat_sources: {
        Args: { p_query: string; p_recording_ids: string[] }
        Returns: {
          id: string
          passage: number
        }[]
      }
      resolve_planner_proposal: {
        Args: { p_accept: boolean; p_item_id: string }
        Returns: undefined
      }
      restore_from_trash: { Args: { p_id: string }; Returns: Json }
      save_recording_index: {
        Args: {
          p_passages: Json
          p_recording_id: string
        }
        Returns: undefined
      }
      save_recording_summary: {
        Args: { p_recording_id: string; p_summary: string }
        Returns: undefined
      }
      send_chat_message: {
        Args: { p_chat_id?: string; p_content: string; p_mentions?: Json }
        Returns: string
      }
      trash_folder: { Args: { p_folder_id: string }; Returns: undefined }
      trash_recording: { Args: { p_recording_id: string }; Returns: undefined }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const
