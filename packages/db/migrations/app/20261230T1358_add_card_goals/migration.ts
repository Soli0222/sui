#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/5c9dc95dfd95fccc70acc399fa34e3b678890c40338a5bfeda41540a4d259fc8/contract';
import startContract from '../../snapshots/5c9dc95dfd95fccc70acc399fa34e3b678890c40338a5bfeda41540a4d259fc8/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/a0533c752c24d7fc79cb98dca7032eb6c2b27128c56d9757255a9daa3280df60/contract';
import endContract from '../../snapshots/a0533c752c24d7fc79cb98dca7032eb6c2b27128c56d9757255a9daa3280df60/contract.json' with { type: 'json' };
import {
  Migration,
  MigrationCLI,
  col,
  fn,
  lit,
  primaryKey,
  sql,
} from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'CardAmountStatus',
        members: ['provisional', 'confirmed'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'CardGoalEntryStatus',
        members: ['not_required', 'unknown', 'not_entered', 'entered'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'CardGoalKind',
        members: ['benefit', 'campaign', 'budget'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'CardGoalTierMode',
        members: ['fixed', 'step'],
      }),
      this.createTable({
        schema: 'public',
        table: 'credit_card_goal_amounts',
        columns: [
          col('amount', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('as_of', 'date', { notNull: true, codecRef: { codecId: 'pg/date-string@1' } }),
          col('confirmed_on', 'date', { codecRef: { codecId: 'pg/date-string@1' } }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('goal_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('memo', 'character varying(200)', {
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 200 } },
          }),
          col('status', '"CardAmountStatus"', {
            notNull: true,
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'CardAmountStatus' } },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'credit_card_goal_tiers',
        columns: [
          col('goal_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('reward', 'character varying(100)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 100 } },
          }),
          col('sort_order', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('threshold', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'credit_card_goals',
        columns: [
          col('condition_note', 'character varying(500)', {
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 500 } },
          }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('credit_card_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('deleted_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('entry_deadline', 'date', { codecRef: { codecId: 'pg/date-string@1' } }),
          col('entry_status', '"CardGoalEntryStatus"', {
            notNull: true,
            default: lit('not_required'),
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'CardGoalEntryStatus' } },
          }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('kind', '"CardGoalKind"', {
            notNull: true,
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'CardGoalKind' } },
          }),
          col('name', 'character varying(100)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 100 } },
          }),
          col('period_end', 'date', { notNull: true, codecRef: { codecId: 'pg/date-string@1' } }),
          col('period_start', 'date', { notNull: true, codecRef: { codecId: 'pg/date-string@1' } }),
          col('sort_order', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('step_amount', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('step_max_count', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('step_reward', 'character varying(100)', {
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 100 } },
          }),
          col('tier_mode', '"CardGoalTierMode"', {
            notNull: true,
            default: lit('fixed'),
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'CardGoalTierMode' } },
          }),
          col('updated_at', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'credit_card_monthly_usages',
        columns: [
          col('amount', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('as_of', 'date', { notNull: true, codecRef: { codecId: 'pg/date-string@1' } }),
          col('confirmed_on', 'date', { codecRef: { codecId: 'pg/date-string@1' } }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('credit_card_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('status', '"CardAmountStatus"', {
            notNull: true,
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'CardAmountStatus' } },
          }),
          col('updated_at', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('year_month', 'character varying(7)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 7 } },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createIndex({
        schema: 'public',
        table: 'credit_card_goal_amounts',
        index: 'credit_card_goal_amounts_goal_id_idx',
        columns: ['goal_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'credit_card_goal_tiers',
        index: 'credit_card_goal_tiers_goal_id_threshold_key',
        columns: ['goal_id', 'threshold'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'credit_card_goals',
        index: 'credit_card_goals_credit_card_id_idx',
        columns: ['credit_card_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'credit_card_monthly_usages',
        index: 'credit_card_monthly_usages_credit_card_id_year_month_status_key',
        columns: ['credit_card_id', 'year_month', 'status'],
        extras: { unique: true },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'credit_card_goal_amounts',
        foreignKey: {
          name: 'credit_card_goal_amounts_goal_id_fkey',
          columns: ['goal_id'],
          references: { schema: 'public', table: 'credit_card_goals', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'credit_card_goal_tiers',
        foreignKey: {
          name: 'credit_card_goal_tiers_goal_id_fkey',
          columns: ['goal_id'],
          references: { schema: 'public', table: 'credit_card_goals', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'credit_card_goals',
        foreignKey: {
          name: 'credit_card_goals_credit_card_id_fkey',
          columns: ['credit_card_id'],
          references: { schema: 'public', table: 'credit_cards', columns: ['id'] },
          onDelete: 'restrict',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'credit_card_monthly_usages',
        foreignKey: {
          name: 'credit_card_monthly_usages_credit_card_id_fkey',
          columns: ['credit_card_id'],
          references: { schema: 'public', table: 'credit_cards', columns: ['id'] },
          onDelete: 'restrict',
          onUpdate: 'cascade',
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
