export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type Database = {
  public: {
    Tables: {
      label_prints: {
        Row: {
          id: number;
          order_id: string;
          package_id: string;
          printed_at: string;
          printed_by: string;
        };
        ComputedFields: never;
        Insert: {
          id?: never;
          order_id: string;
          package_id: string;
          printed_at?: string;
          printed_by: string;
        };
        Update: {
          id?: never;
          order_id?: string;
          package_id?: string;
          printed_at?: string;
          printed_by?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'label_prints_order_id_fkey';
            columns: ['order_id'];
            isOneToOne: false;
            referencedRelation: 'orders';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'label_prints_printed_by_fkey';
            columns: ['printed_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      marketplace_catalog_products: {
        Row: {
          category: string | null;
          description: string | null;
          display_name: string;
          external_product_id: string;
          id: string;
          images: string[];
          source_status: string | null;
          store_id: string;
          synced_at: string;
          variants: NonNullable<Json>;
        };
        ComputedFields: never;
        Insert: {
          category?: string | null;
          description?: string | null;
          display_name: string;
          external_product_id: string;
          id?: string;
          images: string[];
          source_status?: string | null;
          store_id: string;
          synced_at?: string;
          variants: NonNullable<Json>;
        };
        Update: {
          category?: string | null;
          description?: string | null;
          display_name?: string;
          external_product_id?: string;
          id?: string;
          images?: string[];
          source_status?: string | null;
          store_id?: string;
          synced_at?: string;
          variants?: NonNullable<Json>;
        };
        Relationships: [
          {
            foreignKeyName: 'marketplace_catalog_products_store_id_fkey';
            columns: ['store_id'];
            isOneToOne: false;
            referencedRelation: 'marketplace_stores';
            referencedColumns: ['id'];
          },
        ];
      };
      marketplace_products: {
        Row: {
          display_name: string;
          image_url: string | null;
          observed_at: string;
          sku: string;
          store_id: string;
          variant_name: string | null;
        };
        ComputedFields: never;
        Insert: {
          display_name: string;
          image_url?: string | null;
          observed_at: string;
          sku: string;
          store_id: string;
          variant_name?: string | null;
        };
        Update: {
          display_name?: string;
          image_url?: string | null;
          observed_at?: string;
          sku?: string;
          store_id?: string;
          variant_name?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'marketplace_products_store_id_fkey';
            columns: ['store_id'];
            isOneToOne: false;
            referencedRelation: 'marketplace_stores';
            referencedColumns: ['id'];
          },
        ];
      };
      marketplace_stores: {
        Row: {
          display_name: string;
          external_shop_id: string;
          id: string;
          platform: Database['public']['Enums']['marketplace_platform'];
        };
        ComputedFields: never;
        Insert: {
          display_name: string;
          external_shop_id: string;
          id?: string;
          platform: Database['public']['Enums']['marketplace_platform'];
        };
        Update: {
          display_name?: string;
          external_shop_id?: string;
          id?: string;
          platform?: Database['public']['Enums']['marketplace_platform'];
        };
        Relationships: [];
      };
      master_products: {
        Row: {
          display_name: string;
          image_url: string | null;
          process_in_warehouse: boolean;
          seller_store_id: string | null;
          sku: string;
          supplied_by_seller: boolean;
        };
        ComputedFields: never;
        Insert: {
          display_name: string;
          image_url?: string | null;
          process_in_warehouse?: boolean;
          seller_store_id?: string | null;
          sku: string;
          supplied_by_seller?: boolean;
        };
        Update: {
          display_name?: string;
          image_url?: string | null;
          process_in_warehouse?: boolean;
          seller_store_id?: string | null;
          sku?: string;
          supplied_by_seller?: boolean;
        };
        Relationships: [];
      };
      notification_reads: {
        Row: {
          read_through: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          read_through: string;
          user_id: string;
        };
        Update: {
          read_through?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'notification_reads_user_id_fkey';
            columns: ['user_id'];
            isOneToOne: true;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      order_item_corrections: {
        Row: {
          corrected_at: string;
          corrected_by: string;
          id: number;
          line_key: string;
          order_id: string;
          original_quantity: number;
          original_sku: string | null;
          quantity: number | null;
          reason: string;
          sku: string | null;
        };
        ComputedFields: never;
        Insert: {
          corrected_at?: string;
          corrected_by: string;
          id?: never;
          line_key: string;
          order_id: string;
          original_quantity: number;
          original_sku?: string | null;
          quantity?: number | null;
          reason: string;
          sku?: string | null;
        };
        Update: {
          corrected_at?: string;
          corrected_by?: string;
          id?: never;
          line_key?: string;
          order_id?: string;
          original_quantity?: number;
          original_sku?: string | null;
          quantity?: number | null;
          reason?: string;
          sku?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'order_item_corrections_corrected_by_fkey';
            columns: ['corrected_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'order_item_corrections_order_id_fkey';
            columns: ['order_id'];
            isOneToOne: false;
            referencedRelation: 'orders';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'order_item_corrections_sku_fkey';
            columns: ['sku'];
            isOneToOne: false;
            referencedRelation: 'master_products';
            referencedColumns: ['sku'];
          },
        ];
      };
      order_notifications: {
        Row: {
          created_at: string;
          id: string;
          kind: Database['public']['Enums']['order_notification_kind'];
          order_id: string;
          push_claimed_at: string | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          kind: Database['public']['Enums']['order_notification_kind'];
          order_id: string;
          push_claimed_at?: string | null;
        };
        Update: {
          created_at?: string;
          id?: string;
          kind?: Database['public']['Enums']['order_notification_kind'];
          order_id?: string;
          push_claimed_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'order_notifications_order_id_fkey';
            columns: ['order_id'];
            isOneToOne: false;
            referencedRelation: 'orders';
            referencedColumns: ['id'];
          },
        ];
      };
      order_packings: {
        Row: {
          order_id: string;
          packed_at: string;
          packed_by: string;
        };
        ComputedFields: never;
        Insert: {
          order_id: string;
          packed_at?: string;
          packed_by: string;
        };
        Update: {
          order_id?: string;
          packed_at?: string;
          packed_by?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'order_packings_order_id_fkey';
            columns: ['order_id'];
            isOneToOne: true;
            referencedRelation: 'orders';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'order_packings_packed_by_fkey';
            columns: ['packed_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      orders: {
        Row: {
          buyer_message: string | null;
          external_order_id: string;
          id: string;
          items: NonNullable<Json>;
          ordered_at: string;
          packages: NonNullable<Json>;
          ship_by: string | null;
          shipping_carrier: string | null;
          shipping_service: string | null;
          source_status: string;
          source_updated_at: string;
          store_id: string;
          synced_at: string;
          work_items: NonNullable<Json>;
        };
        ComputedFields: never;
        Insert: {
          buyer_message?: string | null;
          external_order_id: string;
          id?: string;
          items: NonNullable<Json>;
          ordered_at: string;
          packages?: NonNullable<Json>;
          ship_by?: string | null;
          shipping_carrier?: string | null;
          shipping_service?: string | null;
          source_status: string;
          source_updated_at: string;
          store_id: string;
          synced_at?: string;
          work_items: NonNullable<Json>;
        };
        Update: {
          buyer_message?: string | null;
          external_order_id?: string;
          id?: string;
          items?: NonNullable<Json>;
          ordered_at?: string;
          packages?: NonNullable<Json>;
          ship_by?: string | null;
          shipping_carrier?: string | null;
          shipping_service?: string | null;
          source_status?: string;
          source_updated_at?: string;
          store_id?: string;
          synced_at?: string;
          work_items?: NonNullable<Json>;
        };
        Relationships: [
          {
            foreignKeyName: 'orders_store_id_fkey';
            columns: ['store_id'];
            isOneToOne: false;
            referencedRelation: 'marketplace_stores';
            referencedColumns: ['id'];
          },
        ];
      };
      product_components: {
        Row: {
          bundle_sku: string;
          component_sku: string;
          quantity: number;
        };
        ComputedFields: never;
        Insert: {
          bundle_sku: string;
          component_sku: string;
          quantity: number;
        };
        Update: {
          bundle_sku?: string;
          component_sku?: string;
          quantity?: number;
        };
        Relationships: [
          {
            foreignKeyName: 'product_components_bundle_sku_fkey';
            columns: ['bundle_sku'];
            isOneToOne: false;
            referencedRelation: 'master_products';
            referencedColumns: ['sku'];
          },
          {
            foreignKeyName: 'product_components_component_sku_fkey';
            columns: ['component_sku'];
            isOneToOne: false;
            referencedRelation: 'master_products';
            referencedColumns: ['sku'];
          },
        ];
      };
      production_levels: {
        Row: {
          quantity: number;
          sku: string;
          stage: Database['public']['Enums']['production_stage'];
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          quantity?: number;
          sku: string;
          stage: Database['public']['Enums']['production_stage'];
          updated_at?: string;
        };
        Update: {
          quantity?: number;
          sku?: string;
          stage?: Database['public']['Enums']['production_stage'];
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'production_levels_sku_fkey';
            columns: ['sku'];
            isOneToOne: false;
            referencedRelation: 'master_products';
            referencedColumns: ['sku'];
          },
        ];
      };
      production_movements: {
        Row: {
          from_stage: Database['public']['Enums']['production_stage'] | null;
          id: string;
          quantity: number;
          recorded_at: string;
          recorded_by: string;
          sku: string;
          to_stage: Database['public']['Enums']['production_stage'] | null;
        };
        ComputedFields: never;
        Insert: {
          from_stage?: Database['public']['Enums']['production_stage'] | null;
          id?: string;
          quantity: number;
          recorded_at?: string;
          recorded_by: string;
          sku: string;
          to_stage?: Database['public']['Enums']['production_stage'] | null;
        };
        Update: {
          from_stage?: Database['public']['Enums']['production_stage'] | null;
          id?: string;
          quantity?: number;
          recorded_at?: string;
          recorded_by?: string;
          sku?: string;
          to_stage?: Database['public']['Enums']['production_stage'] | null;
        };
        Relationships: [
          {
            foreignKeyName: 'production_movements_recorded_by_fkey';
            columns: ['recorded_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'production_movements_sku_fkey';
            columns: ['sku'];
            isOneToOne: false;
            referencedRelation: 'master_products';
            referencedColumns: ['sku'];
          },
        ];
      };
      profiles: {
        Row: {
          created_at: string;
          display_name: string | null;
          id: string;
          role: Database['public']['Enums']['profile_role'];
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          display_name?: string | null;
          id: string;
          role?: Database['public']['Enums']['profile_role'];
        };
        Update: {
          created_at?: string;
          display_name?: string | null;
          id?: string;
          role?: Database['public']['Enums']['profile_role'];
        };
        Relationships: [];
      };
      push_subscriptions: {
        Row: {
          auth: string;
          created_at: string;
          endpoint: string;
          p256dh: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          auth: string;
          created_at?: string;
          endpoint: string;
          p256dh: string;
          user_id: string;
        };
        Update: {
          auth?: string;
          created_at?: string;
          endpoint?: string;
          p256dh?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'push_subscriptions_user_id_fkey';
            columns: ['user_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      stock_levels: {
        Row: {
          on_hand: number;
          sku: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          on_hand?: number;
          sku: string;
          updated_at?: string;
        };
        Update: {
          on_hand?: number;
          sku?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'stock_levels_sku_fkey';
            columns: ['sku'];
            isOneToOne: true;
            referencedRelation: 'master_products';
            referencedColumns: ['sku'];
          },
        ];
      };
      stock_movements: {
        Row: {
          balance_after: number;
          counted_quantity: number | null;
          id: string;
          kind: Database['public']['Enums']['stock_movement_kind'];
          note: string | null;
          order_id: string | null;
          quantity_delta: number;
          recorded_at: string;
          recorded_by: string;
          sku: string;
        };
        ComputedFields: never;
        Insert: {
          balance_after: number;
          counted_quantity?: number | null;
          id?: string;
          kind: Database['public']['Enums']['stock_movement_kind'];
          note?: string | null;
          order_id?: string | null;
          quantity_delta: number;
          recorded_at?: string;
          recorded_by: string;
          sku: string;
        };
        Update: {
          balance_after?: number;
          counted_quantity?: number | null;
          id?: string;
          kind?: Database['public']['Enums']['stock_movement_kind'];
          note?: string | null;
          order_id?: string | null;
          quantity_delta?: number;
          recorded_at?: string;
          recorded_by?: string;
          sku?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'stock_movements_order_id_fkey';
            columns: ['order_id'];
            isOneToOne: false;
            referencedRelation: 'orders';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'stock_movements_recorded_by_fkey';
            columns: ['recorded_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'stock_movements_sku_fkey';
            columns: ['sku'];
            isOneToOne: false;
            referencedRelation: 'stock_levels';
            referencedColumns: ['sku'];
          },
        ];
      };
      store_sellers: {
        Row: {
          assigned_at: string;
          seller_id: string;
          store_id: string;
        };
        ComputedFields: never;
        Insert: {
          assigned_at?: string;
          seller_id: string;
          store_id: string;
        };
        Update: {
          assigned_at?: string;
          seller_id?: string;
          store_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'store_sellers_seller_id_fkey';
            columns: ['seller_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'store_sellers_store_id_fkey';
            columns: ['store_id'];
            isOneToOne: true;
            referencedRelation: 'marketplace_stores';
            referencedColumns: ['id'];
          },
        ];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      catalog_sync_status: {
        Args: { p_store_id: string };
        Returns: {
          failed: number;
          last_synced_at: string;
          pending: number;
        }[];
      };
      claim_catalog_job: { Args: Record<PropertyKey, never>; Returns: Json };
      claim_marketplace_batch: {
        Args: Record<PropertyKey, never>;
        Returns: Json;
      };
      claim_marketplace_event: {
        Args: Record<PropertyKey, never>;
        Returns: Json;
      };
      claim_order_pull_job: { Args: Record<PropertyKey, never>; Returns: Json };
      claim_push_notifications: {
        Args: Record<PropertyKey, never>;
        Returns: Json;
      };
      complete_catalog_job: {
        Args: {
          p_claim_id: string;
          p_discovered_ids?: string[];
          p_next_cursor?: string;
          p_product?: Json;
          p_product_id: string;
          p_store_id: string;
        };
        Returns: boolean;
      };
      complete_marketplace_event: {
        Args: {
          p_claim_id: string;
          p_details?: Json;
          p_event_id: string;
          p_items: Json;
          p_ordered_at: string;
          p_source_status: string;
          p_source_updated_at: string;
        };
        Returns: boolean;
      };
      complete_order_pull_page: {
        Args: {
          p_claim_id: string;
          p_next_cursor: string;
          p_order_ids: string[];
          p_store_id: string;
        };
        Returns: boolean;
      };
      connect_marketplace_stores: {
        Args: {
          p_encrypted_tokens: string;
          p_external_account_id: string;
          p_platform: Database['public']['Enums']['marketplace_platform'];
          p_shops: Json;
        };
        Returns: undefined;
      };
      consume_marketplace_authorization: {
        Args: {
          p_platform: Database['public']['Enums']['marketplace_platform'];
          p_state_hash: string;
        };
        Returns: boolean;
      };
      correct_order_item: {
        Args: {
          p_components?: Json;
          p_line_key: string;
          p_order_id: string;
          p_quantity?: number;
          p_reason: string;
          p_sku?: string;
        };
        Returns: undefined;
      };
      delete_push_subscription: {
        Args: { p_endpoint: string };
        Returns: undefined;
      };
      enqueue_marketplace_event: {
        Args: {
          p_delivery_key: string;
          p_order_id: string;
          p_platform: Database['public']['Enums']['marketplace_platform'];
          p_shop_id: string;
          p_updated_at: string;
        };
        Returns: boolean;
      };
      fail_catalog_job: {
        Args: {
          p_claim_id: string;
          p_product_id: string;
          p_reason: string;
          p_store_id: string;
        };
        Returns: undefined;
      };
      fail_marketplace_event: {
        Args: { p_claim_id: string; p_event_id: string; p_reason: string };
        Returns: undefined;
      };
      fail_order_pull_job: {
        Args: { p_claim_id: string; p_reason: string; p_store_id: string };
        Returns: undefined;
      };
      get_dashboard_summary: {
        Args: Record<PropertyKey, never>;
        Returns: Json;
      };
      get_label_request: {
        Args: { p_order_id: string; p_package_id: string };
        Returns: Json;
      };
      get_order_detail: {
        Args: { p_order_id: string; p_warehouse_only?: boolean };
        Returns: {
          cancel_requested: boolean;
          cancel_by: string | null;
          buyer_message: string;
          can_correct: boolean;
          can_print: boolean;
          corrections: Json;
          seller_items: Json;
          due_status: string;
          external_order_id: string;
          id: string;
          items: Json;
          lines: Json;
          ordered_at: string;
          packages: Json;
          packed_at: string;
          platform: Database['public']['Enums']['marketplace_platform'];
          ship_by: string;
          shipping_carrier: string;
          shipping_service: string;
          source_status: string;
          status_group: string;
          store_name: string;
          synced_at: string;
        }[];
      };
      get_order_group_counts: {
        Args: {
          p_attention?: string;
          p_platform?: string;
          p_search?: string;
          p_store_id?: string;
          p_warehouse_only?: boolean;
        };
        Returns: {
          status_group: string;
          total: number;
        }[];
      };
      finish_marketplace_batch: {
        Args: { p_claim_id: string; p_results: Json };
        Returns: number;
      };
      get_order_list: {
        Args: {
          p_attention?: string;
          p_offset?: number;
          p_platform?: string;
          p_processed?: string;
          p_search?: string;
          p_sort?: string;
          p_store_id?: string;
          p_tab?: string;
          p_warehouse_only?: boolean;
        };
        Returns: {
          cancel_requested: boolean;
          due_status: string;
          external_order_id: string;
          has_buyer_message: boolean;
          id: string;
          items: Json;
          ordered_at: string;
          packages: Json;
          packed_at: string;
          platform: Database['public']['Enums']['marketplace_platform'];
          ship_by: string;
          shipping_carrier: string;
          shipping_service: string;
          source_status: string;
          status_group: string;
          store_id: string;
          store_name: string;
        }[];
      };
      get_order_notifications: {
        Args: Record<PropertyKey, never>;
        Returns: {
          created_at: string;
          external_order_id: string;
          id: string;
          kind: Database['public']['Enums']['order_notification_kind'];
          order_id: string;
          platform: Database['public']['Enums']['marketplace_platform'];
          store_name: string;
          unread: boolean;
        }[];
      };
      get_packed_orders: {
        Args: { p_offset?: number };
        Returns: {
          external_order_id: string;
          id: string;
          items: Json;
          packed_at: string;
          packed_by_name: string;
          platform: Database['public']['Enums']['marketplace_platform'];
          source_status: string;
          store_name: string;
        }[];
      };
      cancel_manual_order: {
        Args: { p_order_id: string; p_reason: string };
        Returns: undefined;
      };
      complete_manual_order: {
        Args: { p_order_id: string };
        Returns: undefined;
      };
      create_manual_order: {
        Args: {
          p_items: Json;
          p_note?: string;
          p_request_id: string;
          p_ship_date?: string;
        };
        Returns: { external_order_id: string; id: string }[];
      };
      find_manual_order_products: {
        Args: { p_search: string };
        Returns: { display_name: string; sku: string }[];
      };
      get_manual_order: {
        Args: { p_order_id: string };
        Returns: {
          cancel_reason: string | null;
          closed_at: string | null;
          closed_by_name: string | null;
          created_at: string;
          created_by_name: string | null;
          delivery: Json;
          delivery_at: string | null;
          delivery_by_name: string | null;
          goods_ready: boolean;
        }[];
      };
      set_manual_delivery: {
        Args: {
          p_method: string;
          p_order_id: string;
          p_payment_method?: string;
          p_recipient_address?: string;
          p_recipient_name?: string;
          p_recipient_phone?: string;
        };
        Returns: undefined;
      };
      find_packing_package: {
        Args: { p_code: string };
        Returns: {
          cancel_requested: boolean;
          buyer_message: string | null;
          delivery: Json;
          shipping: Json;
          external_order_id: string;
          id: string;
          items: Json;
          package_count: number;
          packed_at: string | null;
          packed_by_name: string | null;
          platform: Database['public']['Enums']['marketplace_platform'];
          seller_items: Json;
          short_quantity: number;
          state: string;
          store_id: string;
          store_name: string;
        }[];
      };
      cancel_print_sheet: { Args: { p_sheet_id: number }; Returns: undefined };
      create_cutting_sheet: {
        Args: Record<PropertyKey, never>;
        Returns: number;
      };
      create_picking_sheet: {
        Args: { p_order_ids: string[] };
        Returns: number;
      };
      get_cutting_marks: {
        Args: Record<PropertyKey, never>;
        Returns: { printed_at: string; quantity: number; sku: string }[];
      };
      get_picking_marks: {
        Args: { p_order_ids: string[] };
        Returns: {
          changed: boolean;
          order_id: string;
          printed_at: string;
          sheet_id: number;
        }[];
      };
      get_print_sheet: {
        Args: { p_sheet_id: number };
        Returns: {
          cancelled_at: string | null;
          id: number;
          kind: string;
          printed_at: string;
          printed_by_name: string | null;
          rows: Json;
        }[];
      };
      get_print_sheet_checks: {
        Args: { p_sheet_id: number };
        Returns: {
          checked_at: string;
          checked_by_name: string | null;
          order_id: string | null;
          sku: string;
        }[];
      };
      set_print_sheet_check: {
        Args: {
          p_checked: boolean;
          p_order_id?: string;
          p_sheet_id: number;
          p_sku: string;
        };
        Returns: undefined;
      };
      get_print_sheets: {
        Args: { p_kind: string };
        Returns: {
          cancelled_at: string | null;
          id: number;
          open_quantity: number;
          printed_at: string;
          printed_by_name: string | null;
          row_count: number;
        }[];
      };
      get_cutting_list: {
        Args: Record<PropertyKey, never>;
        Returns: {
          display_name: string;
          due_status: string | null;
          orders: Json;
          ship_by: string | null;
          sku: string;
          to_cut: number;
        }[];
      };
      get_picking_list: {
        Args: Record<PropertyKey, never>;
        Returns: {
          buyer_message: string | null;
          combined_orders: Json;
          due_status: string | null;
          external_order_id: string;
          id: string;
          items: Json;
          ordered_at: string;
          platform: Database['public']['Enums']['marketplace_platform'];
          replaces_sheet: number | null;
          seller_items: Json;
          ship_by: string | null;
          shipping_carrier: string | null;
          store_name: string;
          tracking_numbers: string[];
        }[];
      };
      get_packing_counts: {
        Args: Record<PropertyKey, never>;
        Returns: { not_ready: number; ready: number }[];
      };
      get_packing_queue: {
        Args: { p_offset?: number; p_view?: string };
        Returns: {
          cancel_requested: boolean;
          combined_orders: Json;
          delivery: Json;
          shipping: Json;
          due_status: string | null;
          external_order_id: string;
          id: string;
          items: Json;
          ordered_at: string;
          platform: Database['public']['Enums']['marketplace_platform'];
          priorities: Json;
          ready: boolean;
          seller_items: Json;
          ship_by: string | null;
          short_quantity: number;
          source_status: string;
          store_id: string;
          store_name: string;
        }[];
      };
      get_priority_preview: { Args: { p_order_id: string }; Returns: Json };
      get_order_priorities: { Args: { p_order_id: string }; Returns: Json };
      prioritize_order: {
        Args: {
          p_order_id: string;
          p_reason: string;
          p_with_package?: boolean;
        };
        Returns: undefined;
      };
      cancel_order_priority: {
        Args: { p_order_id: string };
        Returns: undefined;
      };
      get_seller_priority_notes: {
        Args: Record<PropertyKey, never>;
        Returns: {
          created_at: string;
          id: string;
          items: Json;
          order_id: string;
          reason: string;
        }[];
      };
      get_production_board: {
        Args: Record<PropertyKey, never>;
        Returns: {
          cut: number;
          demand: number;
          display_name: string;
          finishing: number;
          image_url: string;
          rak: number;
          sewing: number;
          sku: string;
          surplus_cut: number;
          to_cut: number;
        }[];
      };
      find_order_products: {
        Args: {
          p_order_id: string;
          p_search: string;
          p_with_bundles?: boolean;
        };
        Returns: { display_name: string; kind: string; sku: string }[];
      };
      find_warehouse_products: {
        Args: { p_search: string };
        Returns: { display_name: string; sku: string }[];
      };
      get_bundle_proposals: {
        Args: Record<PropertyKey, never>;
        Returns: {
          components: Json;
          current_components: Json | null;
          id: string;
          image_url: string | null;
          platform: Database['public']['Enums']['marketplace_platform'];
          product_name: string;
          proposed_at: string;
          seller_name: string | null;
          sku: string;
          store_name: string;
        }[];
      };
      get_seller_catalog: {
        Args: { p_offset?: number; p_view?: string };
        Returns: {
          image_url: string | null;
          platform: Database['public']['Enums']['marketplace_platform'];
          product_id: string;
          product_name: string;
          store_id: string;
          store_name: string;
          total_variants: number;
          variants: Json;
        }[];
      };
      propose_bundle: {
        Args: { p_components: Json; p_sku: string; p_store_id: string };
        Returns: undefined;
      };
      review_bundle_proposal: {
        Args: { p_approve: boolean; p_id: string; p_note?: string };
        Returns: undefined;
      };
      set_seller_products: {
        Args: { p_own: boolean; p_skus: string[]; p_store_id: string };
        Returns: undefined;
      };
      withdraw_bundle_proposal: {
        Args: { p_id: string };
        Returns: undefined;
      };
      get_seller_goods: {
        Args: { p_offset?: number };
        Returns: {
          due_status: string | null;
          external_order_id: string;
          id: string;
          items: Json;
          ordered_at: string;
          platform: Database['public']['Enums']['marketplace_platform'];
          ship_by: string | null;
          store_name: string;
        }[];
      };
      set_seller_item_received: {
        Args: { p_item_key: string; p_order_id: string; p_received: boolean };
        Returns: undefined;
      };
      get_seller_orders: {
        Args: { p_offset?: number; p_view?: string };
        Returns: {
          cancel_reason: string | null;
          delivery: Json;
          external_order_id: string;
          goods_ready: boolean;
          id: string;
          items: Json;
          note: string | null;
          ordered_at: string;
          ship_by: string | null;
          packed_at: string;
          packing_status: string;
          platform: Database['public']['Enums']['marketplace_platform'];
          production_stage: string;
          source_status: string;
          status_group: string;
          store_name: string;
        }[];
      };
      get_seller_stock: {
        Args: { p_offset?: number; p_search?: string };
        Returns: {
          available: number;
          display_name: string;
          image_url: string;
          sku: string;
        }[];
      };
      get_seller_summary: {
        Args: Record<PropertyKey, never>;
        Returns: {
          packed_orders: number;
          store_count: number;
          waiting_orders: number;
        }[];
      };
      create_sewing_sheet: {
        Args: Record<PropertyKey, never>;
        Returns: number;
      };
      get_sewing_list: {
        Args: Record<PropertyKey, never>;
        Returns: {
          due_status: string | null;
          external_order_id: string;
          order_id: string;
          product: string;
          quantity: number;
          ship_by: string | null;
          sku: string;
          store_name: string;
          variant: string | null;
        }[];
      };
      get_sewing_queue: {
        Args: Record<PropertyKey, never>;
        Returns: {
          external_order_id: string;
          image_url: string;
          order_id: string;
          ordered_at: string;
          platform: Database['public']['Enums']['marketplace_platform'];
          product: string;
          quantity: number;
          sku: string;
          store_name: string;
          variant: string;
        }[];
      };
      get_shipping_stores: {
        Args: Record<PropertyKey, never>;
        Returns: { store_id: string }[];
      };
      set_store_shipping: {
        Args: { p_enabled: boolean; p_store_id: string };
        Returns: undefined;
      };
      get_stock_levels: {
        Args: { p_offset?: number; p_search?: string };
        Returns: {
          available: number;
          display_name: string;
          image_url: string;
          on_hand: number;
          reserved: number;
          sku: string;
          updated_at: string;
        }[];
      };
      get_stock_movements: {
        Args: {
          p_before_id?: string;
          p_before_recorded_at?: string;
          p_sku: string;
        };
        Returns: {
          balance_after: number;
          counted_quantity: number;
          external_order_id: string;
          id: string;
          kind: Database['public']['Enums']['stock_movement_kind'];
          note: string;
          quantity_delta: number;
          recorded_at: string;
          recorded_by_name: string;
        }[];
      };
      get_warehouse_orders: {
        Args: { p_before_id?: string; p_before_ordered_at?: string };
        Returns: {
          external_order_id: string;
          id: string;
          items: Json;
          ordered_at: string;
          source_status: string;
          store_name: string;
        }[];
      };
      save_master_product: {
        Args: {
          p_original_sku: string | null;
          p_sku: string;
          p_display_name: string;
          p_image_url: string | null;
          p_process_in_warehouse: boolean;
          p_supplied_by_seller: boolean;
          p_components: Json;
        };
        Returns: undefined;
      };
      delete_master_products: {
        Args: { p_skus: string[] };
        Returns: number;
      };
      convert_catalog_to_master: {
        Args: {
          p_store_id: string;
          p_product_ids: string[];
          p_process_in_warehouse: boolean;
        };
        Returns: Json;
      };
      get_catalog_variant_status: {
        Args: { p_product_id: string };
        Returns: { sku: string; is_bundle: boolean }[];
      };
      get_catalog_master_skus: {
        Args: { p_product_id: string };
        Returns: string[];
      };
      get_catalog_page: {
        Args: {
          p_store_id: string;
          p_search: string;
          p_status: string;
          p_offset: number;
        };
        Returns: Json;
      };
      list_marketplace_catalog: {
        Args: { p_offset?: number; p_search?: string; p_store_id: string };
        Returns: {
          display_name: string;
          id: string;
          image_url: string;
          source_status: string;
          synced_at: string;
          variant_count: number;
          master_count: number;
          total_count: number;
        }[];
      };
      list_unmatched_skus: {
        Args: { p_offset?: number; p_reason?: string; p_store_id?: string };
        Returns: {
          image_url: string | null;
          platform: Database['public']['Enums']['marketplace_platform'];
          product_id: string;
          product_name: string;
          source_status: string | null;
          store_id: string;
          store_name: string;
          total_variants: number;
          variants: Json;
        }[];
      };
      list_seller_accounts: {
        Args: Record<PropertyKey, never>;
        Returns: {
          display_name: string;
          email: string;
          id: string;
        }[];
      };
      list_store_sellers: {
        Args: Record<PropertyKey, never>;
        Returns: {
          display_name: string;
          external_shop_id: string;
          platform: Database['public']['Enums']['marketplace_platform'];
          seller_id: string;
          store_id: string;
        }[];
      };
      list_wms_users: {
        Args: { p_offset?: number };
        Returns: {
          display_name: string;
          email: string;
          has_email: boolean;
          has_google: boolean;
          has_password: boolean;
          id: string;
          role: Database['public']['Enums']['profile_role'];
        }[];
      };
      mark_label_printed: {
        Args: { p_order_id: string; p_package_id: string };
        Returns: undefined;
      };
      mark_notifications_read: {
        Args: { p_through: string };
        Returns: undefined;
      };
      order_pull_status: {
        Args: Record<PropertyKey, never>;
        Returns: {
          finished_at: string;
          found_orders: number;
          saved_orders: number;
          failed_orders: number;
          last_error: string;
          requested_at: string;
          status: string;
          store_id: string;
          window_from: string;
          window_to: string;
        }[];
      };
      pack_order: { Args: { p_order_id: string }; Returns: undefined };
      put_print_transfer: {
        Args: { p_id: string; p_payload: string };
        Returns: undefined;
      };
      add_cut_request: {
        Args: { p_sku: string; p_quantity: number };
        Returns: string;
      };
      add_manual_handover: {
        Args: { p_sku: string; p_worker_id: string; p_quantity: number };
        Returns: string;
      };
      cancel_cut_request: {
        Args: { p_id: string };
        Returns: undefined;
      };
      cancel_production: {
        Args: { p_movement_id: string };
        Returns: undefined;
      };
      get_cut_options: {
        Args: { p_search: string };
        Returns: { sku: string }[];
      };
      get_cut_requests: {
        Args: never;
        Returns: {
          id: string;
          sku: string;
          image_url: string | null;
          quantity: number;
          remaining: number;
          created_at: string;
          created_by_name: string | null;
        }[];
      };
      get_production_history: {
        Args: { p_into: string };
        Returns: {
          id: string;
          sku: string;
          from_stage: Database['public']['Enums']['production_stage'] | null;
          quantity: number;
          worker_name: string | null;
          recorded_at: string;
          recorded_by_name: string | null;
          manual_handover: boolean;
        }[];
      };
      record_production: {
        Args: {
          p_sku: string;
          p_action: string;
          p_quantity: number;
          p_worker_id?: string;
          p_note?: string;
          p_cut_request_id?: string;
        };
        Returns: string;
      };
      add_team_member: {
        Args: { p_job: string; p_name: string };
        Returns: string;
      };
      update_team_member: {
        Args: { p_active: boolean; p_id: string; p_name: string };
        Returns: undefined;
      };
      get_team_members: {
        Args: Record<PropertyKey, never>;
        Returns: {
          active: boolean;
          id: string;
          job: string;
          name: string;
          sewing: number;
        }[];
      };
      get_team_pics: {
        Args: Record<PropertyKey, never>;
        Returns: {
          id: string;
          name: string;
          role: Database['public']['Enums']['profile_role'];
        }[];
      };
      cancel_order_return: {
        Args: { p_return_id: string };
        Returns: undefined;
      };
      find_return_orders: {
        Args: { p_code: string };
        Returns: {
          external_order_id: string;
          id: string;
          items: Json;
          marketplace_returns: Json;
          packed: boolean;
          platform: Database['public']['Enums']['marketplace_platform'];
          source_status: string;
          state: string;
          status_group: string;
          store_id: string;
          store_name: string;
        }[];
      };
      get_order_returns: {
        Args: { p_offset?: number; p_order_id?: string };
        Returns: {
          cancelled_at: string | null;
          cancelled_by_name: string | null;
          external_order_id: string;
          id: string;
          items: Json;
          order_id: string;
          platform: Database['public']['Enums']['marketplace_platform'];
          reason: string;
          received_at: string;
          received_by_name: string | null;
          store_name: string;
        }[];
      };
      receive_order_return: {
        Args: {
          p_items: Json;
          p_marketplace_return_id?: string;
          p_order_id: string;
          p_reason: string;
        };
        Returns: string;
      };
      get_return_cases: {
        Args: { p_bucket: string; p_offset?: number };
        Returns: {
          carrier: string | null;
          closed_at: string | null;
          closed_by_name: string | null;
          closure_note: string | null;
          external_order_id: string;
          external_return_id: string | null;
          items: Json;
          logistics_status: string | null;
          marketplace_return_id: string | null;
          order_id: string | null;
          platform: Database['public']['Enums']['marketplace_platform'];
          problem: string | null;
          reason: string | null;
          requested_at: string;
          respond_by: string | null;
          shipped_at: string | null;
          short_quantity: number;
          source_status: string;
          stage: string;
          stage_since: string;
          store_name: string;
          tracking_number: string | null;
        }[];
      };
      get_return_case_counts: {
        Args: Record<PropertyKey, never>;
        Returns: {
          closed: number;
          missing: number;
          request: number;
          transit: number;
        }[];
      };
      get_return_sync_status: {
        Args: Record<PropertyKey, never>;
        Returns: {
          enabled: boolean;
          last_error: string | null;
          last_success_at: string | null;
          platform: Database['public']['Enums']['marketplace_platform'];
          store_id: string;
          store_name: string;
        }[];
      };
      get_seller_return_cases: {
        Args: { p_bucket: string; p_offset?: number };
        Returns: {
          carrier: string | null;
          closed_at: string | null;
          closure_note: string | null;
          external_order_id: string;
          external_return_id: string | null;
          items: Json;
          logistics_status: string | null;
          marketplace_return_id: string | null;
          order_id: string | null;
          platform: Database['public']['Enums']['marketplace_platform'];
          problem: string | null;
          reason: string | null;
          requested_at: string;
          respond_by: string | null;
          shipped_at: string | null;
          short_quantity: number;
          source_status: string;
          stage: string;
          stage_since: string;
          store_name: string;
          tracking_number: string | null;
        }[];
      };
      get_seller_return_counts: {
        Args: Record<PropertyKey, never>;
        Returns: {
          closed: number;
          missing: number;
          request: number;
          transit: number;
        }[];
      };
      get_seller_return_sync_status: {
        Args: Record<PropertyKey, never>;
        Returns: {
          enabled: boolean;
          failed: boolean;
          last_success_at: string | null;
          platform: Database['public']['Enums']['marketplace_platform'];
          store_id: string;
          store_name: string;
        }[];
      };
      get_seller_received_returns: {
        Args: { p_offset?: number };
        Returns: {
          external_order_id: string;
          id: string;
          items: Json;
          order_id: string;
          platform: Database['public']['Enums']['marketplace_platform'];
          reason: string;
          received_at: string;
          store_name: string;
        }[];
      };
      close_return_case: {
        Args: {
          p_marketplace_return_id: string | null;
          p_note: string;
          p_order_id: string | null;
        };
        Returns: undefined;
      };
      reopen_return_case: {
        Args: {
          p_marketplace_return_id: string | null;
          p_order_id: string | null;
        };
        Returns: undefined;
      };
      get_finishing_counts: {
        Args: Record<PropertyKey, never>;
        Returns: {
          passed_today: number;
          returned_today: number;
          reworking: number;
          waiting: number;
        }[];
      };
      get_finishing_deadlines: {
        Args: Record<PropertyKey, never>;
        Returns: {
          cancel_requested: boolean;
          cancel_by: string | null;
          external_order_id: string;
          order_id: string;
          product: string;
          quantity: number;
          sewers: string | null;
          ship_by: string;
          sku: string;
          stage: string;
          store_name: string;
          variant: string | null;
        }[];
      };
      get_finishing_history: {
        Args: Record<PropertyKey, never>;
        Returns: {
          display_name: string;
          id: string;
          image_url: string | null;
          note: string | null;
          passed: boolean;
          quantity: number;
          recorded_at: string;
          recorded_by_name: string | null;
          sewer_name: string | null;
          sku: string;
        }[];
      };
      get_hanca_deadlines: {
        Args: Record<PropertyKey, never>;
        Returns: {
          cancel_requested: boolean;
          cancel_by: string | null;
          external_order_id: string;
          order_id: string;
          product: string;
          quantity: number;
          sewers: string | null;
          ship_by: string;
          sku: string;
          stage: string;
          store_name: string;
          variant: string | null;
        }[];
      };
      get_sewer_levels: {
        Args: Record<PropertyKey, never>;
        Returns: {
          display_name: string;
          image_url: string | null;
          quantity: number;
          rework: number;
          rework_note: string | null;
          sewer_id: string | null;
          sewer_name: string | null;
          sku: string;
          stage: Database['public']['Enums']['production_stage'];
        }[];
      };
      record_stock_movement: {
        Args: {
          p_kind: Database['public']['Enums']['stock_movement_kind'];
          p_note?: string;
          p_quantity: number;
          p_sku: string;
        };
        Returns: {
          movement_id: string;
          stock_on_hand: number;
        }[];
      };
      remove_push_subscription: {
        Args: { p_endpoint: string };
        Returns: undefined;
      };
      request_catalog_sync: {
        Args: { p_product_ids?: string[]; p_store_id: string };
        Returns: number;
      };
      request_order_pull: {
        Args: { p_days: number; p_store_id: string };
        Returns: boolean;
      };
      request_order_refresh: {
        Args: { p_order_id: string };
        Returns: undefined;
      };
      rotate_marketplace_tokens: {
        Args: {
          p_authorization_id: string;
          p_previous: string;
          p_replacement: string;
        };
        Returns: boolean;
      };
      save_push_subscription: {
        Args: { p_auth: string; p_endpoint: string; p_p256dh: string };
        Returns: undefined;
      };
      import_master_products: {
        Args: { p_rows: Json; p_apply?: boolean };
        Returns: Json;
      };
      import_product_bom: {
        Args: { p_rows: Json; p_apply?: boolean };
        Returns: Json;
      };
      set_product_components: {
        Args: { p_bundle_sku: string; p_components: Json };
        Returns: undefined;
      };
      set_store_seller: {
        Args: { p_seller_id?: string; p_store_id: string };
        Returns: undefined;
      };
      set_wms_user_name: {
        Args: { p_name: string; p_user_id: string };
        Returns: undefined;
      };
      set_wms_user_role: {
        Args: {
          p_role: Database['public']['Enums']['profile_role'];
          p_user_id: string;
        };
        Returns: undefined;
      };
      start_marketplace_authorization: {
        Args: {
          p_platform: Database['public']['Enums']['marketplace_platform'];
          p_state_hash: string;
        };
        Returns: undefined;
      };
      take_print_transfer: { Args: { p_id: string }; Returns: string | null };
      unpack_order: { Args: { p_order_id: string }; Returns: undefined };
    };
    Enums: {
      marketplace_platform: 'shopee' | 'tiktok' | 'manual';
      order_notification_kind: 'new_order' | 'cancelled' | 'ready';
      production_stage: 'cut' | 'sewing' | 'finishing';
      profile_role:
        | 'warehouse_admin'
        | 'owner'
        | 'guest'
        | 'super_admin'
        | 'seller'
        | 'pic_hanca'
        | 'pic_finishing';
      stock_movement_kind:
        'receipt' | 'issue' | 'count' | 'pack' | 'unpack' | 'finish' | 'return';
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>;

type DefaultSchema = DatabaseWithoutInternals[Extract<
  keyof Database,
  'public'
>];

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema['Tables'] & DefaultSchema['Views'])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Views'])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Views'])[TableName] extends {
      Row: infer R;
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema['Tables'] &
        DefaultSchema['Views'])
    ? (DefaultSchema['Tables'] &
        DefaultSchema['Views'])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R;
      }
      ? R
      : never
    : never;

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema['Tables'] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables']
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'][TableName] extends {
      Insert: infer I;
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema['Tables']
    ? DefaultSchema['Tables'][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I;
      }
      ? I
      : never
    : never;

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema['Tables'] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables']
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'][TableName] extends {
      Update: infer U;
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema['Tables']
    ? DefaultSchema['Tables'][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U;
      }
      ? U
      : never
    : never;

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    keyof DefaultSchema['Enums'] | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions['schema']]['Enums']
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions['schema']]['Enums'][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema['Enums']
    ? DefaultSchema['Enums'][DefaultSchemaEnumNameOrOptions]
    : never;

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema['CompositeTypes']
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions['schema']]['CompositeTypes']
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions['schema']]['CompositeTypes'][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema['CompositeTypes']
    ? DefaultSchema['CompositeTypes'][PublicCompositeTypeNameOrOptions]
    : never;

export const Constants = {
  public: {
    Enums: {
      marketplace_platform: ['shopee', 'tiktok', 'manual'],
      order_notification_kind: ['new_order', 'cancelled', 'ready'],
      production_stage: ['cut', 'sewing', 'finishing'],
      profile_role: [
        'warehouse_admin',
        'owner',
        'guest',
        'super_admin',
        'seller',
        'pic_hanca',
        'pic_finishing',
      ],
      stock_movement_kind: [
        'receipt',
        'issue',
        'count',
        'pack',
        'unpack',
        'finish',
        'return',
      ],
    },
  },
} as const;
