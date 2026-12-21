export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: '17.1';
  };
  public: {
    Tables: {
      marketplace_catalog_products: {
        Row: {
          id: string;
          store_id: string;
          external_product_id: string;
          display_name: string;
          description: string | null;
          category: string | null;
          source_status: string | null;
          images: string[];
          variants: Json;
          synced_at: string;
        };
        Insert: never;
        Update: never;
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
          sku: string;
        };
        ComputedFields: never;
        Insert: {
          display_name: string;
          image_url?: string | null;
          process_in_warehouse?: boolean;
          sku: string;
        };
        Update: {
          display_name?: string;
          image_url?: string | null;
          process_in_warehouse?: boolean;
          sku?: string;
        };
        Relationships: [];
      };
      orders: {
        Row: {
          external_order_id: string;
          id: string;
          items: NonNullable<Json>;
          ordered_at: string;
          source_status: string;
          source_updated_at: string;
          store_id: string;
          synced_at: string;
        };
        ComputedFields: never;
        Insert: {
          external_order_id: string;
          id?: string;
          items: NonNullable<Json>;
          ordered_at: string;
          source_status: string;
          source_updated_at: string;
          store_id: string;
          synced_at?: string;
        };
        Update: {
          external_order_id?: string;
          id?: string;
          items?: NonNullable<Json>;
          ordered_at?: string;
          source_status?: string;
          source_updated_at?: string;
          store_id?: string;
          synced_at?: string;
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
      order_packings: {
        Row: { order_id: string; packed_at: string; packed_by: string };
        ComputedFields: never;
        Insert: { order_id: string; packed_at?: string; packed_by: string };
        Update: { order_id?: string; packed_at?: string; packed_by?: string };
        Relationships: [];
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
        Relationships: [];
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
        Insert: never;
        Update: never;
        Relationships: [];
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
      store_sellers: {
        Row: { assigned_at: string; seller_id: string; store_id: string };
        ComputedFields: never;
        Insert: { assigned_at?: string; seller_id: string; store_id: string };
        Update: { assigned_at?: string; seller_id?: string; store_id?: string };
        Relationships: [];
      };
      stock_levels: {
        Row: { on_hand: number; sku: string; updated_at: string };
        ComputedFields: never;
        Insert: { on_hand?: number; sku: string; updated_at?: string };
        Update: { on_hand?: number; sku?: string; updated_at?: string };
        Relationships: [];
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
        Relationships: [];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      catalog_sync_status: {
        Args: { p_store_id: string };
        Returns: {
          pending: number;
          failed: number;
          last_synced_at: string | null;
        }[];
      };
      list_marketplace_catalog: {
        Args: { p_store_id: string; p_search?: string; p_offset?: number };
        Returns: {
          id: string;
          display_name: string;
          source_status: string | null;
          image_url: string | null;
          variant_count: number;
          synced_at: string;
        }[];
      };
      request_catalog_sync: {
        Args: { p_store_id: string; p_product_ids?: string[] };
        Returns: number;
      };
      request_order_pull: {
        Args: { p_store_id: string; p_days: number };
        Returns: boolean;
      };
      order_pull_status: {
        Args: Record<PropertyKey, never>;
        Returns: {
          store_id: string;
          status: string;
          window_from: string;
          window_to: string;
          found_orders: number;
          requested_at: string;
          finished_at: string | null;
          last_error: string | null;
        }[];
      };
      claim_marketplace_event: {
        Args: Record<PropertyKey, never>;
        Returns: Json;
      };
      complete_marketplace_event: {
        Args: {
          p_claim_id: string;
          p_event_id: string;
          p_items: Json;
          p_ordered_at: string;
          p_source_status: string;
          p_source_updated_at: string;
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
      fail_marketplace_event: {
        Args: { p_claim_id: string; p_event_id: string; p_reason: string };
        Returns: undefined;
      };
      get_order_group_counts: {
        Args: {
          p_platform?: string;
          p_search?: string;
          p_store_id?: string;
          p_warehouse_only?: boolean;
        };
        Returns: { status_group: string; total: number }[];
      };
      get_order_list: {
        Args: {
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
          external_order_id: string;
          id: string;
          items: Json;
          ordered_at: string;
          packed_at: string | null;
          platform: Database['public']['Enums']['marketplace_platform'];
          source_status: string;
          status_group: string;
          store_id: string;
          store_name: string;
        }[];
      };
      get_packed_orders: {
        Args: { p_offset?: number };
        Returns: {
          external_order_id: string;
          id: string;
          items: Json;
          packed_at: string;
          packed_by_name: string | null;
          platform: Database['public']['Enums']['marketplace_platform'];
          source_status: string;
          store_name: string;
        }[];
      };
      get_packing_queue: {
        Args: { p_offset?: number };
        Returns: {
          external_order_id: string;
          id: string;
          items: Json;
          ordered_at: string;
          platform: Database['public']['Enums']['marketplace_platform'];
          short_quantity: number;
          source_status: string;
          store_name: string;
        }[];
      };
      get_production_board: {
        Args: Record<PropertyKey, never>;
        Returns: {
          cut: number;
          demand: number;
          display_name: string;
          finishing: number;
          image_url: string | null;
          rak: number;
          sewing: number;
          sku: string;
          surplus_cut: number;
          to_cut: number;
        }[];
      };
      get_seller_orders: {
        Args: { p_offset?: number; p_view?: string };
        Returns: {
          external_order_id: string;
          id: string;
          items: Json;
          ordered_at: string;
          packed_at: string | null;
          packing_status: string;
          platform: Database['public']['Enums']['marketplace_platform'];
          production_stage: string | null;
          source_status: string;
          store_name: string;
        }[];
      };
      get_seller_stock: {
        Args: { p_offset?: number; p_search?: string };
        Returns: {
          available: number;
          display_name: string;
          image_url: string | null;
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
      get_sewing_queue: {
        Args: Record<PropertyKey, never>;
        Returns: {
          external_order_id: string;
          image_url: string | null;
          order_id: string;
          ordered_at: string;
          platform: Database['public']['Enums']['marketplace_platform'];
          product: string;
          quantity: number;
          sku: string;
          store_name: string;
          variant: string | null;
        }[];
      };
      get_stock_levels: {
        Args: { p_offset?: number; p_search?: string };
        Returns: {
          available: number;
          display_name: string;
          image_url: string | null;
          on_hand: number;
          reserved: number;
          sku: string;
          updated_at: string | null;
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
          counted_quantity: number | null;
          id: string;
          kind: Database['public']['Enums']['stock_movement_kind'];
          note: string | null;
          quantity_delta: number;
          recorded_at: string;
          recorded_by_name: string | null;
          external_order_id: string | null;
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
      list_wms_users: {
        Args: { p_offset?: number };
        Returns: {
          id: string;
          email: string | null;
          display_name: string | null;
          role: Database['public']['Enums']['profile_role'];
          has_email: boolean;
          has_password: boolean;
          has_google: boolean;
        }[];
      };
      list_seller_accounts: {
        Args: Record<PropertyKey, never>;
        Returns: {
          display_name: string | null;
          email: string | null;
          id: string;
        }[];
      };
      list_store_sellers: {
        Args: Record<PropertyKey, never>;
        Returns: {
          display_name: string;
          external_shop_id: string;
          platform: Database['public']['Enums']['marketplace_platform'];
          seller_id: string | null;
          store_id: string;
        }[];
      };
      pack_order: {
        Args: { p_order_id: string };
        Returns: undefined;
      };
      record_production: {
        Args: { p_action: string; p_quantity: number; p_sku: string };
        Returns: undefined;
      };
      record_stock_movement: {
        Args: {
          p_kind: Database['public']['Enums']['stock_movement_kind'];
          p_note?: string;
          p_quantity: number;
          p_sku: string;
        };
        Returns: { movement_id: string; stock_on_hand: number }[];
      };
      set_store_seller: {
        Args: { p_seller_id?: string; p_store_id: string };
        Returns: undefined;
      };
      unpack_order: {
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
      set_wms_user_role: {
        Args: {
          p_user_id: string;
          p_role: Database['public']['Enums']['profile_role'];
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
    };
    Enums: {
      marketplace_platform: 'shopee' | 'tiktok';
      profile_role:
        'warehouse_admin' | 'owner' | 'guest' | 'super_admin' | 'seller';
      production_stage: 'cut' | 'sewing' | 'finishing';
      stock_movement_kind:
        'receipt' | 'issue' | 'count' | 'pack' | 'unpack' | 'finish';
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
      marketplace_platform: ['shopee', 'tiktok'],
      profile_role: [
        'warehouse_admin',
        'owner',
        'guest',
        'super_admin',
        'seller',
      ],
      production_stage: ['cut', 'sewing', 'finishing'],
      stock_movement_kind: [
        'receipt',
        'issue',
        'count',
        'pack',
        'unpack',
        'finish',
      ],
    },
  },
} as const;
