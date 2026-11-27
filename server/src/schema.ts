import { integer, real, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const foodEntries = sqliteTable("food_entries", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  // Local calendar day the food belongs to, YYYY-MM-DD.
  date: text("date").notNull(),
  name: text("name").notNull(),
  calories: integer("calories").notNull(),
  meal: text("meal", { enum: ["breakfast", "lunch", "dinner", "snack"] })
    .notNull()
    .default("snack"),
  note: text("note"),
  // Optional macro breakdown, in grams (sodium in milligrams).
  proteinG: real("protein_g"),
  carbsG: real("carbs_g"),
  sugarG: real("sugar_g"),
  fiberG: real("fiber_g"),
  saturatedFatG: real("saturated_fat_g"),
  unsaturatedFatG: real("unsaturated_fat_g"),
  sodiumMg: real("sodium_mg"),
  // Blob key of an attached food photo, when the entry came from one.
  imageBlobKey: text("image_blob_key"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const stepEntries = sqliteTable("step_entries", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  // Local calendar day the steps belong to, YYYY-MM-DD.
  date: text("date").notNull(),
  steps: integer("steps").notNull(),
  source: text("source"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const labReports = sqliteTable("lab_reports", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  title: text("title").notNull(),
  reportDate: text("report_date"),
  blobKey: text("blob_key"),
  mimeType: text("mime_type"),
  fileName: text("file_name"),
  summary: text("summary"),
  // JSON string: array of { name, value, unit, referenceRange, flag, note }
  markersJson: text("markers_json"),
  // JSON string: array of strings
  keyFindingsJson: text("key_findings_json"),
  concernsJson: text("concerns_json"),
  // JSON string: array of strings — the "good" results, in plain language
  goodResultsJson: text("good_results_json"),
  // JSON string: array of strings — results outside their range, plain language
  needsAttentionJson: text("needs_attention_json"),
  rawText: text("raw_text"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const mealPlans = sqliteTable("meal_plans", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  labReportId: integer("lab_report_id"),
  dietPreference: text("diet_preference", { enum: ["veg", "nonveg"] }).notNull(),
  title: text("title").notNull(),
  summary: text("summary").notNull(),
  // JSON string of the full generated plan object
  planJson: text("plan_json").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const settings = sqliteTable("settings", {
  id: integer("id").primaryKey(),
  calorieGoal: integer("calorie_goal").notNull().default(2000),
  stepGoal: integer("step_goal").notNull().default(10000),
});
