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
    PostgrestVersion: "17.1"
  }
  public: {
    Tables: {
      admin_audit_log: {
        Row: {
          action: string
          actor: string
          after_json: Json | null
          at: string
          before_json: Json | null
          id: number
          result: string
          target: string | null
        }
        Insert: {
          action: string
          actor: string
          after_json?: Json | null
          at?: string
          before_json?: Json | null
          id?: never
          result: string
          target?: string | null
        }
        Update: {
          action?: string
          actor?: string
          after_json?: Json | null
          at?: string
          before_json?: Json | null
          id?: never
          result?: string
          target?: string | null
        }
        Relationships: []
      }
      api_call_global_limit: {
        Row: {
          daily_limit: number | null
          id: string
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          daily_limit?: number | null
          id: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          daily_limit?: number | null
          id?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      api_call_usage: {
        Row: {
          count: number
          day: string
          user_id: string
        }
        Insert: {
          count?: number
          day: string
          user_id: string
        }
        Update: {
          count?: number
          day?: string
          user_id?: string
        }
        Relationships: []
      }
      app_admins: {
        Row: {
          created_at: string
          email: string
          user_id: string
        }
        Insert: {
          created_at?: string
          email: string
          user_id: string
        }
        Update: {
          created_at?: string
          email?: string
          user_id?: string
        }
        Relationships: []
      }
      app_settings: {
        Row: {
          key: string
          updated_at: string
          value: string | null
        }
        Insert: {
          key: string
          updated_at?: string
          value?: string | null
        }
        Update: {
          key?: string
          updated_at?: string
          value?: string | null
        }
        Relationships: []
      }
      briefing_admin_features: {
        Row: {
          added_by: string | null
          created_at: string
          enabled: boolean
          feature: string
          locked: boolean
        }
        Insert: {
          added_by?: string | null
          created_at?: string
          enabled?: boolean
          feature: string
          locked?: boolean
        }
        Update: {
          added_by?: string | null
          created_at?: string
          enabled?: boolean
          feature?: string
          locked?: boolean
        }
        Relationships: []
      }
      briefing_settings: {
        Row: {
          features: Json
          time: string
          updated_at: string
          user_id: string
        }
        Insert: {
          features?: Json
          time?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          features?: Json
          time?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      cache_usage: {
        Row: {
          day: string
          fallback_calls: number
          hits: number
          last_error: string | null
          last_refresh_at: number | null
          provider_calls: number
          refresh_attempts: number
          refresh_failures: number
          refresh_success: number
          source: string
        }
        Insert: {
          day: string
          fallback_calls?: number
          hits?: number
          last_error?: string | null
          last_refresh_at?: number | null
          provider_calls?: number
          refresh_attempts?: number
          refresh_failures?: number
          refresh_success?: number
          source: string
        }
        Update: {
          day?: string
          fallback_calls?: number
          hits?: number
          last_error?: string | null
          last_refresh_at?: number | null
          provider_calls?: number
          refresh_attempts?: number
          refresh_failures?: number
          refresh_success?: number
          source?: string
        }
        Relationships: []
      }
      client_feedback: {
        Row: {
          client_uid: string | null
          contact_email: string | null
          created_at: string
          feature_key: string | null
          id: number
          message: string
          rating: number | null
          resolved_at: string | null
          resolved_by: string | null
          status: string
          type: string
          user_email: string
        }
        Insert: {
          client_uid?: string | null
          contact_email?: string | null
          created_at?: string
          feature_key?: string | null
          id?: never
          message: string
          rating?: number | null
          resolved_at?: string | null
          resolved_by?: string | null
          status?: string
          type?: string
          user_email: string
        }
        Update: {
          client_uid?: string | null
          contact_email?: string | null
          created_at?: string
          feature_key?: string | null
          id?: never
          message?: string
          rating?: number | null
          resolved_at?: string | null
          resolved_by?: string | null
          status?: string
          type?: string
          user_email?: string
        }
        Relationships: []
      }
      client_notifications: {
        Row: {
          audience: string
          body: string
          channel: string
          created_at: string
          created_by: string | null
          delivered_at: string | null
          delivery_status: string
          fire_at: string | null
          id: string
          payload_json: Json | null
          read_at: string | null
          title: string
          user_email: string
        }
        Insert: {
          audience?: string
          body: string
          channel?: string
          created_at?: string
          created_by?: string | null
          delivered_at?: string | null
          delivery_status?: string
          fire_at?: string | null
          id?: string
          payload_json?: Json | null
          read_at?: string | null
          title: string
          user_email: string
        }
        Update: {
          audience?: string
          body?: string
          channel?: string
          created_at?: string
          created_by?: string | null
          delivered_at?: string | null
          delivery_status?: string
          fire_at?: string | null
          id?: string
          payload_json?: Json | null
          read_at?: string | null
          title?: string
          user_email?: string
        }
        Relationships: []
      }
      client_profiles: {
        Row: {
          client_uid: string
          first_seen_at: string
          is_seed: boolean
          last_seen_at: string
          name: string | null
          rated_at: string | null
          rated_by: string | null
          rating: number | null
          rating_note: string | null
          user_id: string
        }
        Insert: {
          client_uid: string
          first_seen_at?: string
          is_seed?: boolean
          last_seen_at?: string
          name?: string | null
          rated_at?: string | null
          rated_by?: string | null
          rating?: number | null
          rating_note?: string | null
          user_id: string
        }
        Update: {
          client_uid?: string
          first_seen_at?: string
          is_seed?: boolean
          last_seen_at?: string
          name?: string | null
          rated_at?: string | null
          rated_by?: string | null
          rating?: number | null
          rating_note?: string | null
          user_id?: string
        }
        Relationships: []
      }
      cmc_daily_slots: {
        Row: {
          day: string
          emergency: boolean
          id: string
          slots: Json
          updated_at: string
        }
        Insert: {
          day: string
          emergency?: boolean
          id: string
          slots?: Json
          updated_at?: string
        }
        Update: {
          day?: string
          emergency?: boolean
          id?: string
          slots?: Json
          updated_at?: string
        }
        Relationships: []
      }
      cmc_keepalive: {
        Row: {
          last_date: string | null
          slot_no: number
          updated_at: string
        }
        Insert: {
          last_date?: string | null
          slot_no: number
          updated_at?: string
        }
        Update: {
          last_date?: string | null
          slot_no?: number
          updated_at?: string
        }
        Relationships: []
      }
      cmc_slot_usage: {
        Row: {
          month: string
          requests: number
          slot_no: number
        }
        Insert: {
          month: string
          requests?: number
          slot_no: number
        }
        Update: {
          month?: string
          requests?: number
          slot_no?: number
        }
        Relationships: []
      }
      community_media: {
        Row: {
          created_at: string
          disk_file: string | null
          duration_s: number | null
          filename: string
          height: number | null
          id: string
          kind: string
          mime: string
          post_id: string | null
          size_bytes: number
          status: string
          storage_path: string | null
          thumbnail: string | null
          uploader_id: string
          width: number | null
        }
        Insert: {
          created_at?: string
          disk_file?: string | null
          duration_s?: number | null
          filename: string
          height?: number | null
          id?: string
          kind: string
          mime: string
          post_id?: string | null
          size_bytes: number
          status?: string
          storage_path?: string | null
          thumbnail?: string | null
          uploader_id: string
          width?: number | null
        }
        Update: {
          created_at?: string
          disk_file?: string | null
          duration_s?: number | null
          filename?: string
          height?: number | null
          id?: string
          kind?: string
          mime?: string
          post_id?: string | null
          size_bytes?: number
          status?: string
          storage_path?: string | null
          thumbnail?: string | null
          uploader_id?: string
          width?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "community_media_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "community_posts"
            referencedColumns: ["id"]
          },
        ]
      }
      community_posts: {
        Row: {
          author_id: string
          comment_count: number
          created_at: string
          id: string
          like_count: number
          status: string
          text: string
          updated_at: string
          visibility: string
        }
        Insert: {
          author_id: string
          comment_count?: number
          created_at?: string
          id?: string
          like_count?: number
          status?: string
          text: string
          updated_at?: string
          visibility?: string
        }
        Update: {
          author_id?: string
          comment_count?: number
          created_at?: string
          id?: string
          like_count?: number
          status?: string
          text?: string
          updated_at?: string
          visibility?: string
        }
        Relationships: []
      }
      daily_values: {
        Row: {
          effective_date: string | null
          fetched_at: number
          key: string
          source: string
          stale: boolean
          value: Json
        }
        Insert: {
          effective_date?: string | null
          fetched_at: number
          key: string
          source: string
          stale?: boolean
          value: Json
        }
        Update: {
          effective_date?: string | null
          fetched_at?: number
          key?: string
          source?: string
          stale?: boolean
          value?: Json
        }
        Relationships: []
      }
      feature_config_versions: {
        Row: {
          config_json: Json
          created_at: string
          created_by: string | null
          feature_key: string
          id: number
          version: number
        }
        Insert: {
          config_json?: Json
          created_at?: string
          created_by?: string | null
          feature_key: string
          id?: never
          version: number
        }
        Update: {
          config_json?: Json
          created_at?: string
          created_by?: string | null
          feature_key?: string
          id?: never
          version?: number
        }
        Relationships: []
      }
      feature_group_members: {
        Row: {
          added_at: string
          added_by: string | null
          feature_key: string
          group_name: string
          user_email: string
        }
        Insert: {
          added_at?: string
          added_by?: string | null
          feature_key: string
          group_name: string
          user_email: string
        }
        Update: {
          added_at?: string
          added_by?: string | null
          feature_key?: string
          group_name?: string
          user_email?: string
        }
        Relationships: []
      }
      feature_plans: {
        Row: {
          added_by: string | null
          created_at: string
          feature_key: string
          plan_id: string
        }
        Insert: {
          added_by?: string | null
          created_at?: string
          feature_key: string
          plan_id: string
        }
        Update: {
          added_by?: string | null
          created_at?: string
          feature_key?: string
          plan_id?: string
        }
        Relationships: []
      }
      feature_usage_events: {
        Row: {
          app_version: string | null
          created_at: string
          event_type: string
          feature_key: string
          id: number
          plan: string
          platform: string
          user_email: string
        }
        Insert: {
          app_version?: string | null
          created_at?: string
          event_type: string
          feature_key: string
          id?: never
          plan?: string
          platform: string
          user_email: string
        }
        Update: {
          app_version?: string | null
          created_at?: string
          event_type?: string
          feature_key?: string
          id?: never
          plan?: string
          platform?: string
          user_email?: string
        }
        Relationships: []
      }
      feature_visibility: {
        Row: {
          available_from: string | null
          available_until: string | null
          feature_key: string
          groups_json: Json
          plans_json: Json
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          available_from?: string | null
          available_until?: string | null
          feature_key: string
          groups_json?: Json
          plans_json?: Json
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          available_from?: string | null
          available_until?: string | null
          feature_key?: string
          groups_json?: Json
          plans_json?: Json
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      features: {
        Row: {
          description: string
          enabled_global: boolean
          key: string
          kind: string
          name: string
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          description?: string
          enabled_global?: boolean
          key: string
          kind?: string
          name: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          description?: string
          enabled_global?: boolean
          key?: string
          kind?: string
          name?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      feedback_attachments: {
        Row: {
          created_at: string
          feedback_id: number
          filename: string
          id: string
          mime: string
          size: number
        }
        Insert: {
          created_at?: string
          feedback_id: number
          filename: string
          id: string
          mime: string
          size: number
        }
        Update: {
          created_at?: string
          feedback_id?: number
          filename?: string
          id?: string
          mime?: string
          size?: number
        }
        Relationships: [
          {
            foreignKeyName: "feedback_attachments_feedback_id_fkey"
            columns: ["feedback_id"]
            isOneToOne: false
            referencedRelation: "client_feedback"
            referencedColumns: ["id"]
          },
        ]
      }
      feedback_notes: {
        Row: {
          author_email: string
          created_at: string
          feedback_id: number
          id: number
          note: string
        }
        Insert: {
          author_email: string
          created_at?: string
          feedback_id: number
          id?: never
          note: string
        }
        Update: {
          author_email?: string
          created_at?: string
          feedback_id?: number
          id?: never
          note?: string
        }
        Relationships: [
          {
            foreignKeyName: "feedback_notes_feedback_id_fkey"
            columns: ["feedback_id"]
            isOneToOne: false
            referencedRelation: "client_feedback"
            referencedColumns: ["id"]
          },
        ]
      }
      free_plan_feature_limits: {
        Row: {
          daily_limit: number | null
          feature: string
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          daily_limit?: number | null
          feature: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          daily_limit?: number | null
          feature?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      free_plan_feature_usage: {
        Row: {
          count: number
          day: string
          feature: string
          user_id: string
        }
        Insert: {
          count?: number
          day: string
          feature: string
          user_id: string
        }
        Update: {
          count?: number
          day?: string
          feature?: string
          user_id?: string
        }
        Relationships: []
      }
      knowledge_audit: {
        Row: {
          action: string
          actor: string
          created_at: string
          detail: Json | null
          fact_id: string | null
          id: number
        }
        Insert: {
          action: string
          actor: string
          created_at?: string
          detail?: Json | null
          fact_id?: string | null
          id?: never
        }
        Update: {
          action?: string
          actor?: string
          created_at?: string
          detail?: Json | null
          fact_id?: string | null
          id?: never
        }
        Relationships: []
      }
      knowledge_facts: {
        Row: {
          answer: string
          category: string
          created_at: string
          created_by: string
          id: string
          language: string
          patterns: Json
          question: string
          source_file: string
          source_line: number | null
          updated_at: string
        }
        Insert: {
          answer: string
          category: string
          created_at?: string
          created_by?: string
          id: string
          language: string
          patterns?: Json
          question: string
          source_file: string
          source_line?: number | null
          updated_at?: string
        }
        Update: {
          answer?: string
          category?: string
          created_at?: string
          created_by?: string
          id?: string
          language?: string
          patterns?: Json
          question?: string
          source_file?: string
          source_line?: number | null
          updated_at?: string
        }
        Relationships: []
      }
      logical_requests: {
        Row: {
          answer_layer: string | null
          attempts: number
          created_at: string
          id: string
          idempotency_key: string
          lang: string
          model_requested: string | null
          model_used: string | null
          policy_rule: string | null
          provider_id: string | null
          response_text: string | null
          status: string
          user_email: string
          user_id: string
        }
        Insert: {
          answer_layer?: string | null
          attempts?: number
          created_at?: string
          id?: string
          idempotency_key: string
          lang?: string
          model_requested?: string | null
          model_used?: string | null
          policy_rule?: string | null
          provider_id?: string | null
          response_text?: string | null
          status: string
          user_email: string
          user_id: string
        }
        Update: {
          answer_layer?: string | null
          attempts?: number
          created_at?: string
          id?: string
          idempotency_key?: string
          lang?: string
          model_requested?: string | null
          model_used?: string | null
          policy_rule?: string | null
          provider_id?: string | null
          response_text?: string | null
          status?: string
          user_email?: string
          user_id?: string
        }
        Relationships: []
      }
      login_attempts: {
        Row: {
          failures: number
          key_hash: string
          last_attempt_at: string
          locked_until: string | null
        }
        Insert: {
          failures?: number
          key_hash: string
          last_attempt_at?: string
          locked_until?: string | null
        }
        Update: {
          failures?: number
          key_hash?: string
          last_attempt_at?: string
          locked_until?: string | null
        }
        Relationships: []
      }
      moderation_appeals: {
        Row: {
          appellant_id: string
          created_at: string
          decision_id: string
          id: string
          post_id: string | null
          reason: string
          report_id: string | null
          resolution_reason: string | null
          resolved_at: string | null
          resolved_by: string | null
          status: string
        }
        Insert: {
          appellant_id: string
          created_at?: string
          decision_id: string
          id?: string
          post_id?: string | null
          reason: string
          report_id?: string | null
          resolution_reason?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          status?: string
        }
        Update: {
          appellant_id?: string
          created_at?: string
          decision_id?: string
          id?: string
          post_id?: string | null
          reason?: string
          report_id?: string | null
          resolution_reason?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "moderation_appeals_decision_id_fkey"
            columns: ["decision_id"]
            isOneToOne: true
            referencedRelation: "moderation_decisions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "moderation_appeals_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "community_posts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "moderation_appeals_report_id_fkey"
            columns: ["report_id"]
            isOneToOne: false
            referencedRelation: "post_reports"
            referencedColumns: ["id"]
          },
        ]
      }
      moderation_decisions: {
        Row: {
          action: string
          admin_id: string
          created_at: string
          id: string
          post_id: string | null
          reason: string | null
          report_id: string | null
        }
        Insert: {
          action: string
          admin_id: string
          created_at?: string
          id?: string
          post_id?: string | null
          reason?: string | null
          report_id?: string | null
        }
        Update: {
          action?: string
          admin_id?: string
          created_at?: string
          id?: string
          post_id?: string | null
          reason?: string | null
          report_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "moderation_decisions_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "community_posts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "moderation_decisions_report_id_fkey"
            columns: ["report_id"]
            isOneToOne: false
            referencedRelation: "post_reports"
            referencedColumns: ["id"]
          },
        ]
      }
      navigation_sessions: {
        Row: {
          created_at: string
          destination_label: string | null
          destination_lat: number | null
          destination_lon: number | null
          distance_m: number | null
          duration_s: number | null
          ended_at: string | null
          id: string
          origin_label: string | null
          retention_days: number
          status: string
          user_id: string
        }
        Insert: {
          created_at?: string
          destination_label?: string | null
          destination_lat?: number | null
          destination_lon?: number | null
          distance_m?: number | null
          duration_s?: number | null
          ended_at?: string | null
          id?: string
          origin_label?: string | null
          retention_days?: number
          status?: string
          user_id: string
        }
        Update: {
          created_at?: string
          destination_label?: string | null
          destination_lat?: number | null
          destination_lon?: number | null
          distance_m?: number | null
          duration_s?: number | null
          ended_at?: string | null
          id?: string
          origin_label?: string | null
          retention_days?: number
          status?: string
          user_id?: string
        }
        Relationships: []
      }
      notification_preferences: {
        Row: {
          asr: boolean
          city: string | null
          country: string | null
          dhuhr: boolean
          fajr: boolean
          isha: boolean
          jamaat_notify: boolean
          latitude: number | null
          lead_minutes: number
          location_mode: string
          longitude: number | null
          maghrib: boolean
          method: number | null
          social_badges: boolean
          social_comments: boolean
          social_follows: boolean
          social_likes: boolean
          social_moderation: boolean
          updated_at: string
          user_id: string
        }
        Insert: {
          asr?: boolean
          city?: string | null
          country?: string | null
          dhuhr?: boolean
          fajr?: boolean
          isha?: boolean
          jamaat_notify?: boolean
          latitude?: number | null
          lead_minutes?: number
          location_mode?: string
          longitude?: number | null
          maghrib?: boolean
          method?: number | null
          social_badges?: boolean
          social_comments?: boolean
          social_follows?: boolean
          social_likes?: boolean
          social_moderation?: boolean
          updated_at?: string
          user_id: string
        }
        Update: {
          asr?: boolean
          city?: string | null
          country?: string | null
          dhuhr?: boolean
          fajr?: boolean
          isha?: boolean
          jamaat_notify?: boolean
          latitude?: number | null
          lead_minutes?: number
          location_mode?: string
          longitude?: number | null
          maghrib?: boolean
          method?: number | null
          social_badges?: boolean
          social_comments?: boolean
          social_follows?: boolean
          social_likes?: boolean
          social_moderation?: boolean
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      pages: {
        Row: {
          category: string
          created_at: string
          id: string
          is_system: boolean
          nav_label: string
          slug: string
          sort_order: number
          status: string
          title: string
          updated_at: string
          visibility_json: Json
        }
        Insert: {
          category: string
          created_at?: string
          id: string
          is_system?: boolean
          nav_label: string
          slug: string
          sort_order?: number
          status?: string
          title: string
          updated_at?: string
          visibility_json?: Json
        }
        Update: {
          category?: string
          created_at?: string
          id?: string
          is_system?: boolean
          nav_label?: string
          slug?: string
          sort_order?: number
          status?: string
          title?: string
          updated_at?: string
          visibility_json?: Json
        }
        Relationships: []
      }
      plans: {
        Row: {
          active: boolean
          billing_period: string
          daily_limit: number | null
          features: Json
          id: string
          max_automations: number
          name: string
          price_usd: number
          updated_at: string
          uploads_per_day: number | null
        }
        Insert: {
          active?: boolean
          billing_period?: string
          daily_limit?: number | null
          features?: Json
          id: string
          max_automations?: number
          name: string
          price_usd: number
          updated_at?: string
          uploads_per_day?: number | null
        }
        Update: {
          active?: boolean
          billing_period?: string
          daily_limit?: number | null
          features?: Json
          id?: string
          max_automations?: number
          name?: string
          price_usd?: number
          updated_at?: string
          uploads_per_day?: number | null
        }
        Relationships: []
      }
      post_bookmarks: {
        Row: {
          created_at: string
          post_id: string
          user_id: string
        }
        Insert: {
          created_at?: string
          post_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          post_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "post_bookmarks_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "community_posts"
            referencedColumns: ["id"]
          },
        ]
      }
      post_comments: {
        Row: {
          author_id: string
          created_at: string
          id: string
          parent_comment_id: string | null
          post_id: string
          status: string
          text: string
          updated_at: string
        }
        Insert: {
          author_id: string
          created_at?: string
          id?: string
          parent_comment_id?: string | null
          post_id: string
          status?: string
          text: string
          updated_at?: string
        }
        Update: {
          author_id?: string
          created_at?: string
          id?: string
          parent_comment_id?: string | null
          post_id?: string
          status?: string
          text?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "post_comments_parent_comment_id_fkey"
            columns: ["parent_comment_id"]
            isOneToOne: false
            referencedRelation: "post_comments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "post_comments_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "community_posts"
            referencedColumns: ["id"]
          },
        ]
      }
      post_likes: {
        Row: {
          created_at: string
          post_id: string
          user_id: string
        }
        Insert: {
          created_at?: string
          post_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          post_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "post_likes_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "community_posts"
            referencedColumns: ["id"]
          },
        ]
      }
      post_reports: {
        Row: {
          created_at: string
          details: string | null
          id: string
          post_id: string | null
          reason: string
          reported_id: string | null
          reporter_id: string
          resolved_at: string | null
          resolved_by: string | null
          status: string
        }
        Insert: {
          created_at?: string
          details?: string | null
          id?: string
          post_id?: string | null
          reason: string
          reported_id?: string | null
          reporter_id: string
          resolved_at?: string | null
          resolved_by?: string | null
          status?: string
        }
        Update: {
          created_at?: string
          details?: string | null
          id?: string
          post_id?: string | null
          reason?: string
          reported_id?: string | null
          reporter_id?: string
          resolved_at?: string | null
          resolved_by?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "post_reports_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "community_posts"
            referencedColumns: ["id"]
          },
        ]
      }
      price_history: {
        Row: {
          item_key: string
          previous_fetched_at: number
          previous_value: Json
          updated_at: number
        }
        Insert: {
          item_key: string
          previous_fetched_at: number
          previous_value: Json
          updated_at: number
        }
        Update: {
          item_key?: string
          previous_fetched_at?: number
          previous_value?: Json
          updated_at?: number
        }
        Relationships: []
      }
      profiles: {
        Row: {
          client_uid: string | null
          country: string | null
          created_at: string
          email: string
          id: string
          last_seen_at: string | null
          mobile: string | null
          name: string | null
          role: string
          status: string
          updated_at: string
        }
        Insert: {
          client_uid?: string | null
          country?: string | null
          created_at?: string
          email: string
          id: string
          last_seen_at?: string | null
          mobile?: string | null
          name?: string | null
          role?: string
          status?: string
          updated_at?: string
        }
        Update: {
          client_uid?: string | null
          country?: string | null
          created_at?: string
          email?: string
          id?: string
          last_seen_at?: string | null
          mobile?: string | null
          name?: string | null
          role?: string
          status?: string
          updated_at?: string
        }
        Relationships: []
      }
      push_subscriptions: {
        Row: {
          auth: string
          created_at: string
          endpoint: string
          id: string
          p256dh: string
          user_agent: string | null
          user_id: string
        }
        Insert: {
          auth: string
          created_at?: string
          endpoint: string
          id: string
          p256dh: string
          user_agent?: string | null
          user_id: string
        }
        Update: {
          auth?: string
          created_at?: string
          endpoint?: string
          id?: string
          p256dh?: string
          user_agent?: string | null
          user_id?: string
        }
        Relationships: []
      }
      referral_credits: {
        Row: {
          amount: number
          client_uid: string | null
          created_at: string
          id: number
          kind: string
          referral_id: number | null
          user_id: string
        }
        Insert: {
          amount: number
          client_uid?: string | null
          created_at?: string
          id?: never
          kind: string
          referral_id?: number | null
          user_id: string
        }
        Update: {
          amount?: number
          client_uid?: string | null
          created_at?: string
          id?: never
          kind?: string
          referral_id?: number | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "referral_credits_referral_id_fkey"
            columns: ["referral_id"]
            isOneToOne: false
            referencedRelation: "referrals"
            referencedColumns: ["id"]
          },
        ]
      }
      referral_devices: {
        Row: {
          device_id: string
          updated_at: string
          user_id: string
        }
        Insert: {
          device_id: string
          updated_at?: string
          user_id: string
        }
        Update: {
          device_id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      referral_settings: {
        Row: {
          bonus_credits: number
          id: number
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          bonus_credits?: number
          id: number
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          bonus_credits?: number
          id?: number
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      referrals: {
        Row: {
          activated_at: string | null
          block_reason: string | null
          bonus_credits: number | null
          created_at: string
          credited_at: string | null
          device_id: string | null
          id: number
          ref_code: string
          referred_email: string
          referred_uid: string | null
          referred_user_id: string | null
          referrer_uid: string
          referrer_user_id: string | null
          status: string
        }
        Insert: {
          activated_at?: string | null
          block_reason?: string | null
          bonus_credits?: number | null
          created_at?: string
          credited_at?: string | null
          device_id?: string | null
          id?: never
          ref_code: string
          referred_email: string
          referred_uid?: string | null
          referred_user_id?: string | null
          referrer_uid: string
          referrer_user_id?: string | null
          status?: string
        }
        Update: {
          activated_at?: string | null
          block_reason?: string | null
          bonus_credits?: number | null
          created_at?: string
          credited_at?: string | null
          device_id?: string | null
          id?: never
          ref_code?: string
          referred_email?: string
          referred_uid?: string | null
          referred_user_id?: string | null
          referrer_uid?: string
          referrer_user_id?: string | null
          status?: string
        }
        Relationships: []
      }
      release_artifacts: {
        Row: {
          created_at: string
          filename: string
          id: string
          release_id: string
          sha256: string
          size_bytes: number
          storage_path: string
          uploaded_by: string | null
        }
        Insert: {
          created_at?: string
          filename: string
          id?: string
          release_id: string
          sha256: string
          size_bytes: number
          storage_path: string
          uploaded_by?: string | null
        }
        Update: {
          created_at?: string
          filename?: string
          id?: string
          release_id?: string
          sha256?: string
          size_bytes?: number
          storage_path?: string
          uploaded_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "release_artifacts_release_id_fkey"
            columns: ["release_id"]
            isOneToOne: false
            referencedRelation: "releases"
            referencedColumns: ["id"]
          },
        ]
      }
      releases: {
        Row: {
          change_summary: string
          created_at: string
          created_by: string | null
          failure_reason: string | null
          gate_json: Json | null
          id: string
          kind: string
          published_at: string | null
          rolled_back_at: string | null
          rolled_back_to: string | null
          status: string
          version: string
          version_code: number | null
        }
        Insert: {
          change_summary?: string
          created_at?: string
          created_by?: string | null
          failure_reason?: string | null
          gate_json?: Json | null
          id?: string
          kind: string
          published_at?: string | null
          rolled_back_at?: string | null
          rolled_back_to?: string | null
          status?: string
          version: string
          version_code?: number | null
        }
        Update: {
          change_summary?: string
          created_at?: string
          created_by?: string | null
          failure_reason?: string | null
          gate_json?: Json | null
          id?: string
          kind?: string
          published_at?: string | null
          rolled_back_at?: string | null
          rolled_back_to?: string | null
          status?: string
          version?: string
          version_code?: number | null
        }
        Relationships: []
      }
      reminders: {
        Row: {
          body: string | null
          created_at: string
          fire_at: string
          id: string
          kind: string
          native_scheduled: boolean
          next_fire_at: string | null
          repeat_json: Json
          status: string
          title: string
          updated_at: string
          user_id: string
        }
        Insert: {
          body?: string | null
          created_at?: string
          fire_at: string
          id: string
          kind: string
          native_scheduled?: boolean
          next_fire_at?: string | null
          repeat_json?: Json
          status?: string
          title: string
          updated_at?: string
          user_id: string
        }
        Update: {
          body?: string | null
          created_at?: string
          fire_at?: string
          id?: string
          kind?: string
          native_scheduled?: boolean
          next_fire_at?: string | null
          repeat_json?: Json
          status?: string
          title?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      user_api_call_limits: {
        Row: {
          daily_limit: number
          updated_at: string
          updated_by: string | null
          user_email: string | null
          user_id: string
        }
        Insert: {
          daily_limit: number
          updated_at?: string
          updated_by?: string | null
          user_email?: string | null
          user_id: string
        }
        Update: {
          daily_limit?: number
          updated_at?: string
          updated_by?: string | null
          user_email?: string | null
          user_id?: string
        }
        Relationships: []
      }
      user_blocks: {
        Row: {
          blocked_id: string
          blocker_id: string
          created_at: string
        }
        Insert: {
          blocked_id: string
          blocker_id: string
          created_at?: string
        }
        Update: {
          blocked_id?: string
          blocker_id?: string
          created_at?: string
        }
        Relationships: []
      }
      user_follows: {
        Row: {
          created_at: string
          followed_id: string
          follower_id: string
        }
        Insert: {
          created_at?: string
          followed_id: string
          follower_id: string
        }
        Update: {
          created_at?: string
          followed_id?: string
          follower_id?: string
        }
        Relationships: []
      }
      user_free_plan_feature_limits: {
        Row: {
          daily_limit: number
          feature: string
          updated_at: string
          updated_by: string | null
          user_id: string
        }
        Insert: {
          daily_limit: number
          feature: string
          updated_at?: string
          updated_by?: string | null
          user_id: string
        }
        Update: {
          daily_limit?: number
          feature?: string
          updated_at?: string
          updated_by?: string | null
          user_id?: string
        }
        Relationships: []
      }
      user_mutes: {
        Row: {
          created_at: string
          muted_id: string
          muter_id: string
        }
        Insert: {
          created_at?: string
          muted_id: string
          muter_id: string
        }
        Update: {
          created_at?: string
          muted_id?: string
          muter_id?: string
        }
        Relationships: []
      }
      user_profiles: {
        Row: {
          bio: string | null
          cover_url: string | null
          created_at: string
          display_name: string | null
          photo_url: string | null
          updated_at: string
          user_id: string
          username: string | null
          username_changed_at: string | null
          visibility: string
        }
        Insert: {
          bio?: string | null
          cover_url?: string | null
          created_at?: string
          display_name?: string | null
          photo_url?: string | null
          updated_at?: string
          user_id: string
          username?: string | null
          username_changed_at?: string | null
          visibility?: string
        }
        Update: {
          bio?: string | null
          cover_url?: string | null
          created_at?: string
          display_name?: string | null
          photo_url?: string | null
          updated_at?: string
          user_id?: string
          username?: string | null
          username_changed_at?: string | null
          visibility?: string
        }
        Relationships: []
      }
      user_subscriptions: {
        Row: {
          plan_id: string
          started_at: string
          status: string
          updated_at: string
          updated_by: string | null
          user_id: string
        }
        Insert: {
          plan_id: string
          started_at?: string
          status?: string
          updated_at?: string
          updated_by?: string | null
          user_id: string
        }
        Update: {
          plan_id?: string
          started_at?: string
          status?: string
          updated_at?: string
          updated_by?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_subscriptions_plan_id_fkey"
            columns: ["plan_id"]
            isOneToOne: false
            referencedRelation: "plans"
            referencedColumns: ["id"]
          },
        ]
      }
      username_history: {
        Row: {
          created_at: string
          hold_until: string
          id: number
          released_at: string
          user_id: string
          username: string
        }
        Insert: {
          created_at?: string
          hold_until: string
          id?: never
          released_at: string
          user_id: string
          username: string
        }
        Update: {
          created_at?: string
          hold_until?: string
          id?: never
          released_at?: string
          user_id?: string
          username?: string
        }
        Relationships: []
      }
      verification_audit: {
        Row: {
          action: string
          admin_id: string
          created_at: string
          id: number
          reason: string | null
          user_id: string
        }
        Insert: {
          action: string
          admin_id: string
          created_at?: string
          id?: never
          reason?: string | null
          user_id: string
        }
        Update: {
          action?: string
          admin_id?: string
          created_at?: string
          id?: never
          reason?: string | null
          user_id?: string
        }
        Relationships: []
      }
      verification_badges: {
        Row: {
          granted_at: string
          granted_by: string
          reason: string | null
          revoked_at: string | null
          user_id: string
        }
        Insert: {
          granted_at?: string
          granted_by: string
          reason?: string | null
          revoked_at?: string | null
          user_id: string
        }
        Update: {
          granted_at?: string
          granted_by?: string
          reason?: string | null
          revoked_at?: string | null
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      activate_referral: {
        Args: { p_referred_user_id: string }
        Returns: {
          activated: boolean
          bonus: number
        }[]
      }
      decide_moderation_appeal: {
        Args: {
          p_appeal_id: string
          p_outcome: string
          p_resolution_reason?: string
        }
        Returns: {
          appellant_id: string
          created_at: string
          decision_id: string
          id: string
          post_id: string | null
          reason: string
          report_id: string | null
          resolution_reason: string | null
          resolved_at: string | null
          resolved_by: string | null
          status: string
        }
        SetofOptions: {
          from: "*"
          to: "moderation_appeals"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      effective_api_call_limit: {
        Args: { p_user_id: string }
        Returns: {
          effective_from: string
          effective_limit: number
        }[]
      }
      effective_free_feature_limit: {
        Args: { p_feature: string; p_user_id: string }
        Returns: {
          effective_from: string
          effective_limit: number
        }[]
      }
      follow_user: {
        Args: { p_followed_id: string }
        Returns: {
          created: boolean
          followed: boolean
          follower_count: number
          following_count: number
        }[]
      }
      grant_blue_tick: {
        Args: { p_reason?: string; p_user_id: string }
        Returns: {
          granted_at: string
          granted_by: string
          reason: string | null
          revoked_at: string | null
          user_id: string
        }
        SetofOptions: {
          from: "*"
          to: "verification_badges"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      is_admin: { Args: never; Returns: boolean }
      login_attempt_check: {
        Args: { p_key_hash: string }
        Returns: {
          failures: number
          locked_until: string
        }[]
      }
      login_attempt_record: {
        Args: { p_key_hash: string; p_success: boolean }
        Returns: {
          failures: number
          locked_until: string
        }[]
      }
      next_client_uid: { Args: never; Returns: string }
      record_cmc_slot_usage: {
        Args: { p_month: string; p_slot_no: number }
        Returns: undefined
      }
      record_counted_chat: {
        Args: {
          p_answer_layer: string
          p_attempts: number
          p_idempotency_key: string
          p_lang: string
          p_model_used: string
          p_provider_id: string
          p_response_text: string
          p_spend_credit?: boolean
          p_status: string
          p_user_email: string
          p_user_id: string
        }
        Returns: {
          id: string
          is_first: boolean
          spent: boolean
        }[]
      }
      record_referral_join: {
        Args: {
          p_device_id?: string
          p_ref_code: string
          p_referred_email: string
          p_referred_user_id: string
        }
        Returns: {
          recorded: boolean
          status: string
        }[]
      }
      referral_balance: { Args: { p_user_id: string }; Returns: number }
      reserve_api_call: {
        Args: { p_day: string; p_user_id: string }
        Returns: {
          allowed: boolean
          effective_from: string
          effective_limit: number
          used: number
        }[]
      }
      reserve_free_feature_use: {
        Args: { p_day: string; p_feature: string; p_user_id: string }
        Returns: {
          allowed: boolean
          effective_from: string
          effective_limit: number
          used: number
        }[]
      }
      revoke_blue_tick: {
        Args: { p_reason?: string; p_user_id: string }
        Returns: {
          granted_at: string
          granted_by: string
          reason: string | null
          revoked_at: string | null
          user_id: string
        }
        SetofOptions: {
          from: "*"
          to: "verification_badges"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      search_public_profiles: {
        Args: { p_limit?: number; p_offset?: number; p_query: string }
        Returns: {
          created_at: string
          display_name: string
          photo_url: string
          status: string
          username: string
          verified: boolean
        }[]
      }
      spend_referral_credit: {
        Args: { p_referral_id?: number; p_user_id: string }
        Returns: {
          balance: number
          spent: boolean
        }[]
      }
      submit_moderation_appeal: {
        Args: { p_decision_id: string; p_reason: string }
        Returns: {
          appellant_id: string
          created_at: string
          decision_id: string
          id: string
          post_id: string | null
          reason: string
          report_id: string | null
          resolution_reason: string | null
          resolved_at: string | null
          resolved_by: string | null
          status: string
        }
        SetofOptions: {
          from: "*"
          to: "moderation_appeals"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      unfollow_user: {
        Args: { p_followed_id: string }
        Returns: {
          created: boolean
          followed: boolean
          follower_count: number
          following_count: number
        }[]
      }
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
