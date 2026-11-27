import {
defineAction,
z,
type ActionsModule,
type Ctx,
} from "@hatch/space-sdk";
import { asc, desc, eq, gte } from "drizzle-orm";
// Side-effect import: registers the PDF.js worker on globalThis so the
// bundled server can parse PDFs in-process — there is no separate worker
// file for it to load next to the single-file actions bundle.
import "pdfjs-dist/legacy/build/pdf.worker.mjs";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import * as schema from "./schema";

const dateString = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "date must be YYYY-MM-DD");

const mealEnum = z.enum(["breakfast", "lunch", "dinner", "snack"]);

const grams = z.number().min(0).max(5000);

const macroFields = {
  proteinG: grams.nullable().optional(),
  carbsG: grams.nullable().optional(),
  sugarG: grams.nullable().optional(),
  fiberG: grams.nullable().optional(),
  saturatedFatG: grams.nullable().optional(),
  unsaturatedFatG: grams.nullable().optional(),
  sodiumMg: z.number().min(0).max(100000).nullable().optional(),
};

const foodEntryShape = z.object({
  id: z.number(),
  date: z.string(),
  name: z.string(),
  calories: z.number(),
  meal: mealEnum,
  note: z.string().nullable(),
  proteinG: z.number().nullable(),
  carbsG: z.number().nullable(),
  sugarG: z.number().nullable(),
  fiberG: z.number().nullable(),
  saturatedFatG: z.number().nullable(),
  unsaturatedFatG: z.number().nullable(),
  sodiumMg: z.number().nullable(),
  hasImage: z.boolean(),
  created_at: z.string(),
});

const stepEntryShape = z.object({
  id: z.number(),
  date: z.string(),
  steps: z.number(),
  source: z.string().nullable(),
  created_at: z.string(),
});

const goalsShape = z.object({
  calorieGoal: z.number(),
  stepGoal: z.number(),
});

type FoodRow = typeof schema.foodEntries.$inferSelect;

function foodRowToShape(row: FoodRow): z.infer<typeof foodEntryShape> {
  return {
    id: row.id,
    date: row.date,
    name: row.name,
    calories: row.calories,
    meal: row.meal,
    note: row.note,
    proteinG: row.proteinG,
    carbsG: row.carbsG,
    sugarG: row.sugarG,
    fiberG: row.fiberG,
    saturatedFatG: row.saturatedFatG,
    unsaturatedFatG: row.unsaturatedFatG,
    sodiumMg: row.sodiumMg,
    hasImage: row.imageBlobKey != null,
    created_at: row.createdAt.toISOString(),
  };
}

async function loadGoals(
  ctx: Ctx,
): Promise<{ calorieGoal: number; stepGoal: number }> {
  const db = ctx.db<typeof schema>();
  const rows = await db.select().from(schema.settings).limit(1);
  const row = rows[0];
  if (row) return { calorieGoal: row.calorieGoal, stepGoal: row.stepGoal };
  return { calorieGoal: 2000, stepGoal: 10000 };
}

const estimateShape = z.object({
  name: z.string(),
  calories: z.number(),
  proteinG: z.number().nullable(),
  carbsG: z.number().nullable(),
  sugarG: z.number().nullable(),
  fiberG: z.number().nullable(),
  saturatedFatG: z.number().nullable(),
  unsaturatedFatG: z.number().nullable(),
  sodiumMg: z.number().nullable(),
  heartNote: z.string(),
  details: z.string(),
  assumptions: z.array(z.string()),
});

const ESTIMATE_RULES = [
  "Work through the meal item by item:",
  "1. Identify every distinct food and drink, including the easy-to-miss items that carry much of the fat and sodium: sauces, dressings, gravies, cooking oils, butter or ghee, cheese, and garnishes.",
  "2. Judge each item's portion and estimate its weight or volume, then estimate that item's calories, protein, total carbohydrates, sugar, fiber, saturated fat, unsaturated fat (monounsaturated plus polyunsaturated), and sodium from standard USDA-style nutrition values. Add the items up for the totals.",
  "3. Cross-check before answering: the calorie total should roughly match the macros — about 4 kcal per gram of protein, 4 kcal per gram of carbohydrate, and 9 kcal per gram of total fat, where total fat is saturated plus unsaturated. Saturated plus unsaturated fat should account for essentially all of the meal's fat. If the numbers do not line up, fix them.",
  "Also return details: a short item-by-item breakdown naming each food, its estimated portion, and its approximate calories, so the person can spot anything you misread. And assumptions: anything you had to guess that could swing the numbers — portion size, oil or butter used in cooking, dressing amount, regular vs low-fat version. Keep each assumption short; an empty list is fine when the meal is unambiguous.",
  "Name the meal concisely, the way a person would log it. Also give a short heartNote: one plain sentence on how this food's fat profile fits cholesterol-conscious eating — saturated fat tends to raise LDL cholesterol and ApoB, while unsaturated fats and fiber are the favorable side. Keep it factual and brief, not medical advice.",
].join("\n");

const labMarkerShape = z.object({
  name: z.string(),
  value: z.string(),
  unit: z.string().nullable(),
  referenceRange: z.string().nullable(),
  flag: z.enum(["low", "normal", "high", "unknown"]),
  note: z.string().nullable(),
});

const labExtractionShape = z.object({
  title: z.string(),
  reportDate: z.string().nullable(),
  summary: z.string(),
  markers: z.array(labMarkerShape),
  keyFindings: z.array(z.string()),
  concerns: z.array(z.string()),
  goodResults: z.array(z.string()),
  needsAttention: z.array(z.string()),
});

const labReportShape = z.object({
  id: z.number(),
  title: z.string(),
  reportDate: z.string().nullable(),
  mimeType: z.string().nullable(),
  fileName: z.string().nullable(),
  hasFile: z.boolean(),
  summary: z.string().nullable(),
  markers: z.array(labMarkerShape),
  keyFindings: z.array(z.string()),
  concerns: z.array(z.string()),
  goodResults: z.array(z.string()),
  needsAttention: z.array(z.string()),
  created_at: z.string(),
});

type LabRow = typeof schema.labReports.$inferSelect;

function parseJsonArray<T>(raw: string | null, fallback: T[]): T[] {
  if (!raw) return fallback;
  try {
    const v: unknown = JSON.parse(raw);
    return Array.isArray(v) ? (v as T[]) : fallback;
  } catch {
    return fallback;
  }
}

function labRowToShape(row: LabRow): z.infer<typeof labReportShape> {
  return {
    id: row.id,
    title: row.title,
    reportDate: row.reportDate,
    mimeType: row.mimeType,
    fileName: row.fileName,
    hasFile: row.blobKey != null,
    summary: row.summary,
    markers: parseJsonArray<z.infer<typeof labMarkerShape>>(row.markersJson, []),
    keyFindings: parseJsonArray<string>(row.keyFindingsJson, []),
    concerns: parseJsonArray<string>(row.concernsJson, []),
    goodResults: parseJsonArray<string>(row.goodResultsJson, []),
    needsAttention: parseJsonArray<string>(row.needsAttentionJson, []),
    created_at: row.createdAt.toISOString(),
  };
}

const mealItemShape = z.object({
  name: z.string(),
  description: z.string(),
  calories: z.number(),
});

const mealPlanDayShape = z.object({
  dayLabel: z.string(),
  breakfast: mealItemShape,
  lunch: mealItemShape,
  dinner: mealItemShape,
  snack: mealItemShape,
  totalCalories: z.number(),
  focusNote: z.string(),
});

const mealPlanContentShape = z.object({
  title: z.string(),
  summary: z.string(),
  dailyTargets: z.object({
    calories: z.number().nullable(),
    proteinG: z.number().nullable(),
    carbsG: z.number().nullable(),
    fiberG: z.number().nullable(),
    saturatedFatMaxG: z.number().nullable(),
    sodiumMg: z.number().nullable(),
  }),
  focusAreas: z.array(z.string()),
  days: z.array(mealPlanDayShape),
  groceryList: z.array(z.string()),
  lifestyleTips: z.array(z.string()),
  cautions: z.array(z.string()),
});

const mealPlanShape = z.object({
  id: z.number(),
  labReportId: z.number().nullable(),
  dietPreference: z.enum(["veg", "nonveg"]),
  title: z.string(),
  summary: z.string(),
  plan: mealPlanContentShape.nullable(),
  created_at: z.string(),
});

type MealPlanRow = typeof schema.mealPlans.$inferSelect;

function mealPlanRowToShape(row: MealPlanRow): z.infer<typeof mealPlanShape> {
  let plan: z.infer<typeof mealPlanContentShape> | null = null;
  try {
    plan = mealPlanContentShape.parse(JSON.parse(row.planJson));
  } catch {
    plan = null;
  }
  return {
    id: row.id,
    labReportId: row.labReportId,
    dietPreference: row.dietPreference,
    title: row.title,
    summary: row.summary,
    plan,
    created_at: row.createdAt.toISOString(),
  };
}

const LAB_EXTRACT_RULES = [
  "Extract every lab marker you can read: test name, result value exactly as printed, unit, and the reference range printed beside it.",
  "Flag each marker low, normal, or high by comparing the value to its printed reference range; use unknown when no range is printed or the value cannot be compared.",
  "Do not invent values that are not visible. If a value is blurry or cut off, skip that marker rather than guessing.",
  "Title the report the way a person would file it, e.g. 'Lipid panel — Nov 2026'. reportDate is the collection/report date printed on the report as YYYY-MM-DD, or null if not shown.",
  "Summary: 2-3 plain sentences on what the report shows overall. keyFindings: the most important results in plain language. concerns: results outside their reference range that diet and lifestyle commonly address (cholesterol/ApoB, blood sugar, triglycerides, blood-pressure-related sodium, vitamin D, iron, B12, thyroid where relevant) — factual, brief, and not a diagnosis or medical advice.",
  "Also split the results into a plain good/bad summary the person can grasp at a glance:",
  "- goodResults: one short line per result that is in range or otherwise a good sign, naming the test and its value (e.g. 'HDL cholesterol 58 mg/dL — in the protective range'). Only results actually present in the report; never invent one.",
  "- needsAttention: one short line per result outside its reference range, naming the test, its value, and which way it is off (e.g. 'LDL cholesterol 148 mg/dL — above the under-100 range'). If every result is in range, return an empty list.",
].join("\n");

// Pulls the text layer out of every page of a PDF, one page after another,
// grouping text items into lines so tables keep their row structure.
async function extractPdfText(
  bytes: Uint8Array,
): Promise<{ text: string; pageCount: number }> {
  const doc = await getDocument({ data: bytes }).promise;
  const pageTexts: string[] = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const content = await page.getTextContent();
    let pageText = "";
    let lastY: number | null = null;
    for (const item of content.items) {
      if (!("str" in item)) continue;
      const y = Math.round(item.transform[5]);
      if (lastY !== null && Math.abs(y - lastY) > 2) {
        pageText += "\n";
      } else if (pageText.length > 0 && !pageText.endsWith("\n")) {
        pageText += " ";
      }
      pageText += item.str;
      lastY = y;
    }
    pageTexts.push(pageText.trim());
  }
  return { text: pageTexts.join("\n\n"), pageCount: doc.numPages };
}

// Runs the lab extraction over report text — pasted values, or the text
// pulled from every page of a PDF. `intro` says where the text came from.
async function extractLabFromText(
  ctx: Ctx,
  text: string,
  intro: string,
): Promise<z.infer<typeof labExtractionShape> | null> {
  return ctx.inference.complete(
    [
      `${intro}: "${text}"`,
      "Structure them into a lab report.",
      LAB_EXTRACT_RULES,
      "For text input, reference ranges may not be given; when they are not, flag markers using widely used standard adult reference ranges and say in the note that the range is a standard one, not from the report.",
    ].join("\n"),
    { schema: labExtractionShape, timeout_secs: 240 },
  );
}

export const Actions = {
  getGoals: defineAction({
    description: "Returns the user's daily calorie and step goals.",
    request: z.object({}),
    response: goalsShape,
    async handler(ctx) {
      return loadGoals(ctx);
    },
  }),

  updateGoals: defineAction({
    description: "Saves the user's daily calorie and step goals.",
    request: z.object({
      calorieGoal: z.number().int().min(100).max(20000),
      stepGoal: z.number().int().min(100).max(200000),
    }),
    response: goalsShape,
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const existing = await db.select().from(schema.settings).limit(1);
      if (existing[0]) {
        await db
          .update(schema.settings)
          .set({ calorieGoal: args.calorieGoal, stepGoal: args.stepGoal })
          .where(eq(schema.settings.id, existing[0].id));
      } else {
        await db.insert(schema.settings).values({
          id: 1,
          calorieGoal: args.calorieGoal,
          stepGoal: args.stepGoal,
        });
      }
      ctx.invalidateQueries();
      return { calorieGoal: args.calorieGoal, stepGoal: args.stepGoal };
    },
  }),

  listFoodEntries: defineAction({
    description: "Lists food entries logged for one day, oldest first.",
    request: z.object({ date: dateString }),
    response: z.object({ entries: z.array(foodEntryShape) }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.foodEntries)
        .where(eq(schema.foodEntries.date, args.date))
        .orderBy(asc(schema.foodEntries.id));
      return { entries: rows.map(foodRowToShape) };
    },
  }),

  addFoodEntry: defineAction({
    description:
      "Adds a food entry with name, calories, meal, and an optional macro breakdown for a day.",
    request: z.object({
      date: dateString,
      name: z.string().min(1).max(200),
      calories: z.number().int().min(0).max(10000),
      meal: mealEnum,
      note: z.string().max(500).optional(),
      imageBlobKey: z.string().max(500).optional(),
      ...macroFields,
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const result = await db
        .insert(schema.foodEntries)
        .values({
          date: args.date,
          name: args.name,
          calories: args.calories,
          meal: args.meal,
          note: args.note ?? null,
          proteinG: args.proteinG ?? null,
          carbsG: args.carbsG ?? null,
          sugarG: args.sugarG ?? null,
          fiberG: args.fiberG ?? null,
          saturatedFatG: args.saturatedFatG ?? null,
          unsaturatedFatG: args.unsaturatedFatG ?? null,
          sodiumMg: args.sodiumMg ?? null,
          imageBlobKey: args.imageBlobKey ?? null,
        })
        .returning({ id: schema.foodEntries.id });
      const inserted = result[0];
      if (!inserted) throw new Error("addFoodEntry: insert returned no rows");
      ctx.invalidateQueries();
      return { id: inserted.id };
    },
  }),

  updateFoodEntry: defineAction({
    description:
      "Edits an existing food entry's name, calories, meal, note, or macro breakdown.",
    request: z.object({
      id: z.number().int().positive(),
      name: z.string().min(1).max(200),
      calories: z.number().int().min(0).max(10000),
      meal: mealEnum,
      note: z.string().max(500).nullable().optional(),
      ...macroFields,
    }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args): Promise<{ ok: true }> {
      const db = ctx.db<typeof schema>();
      await db
        .update(schema.foodEntries)
        .set({
          name: args.name,
          calories: args.calories,
          meal: args.meal,
          note: args.note ?? null,
          proteinG: args.proteinG ?? null,
          carbsG: args.carbsG ?? null,
          sugarG: args.sugarG ?? null,
          fiberG: args.fiberG ?? null,
          saturatedFatG: args.saturatedFatG ?? null,
          unsaturatedFatG: args.unsaturatedFatG ?? null,
          sodiumMg: args.sodiumMg ?? null,
        })
        .where(eq(schema.foodEntries.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  deleteFoodEntry: defineAction({
    description: "Deletes one food entry by id.",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args): Promise<{ ok: true }> {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.foodEntries)
        .where(eq(schema.foodEntries.id, args.id))
        .limit(1);
      const row = rows[0];
      if (row?.imageBlobKey) {
        await ctx.blobs.delete(row.imageBlobKey).catch(() => undefined);
      }
      await db
        .delete(schema.foodEntries)
        .where(eq(schema.foodEntries.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  getFoodImageUrl: defineAction({
    description: "Returns a viewable URL for a food entry's attached photo.",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ url: z.string().nullable() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.foodEntries)
        .where(eq(schema.foodEntries.id, args.id))
        .limit(1);
      const key = rows[0]?.imageBlobKey;
      if (!key) return { url: null };
      const url = await ctx.blobs.getUrl(key);
      return { url };
    },
  }),

  estimateFoodFromPhoto: defineAction({
    description:
      "Estimates calories and a macro breakdown from a food photo and stores the photo, returning the estimate plus the stored photo key.",
    request: z.object({
      dataBase64: z.string().min(1),
      mimeType: z.string(),
      hint: z.string().max(300).optional(),
    }),
    response: z.object({
      estimate: estimateShape.nullable(),
      imageBlobKey: z.string(),
      error: z.string().nullable(),
    }),
    async handler(ctx, args) {
      if (args.mimeType !== "image/jpeg" && args.mimeType !== "image/png") {
        return {
          estimate: null,
          imageBlobKey: "",
          error: "That image type isn't supported — please use a JPEG or PNG photo or screenshot.",
        };
      }
      const bytes = Buffer.from(args.dataBase64, "base64");
      const key = `food-photos/${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
      await ctx.blobs.put(key, bytes, { contentType: args.mimeType });
      const hint = args.hint?.trim();
      const result = await ctx.inference.complete(
        [
          "Look at this photo or screenshot of a meal and estimate its nutrition for the portion shown, for a food log. The person uses these numbers to track protein, carbohydrates, and fats for cholesterol-conscious eating, so accuracy matters. Judge portions from visual cues: plate and utensil size, standard serving sizes, and any packaging or menu text visible.",
          ESTIMATE_RULES,
          hint
            ? `The person adds this about the meal — trust it over what the photo seems to show: ${hint}`
            : "",
        ]
          .filter(Boolean)
          .join("\n"),
        {
          schema: estimateShape,
          images: [
            {
              dataBase64: args.dataBase64,
              mimeType: args.mimeType,
              caption: "Food to estimate calories and macros for",
            },
          ],
        },
      );
      return { estimate: result, imageBlobKey: key, error: null };
    },
  }),

  estimateFoodFromText: defineAction({
    description:
      "Estimates calories and a macro breakdown from a written description of a meal.",
    request: z.object({
      description: z.string().trim().min(3).max(500),
    }),
    response: z.object({
      estimate: estimateShape.nullable(),
      error: z.string().nullable(),
    }),
    async handler(ctx, args) {
      const result = await ctx.inference.complete(
        [
          `Estimate the nutrition of this meal, described by the person logging it: "${args.description}"`,
          "Parse the items and any quantities or portion words in the description. Where a portion is not stated, assume a typical single serving and say so in the assumptions.",
          ESTIMATE_RULES,
        ].join("\n"),
        { schema: estimateShape },
      );
      return { estimate: result, error: null };
    },
  }),

  duplicateFoodEntry: defineAction({
    description:
      "Copies an existing food entry onto a day, for quickly re-logging a food eaten before.",
    request: z.object({
      id: z.number().int().positive(),
      date: dateString,
      meal: mealEnum.optional(),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.foodEntries)
        .where(eq(schema.foodEntries.id, args.id))
        .limit(1);
      const row = rows[0];
      if (!row) throw new Error("That entry no longer exists.");
      const result = await db
        .insert(schema.foodEntries)
        .values({
          date: args.date,
          name: row.name,
          calories: row.calories,
          meal: args.meal ?? row.meal,
          note: row.note,
          proteinG: row.proteinG,
          carbsG: row.carbsG,
          sugarG: row.sugarG,
          fiberG: row.fiberG,
          saturatedFatG: row.saturatedFatG,
          unsaturatedFatG: row.unsaturatedFatG,
          sodiumMg: row.sodiumMg,
          // The photo stays with the original entry; deleting that entry
          // deletes its blob, so the copy does not reference it.
          imageBlobKey: null,
        })
        .returning({ id: schema.foodEntries.id });
      const inserted = result[0];
      if (!inserted) throw new Error("duplicateFoodEntry: insert returned no rows");
      ctx.invalidateQueries();
      return { id: inserted.id };
    },
  }),

  listStepEntries: defineAction({
    description: "Lists step entries logged for one day, oldest first.",
    request: z.object({ date: dateString }),
    response: z.object({ entries: z.array(stepEntryShape) }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.stepEntries)
        .where(eq(schema.stepEntries.date, args.date))
        .orderBy(asc(schema.stepEntries.id));
      return {
        entries: rows.map((row) => ({
          id: row.id,
          date: row.date,
          steps: row.steps,
          source: row.source,
          created_at: row.createdAt.toISOString(),
        })),
      };
    },
  }),

  addStepEntry: defineAction({
    description: "Adds a step count entry for a day, with an optional source note.",
    request: z.object({
      date: dateString,
      steps: z.number().int().min(1).max(200000),
      source: z.string().max(200).optional(),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const result = await db
        .insert(schema.stepEntries)
        .values({
          date: args.date,
          steps: args.steps,
          source: args.source ?? null,
        })
        .returning({ id: schema.stepEntries.id });
      const inserted = result[0];
      if (!inserted) throw new Error("addStepEntry: insert returned no rows");
      ctx.invalidateQueries();
      return { id: inserted.id };
    },
  }),

  deleteStepEntry: defineAction({
    description: "Deletes one step entry by id.",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args): Promise<{ ok: true }> {
      const db = ctx.db<typeof schema>();
      await db
        .delete(schema.stepEntries)
        .where(eq(schema.stepEntries.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  getHistory: defineAction({
    description:
      "Returns per-day calorie, step, and macro totals for every day on or after the given date, newest day first.",
    request: z.object({ since: dateString }),
    response: z.object({
      days: z.array(
        z.object({
          date: z.string(),
          calories: z.number(),
          steps: z.number(),
          foodCount: z.number(),
          proteinG: z.number(),
          carbsG: z.number(),
          fiberG: z.number(),
          sugarG: z.number(),
          saturatedFatG: z.number(),
          unsaturatedFatG: z.number(),
        }),
      ),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const food = await db
        .select()
        .from(schema.foodEntries)
        .where(gte(schema.foodEntries.date, args.since))
        .orderBy(desc(schema.foodEntries.date));
      const steps = await db
        .select()
        .from(schema.stepEntries)
        .where(gte(schema.stepEntries.date, args.since))
        .orderBy(desc(schema.stepEntries.date));
      type DayTotals = {
        calories: number;
        steps: number;
        foodCount: number;
        proteinG: number;
        carbsG: number;
        fiberG: number;
        sugarG: number;
        saturatedFatG: number;
        unsaturatedFatG: number;
      };
      const empty = (): DayTotals => ({
        calories: 0,
        steps: 0,
        foodCount: 0,
        proteinG: 0,
        carbsG: 0,
        fiberG: 0,
        sugarG: 0,
        saturatedFatG: 0,
        unsaturatedFatG: 0,
      });
      const byDate = new Map<string, DayTotals>();
      for (const row of food) {
        const cur = byDate.get(row.date) ?? empty();
        cur.calories += row.calories;
        cur.foodCount += 1;
        cur.proteinG += row.proteinG ?? 0;
        cur.carbsG += row.carbsG ?? 0;
        cur.fiberG += row.fiberG ?? 0;
        cur.sugarG += row.sugarG ?? 0;
        cur.saturatedFatG += row.saturatedFatG ?? 0;
        cur.unsaturatedFatG += row.unsaturatedFatG ?? 0;
        byDate.set(row.date, cur);
      }
      for (const row of steps) {
        const cur = byDate.get(row.date) ?? empty();
        cur.steps += row.steps;
        byDate.set(row.date, cur);
      }
      const days = [...byDate.entries()]
        .map(([date, v]) => ({ date, ...v }))
        .sort((a, b) => (a.date < b.date ? 1 : -1));
      return { days };
    },
  }),

  listLabReports: defineAction({
    description: "Lists uploaded blood work / lab reports, newest first, with extracted markers.",
    request: z.object({}),
    response: z.object({ reports: z.array(labReportShape) }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.labReports)
        .orderBy(desc(schema.labReports.id));
      return { reports: rows.map(labRowToShape) };
    },
  }),

  uploadLabReport: defineAction({
    description:
      "Uploads a blood work / lab report file (JPEG/PNG photo or screenshot, or PDF), stores it, and extracts its markers — for a PDF, from the text of every page.",
    request: z.object({
      dataBase64: z.string().min(1).max(25000000),
      mimeType: z.string().max(100),
      fileName: z.string().max(200).optional(),
    }),
    response: z.object({
      report: labReportShape.nullable(),
      error: z.string().nullable(),
    }),
    async handler(ctx, args) {
      const isImage = args.mimeType === "image/jpeg" || args.mimeType === "image/png";
      const isPdf = args.mimeType === "application/pdf";
      if (!isImage && !isPdf) {
        return {
          report: null,
          error: "That file type isn't supported — please use a JPEG/PNG photo or screenshot of your lab report, or a PDF.",
        };
      }
      const bytes = Buffer.from(args.dataBase64, "base64");
      if (bytes.length === 0 || bytes.length > 18000000) {
        return { report: null, error: "That file is empty or too large (max about 18 MB)." };
      }
      const ext = isPdf ? "pdf" : args.mimeType === "image/png" ? "png" : "jpg";
      const key = `lab-reports/${Date.now()}-${Math.random().toString(36).slice(2, 10)}.${ext}`;
      await ctx.blobs.put(key, bytes, { contentType: args.mimeType });
      const db = ctx.db<typeof schema>();

      if (isPdf) {
        let pdfText = "";
        let pageCount = 0;
        try {
          const extracted = await extractPdfText(new Uint8Array(bytes));
          pdfText = extracted.text;
          pageCount = extracted.pageCount;
        } catch {
          pdfText = "";
        }
        if (pdfText.trim().length < 40) {
          // No usable text layer: this PDF is scanned page images, which
          // text extraction cannot read. Save it for viewing and say so.
          const result = await db
            .insert(schema.labReports)
            .values({
              title: args.fileName ? `Lab report — ${args.fileName}` : "Lab report (PDF)",
              reportDate: null,
              blobKey: key,
              mimeType: args.mimeType,
              fileName: args.fileName ?? null,
              summary:
                "This PDF appears to be scanned page images with no readable text layer, so its values couldn't be pulled out automatically. Upload a photo or screenshot of its results pages instead, or paste the key values below — either way you can then build a meal plan from it.",
              markersJson: JSON.stringify([]),
              keyFindingsJson: JSON.stringify([]),
              concernsJson: JSON.stringify([]),
              goodResultsJson: JSON.stringify([]),
              needsAttentionJson: JSON.stringify([]),
              rawText: null,
            })
            .returning({ id: schema.labReports.id });
          const id = result[0]?.id;
          if (!id) throw new Error("uploadLabReport: insert returned no rows");
          const rows = await db.select().from(schema.labReports).where(eq(schema.labReports.id, id)).limit(1);
          ctx.invalidateQueries();
          return { report: rows[0] ? labRowToShape(rows[0]) : null, error: null };
        }
        const extraction = await extractLabFromText(
          ctx,
          pdfText.slice(0, 16000),
          `These are blood work / lab results read from all ${pageCount} page${pageCount === 1 ? "" : "s"} of a PDF lab report, in page order`,
        );
        if (!extraction) {
          return {
            report: null,
            error: "Couldn't pull results out of that PDF. Try again, or paste the key values instead.",
          };
        }
        const result = await db
          .insert(schema.labReports)
          .values({
            title: extraction.title,
            reportDate: extraction.reportDate,
            blobKey: key,
            mimeType: args.mimeType,
            fileName: args.fileName ?? null,
            summary: extraction.summary,
            markersJson: JSON.stringify(extraction.markers),
            keyFindingsJson: JSON.stringify(extraction.keyFindings),
            concernsJson: JSON.stringify(extraction.concerns),
            goodResultsJson: JSON.stringify(extraction.goodResults),
            needsAttentionJson: JSON.stringify(extraction.needsAttention),
            rawText: pdfText.slice(0, 20000),
          })
          .returning({ id: schema.labReports.id });
        const id = result[0]?.id;
        if (!id) throw new Error("uploadLabReport: insert returned no rows");
        const rows = await db.select().from(schema.labReports).where(eq(schema.labReports.id, id)).limit(1);
        ctx.invalidateQueries();
        return { report: rows[0] ? labRowToShape(rows[0]) : null, error: null };
      }

      const extraction = await ctx.inference.complete(
        [
          "Read this blood work / lab report photo or screenshot and extract its results for a health log.",
          LAB_EXTRACT_RULES,
        ].join("\n"),
        {
          schema: labExtractionShape,
          images: [
            {
              dataBase64: args.dataBase64,
              mimeType: args.mimeType === "image/png" ? "image/png" : "image/jpeg",
              caption: "Blood work / lab report to extract results from",
            },
          ],
        },
      );
      if (!extraction) {
        return {
          report: null,
          error: "Couldn't read that image. Try a clearer, straight-on photo or a screenshot of the results page.",
        };
      }
      const result = await db
        .insert(schema.labReports)
        .values({
          title: extraction.title,
          reportDate: extraction.reportDate,
          blobKey: key,
          mimeType: args.mimeType,
          fileName: args.fileName ?? null,
          summary: extraction.summary,
          markersJson: JSON.stringify(extraction.markers),
          keyFindingsJson: JSON.stringify(extraction.keyFindings),
          concernsJson: JSON.stringify(extraction.concerns),
          goodResultsJson: JSON.stringify(extraction.goodResults),
          needsAttentionJson: JSON.stringify(extraction.needsAttention),
          rawText: null,
        })
        .returning({ id: schema.labReports.id });
      const id = result[0]?.id;
      if (!id) throw new Error("uploadLabReport: insert returned no rows");
      const rows = await db.select().from(schema.labReports).where(eq(schema.labReports.id, id)).limit(1);
      ctx.invalidateQueries();
      return { report: rows[0] ? labRowToShape(rows[0]) : null, error: null };
    },
  }),

  createLabReportFromText: defineAction({
    description:
      "Creates a lab report from lab values the user pastes or types as text, extracting structured markers from them.",
    request: z.object({
      text: z.string().trim().min(10).max(8000),
    }),
    response: z.object({
      report: labReportShape.nullable(),
      error: z.string().nullable(),
    }),
    async handler(ctx, args) {
      const extraction = await extractLabFromText(
        ctx,
        args.text,
        "These are blood work / lab results provided as text",
      );
      if (!extraction) {
        return {
          report: null,
          error: "Couldn't make sense of that text. Include test names and values, e.g. 'Total cholesterol 212 mg/dL, LDL 148, ApoB 118'.",
        };
      }
      const db = ctx.db<typeof schema>();
      const result = await db
        .insert(schema.labReports)
        .values({
          title: extraction.title,
          reportDate: extraction.reportDate,
          blobKey: null,
          mimeType: null,
          fileName: null,
          summary: extraction.summary,
          markersJson: JSON.stringify(extraction.markers),
          keyFindingsJson: JSON.stringify(extraction.keyFindings),
          concernsJson: JSON.stringify(extraction.concerns),
          goodResultsJson: JSON.stringify(extraction.goodResults),
          needsAttentionJson: JSON.stringify(extraction.needsAttention),
          rawText: args.text,
        })
        .returning({ id: schema.labReports.id });
      const id = result[0]?.id;
      if (!id) throw new Error("createLabReportFromText: insert returned no rows");
      const rows = await db.select().from(schema.labReports).where(eq(schema.labReports.id, id)).limit(1);
      ctx.invalidateQueries();
      return { report: rows[0] ? labRowToShape(rows[0]) : null, error: null };
    },
  }),

  getLabReportFileUrl: defineAction({
    description: "Returns a viewable URL for an uploaded lab report file.",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ url: z.string().nullable(), mimeType: z.string().nullable() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.labReports)
        .where(eq(schema.labReports.id, args.id))
        .limit(1);
      const row = rows[0];
      if (!row?.blobKey) return { url: null, mimeType: row?.mimeType ?? null };
      const url = await ctx.blobs.getUrl(row.blobKey);
      return { url, mimeType: row.mimeType };
    },
  }),

  rereadLabReportPdf: defineAction({
    description:
      "Re-reads an already-saved lab report PDF (the client sends the stored file's bytes) across all its pages and fills in the report's extracted results in place.",
    request: z.object({
      id: z.number().int().positive(),
      dataBase64: z.string().min(1).max(25000000),
    }),
    response: z.object({
      report: labReportShape.nullable(),
      error: z.string().nullable(),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.labReports)
        .where(eq(schema.labReports.id, args.id))
        .limit(1);
      const row = rows[0];
      if (!row) return { report: null, error: "That lab report no longer exists." };
      if (row.mimeType !== "application/pdf") {
        return { report: labRowToShape(row), error: "Only PDF reports can be re-read this way." };
      }
      const bytes = Buffer.from(args.dataBase64, "base64");
      let pdfText = "";
      let pageCount = 0;
      try {
        const extracted = await extractPdfText(new Uint8Array(bytes));
        pdfText = extracted.text;
        pageCount = extracted.pageCount;
      } catch {
        pdfText = "";
      }
      if (pdfText.trim().length < 40) {
        return {
          report: labRowToShape(row),
          error:
            "This PDF has no readable text — it looks like scanned page images. Upload a photo or screenshot of its results pages instead, and those will be read automatically.",
        };
      }
      const extraction = await extractLabFromText(
        ctx,
        pdfText.slice(0, 16000),
        `These are blood work / lab results read from all ${pageCount} page${pageCount === 1 ? "" : "s"} of a PDF lab report, in page order`,
      );
      if (!extraction) {
        return {
          report: labRowToShape(row),
          error: "Couldn't pull results out of that PDF. Try again, or paste the key values instead.",
        };
      }
      await db
        .update(schema.labReports)
        .set({
          title: extraction.title,
          reportDate: extraction.reportDate,
          summary: extraction.summary,
          markersJson: JSON.stringify(extraction.markers),
          keyFindingsJson: JSON.stringify(extraction.keyFindings),
          concernsJson: JSON.stringify(extraction.concerns),
          goodResultsJson: JSON.stringify(extraction.goodResults),
          needsAttentionJson: JSON.stringify(extraction.needsAttention),
          rawText: pdfText.slice(0, 20000),
        })
        .where(eq(schema.labReports.id, args.id));
      const updated = await db
        .select()
        .from(schema.labReports)
        .where(eq(schema.labReports.id, args.id))
        .limit(1);
      ctx.invalidateQueries();
      return { report: updated[0] ? labRowToShape(updated[0]) : null, error: null };
    },
  }),

  deleteLabReport: defineAction({
    description: "Deletes one lab report and its stored file. Meal plans made from it are kept.",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args): Promise<{ ok: true }> {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.labReports)
        .where(eq(schema.labReports.id, args.id))
        .limit(1);
      const row = rows[0];
      if (row?.blobKey) {
        await ctx.blobs.delete(row.blobKey).catch(() => undefined);
      }
      await db.delete(schema.labReports).where(eq(schema.labReports.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  listMealPlans: defineAction({
    description: "Lists generated meal plans, newest first.",
    request: z.object({}),
    response: z.object({ plans: z.array(mealPlanShape) }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.mealPlans)
        .orderBy(desc(schema.mealPlans.id));
      return { plans: rows.map(mealPlanRowToShape) };
    },
  }),

  generateMealPlan: defineAction({
    description:
      "Generates a 7-day meal plan from a lab report. The caller must have already asked the user for their veg or non-veg preference and passes it in.",
    request: z.object({
      labReportId: z.number().int().positive(),
      dietPreference: z.enum(["veg", "nonveg"]),
      notes: z.string().max(300).optional(),
    }),
    response: z.object({
      plan: mealPlanShape.nullable(),
      error: z.string().nullable(),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.labReports)
        .where(eq(schema.labReports.id, args.labReportId))
        .limit(1);
      const lab = rows[0];
      if (!lab) return { plan: null, error: "That lab report no longer exists." };
      const markers = parseJsonArray<z.infer<typeof labMarkerShape>>(lab.markersJson, []);
      const findings = parseJsonArray<string>(lab.keyFindingsJson, []);
      const concerns = parseJsonArray<string>(lab.concernsJson, []);
      if (markers.length === 0) {
        return {
          plan: null,
          error: "This report has no readable results yet — add its values first (upload a screenshot or paste the results), then generate the plan.",
        };
      }
      const goals = await loadGoals(ctx);
      const dietText =
        args.dietPreference === "veg"
          ? "strictly vegetarian: no meat, no fish, no seafood. Eggs and dairy are allowed unless a meal says otherwise; lean on lentils, beans, chickpeas, tofu, paneer, Greek yogurt, nuts and seeds for protein."
          : "non-vegetarian: include fish, chicken, eggs and other lean proteins, favoring fatty fish and lean poultry over red and processed meats, especially where cholesterol or ApoB is a concern.";
      const markerText = markers
        .map(
          (m) =>
            `${m.name}: ${m.value}${m.unit ? ` ${m.unit}` : ""}${m.referenceRange ? ` (ref ${m.referenceRange})` : ""} — ${m.flag}`,
        )
        .join("; ");
      const content = await ctx.inference.complete(
        [
          "Create a practical 7-day meal plan for one person, based on their blood work below. They track calories and macros in a health app, and they care about cholesterol health (including ApoB).",
          `Diet preference (already chosen by the person — follow it exactly): ${dietText}`,
          `Their daily calorie goal in the app is about ${goals.calorieGoal} kcal; aim each day's total near it (within ~10%).`,
          `Lab report: ${lab.title}${lab.reportDate ? ` (${lab.reportDate})` : ""}. Summary: ${lab.summary ?? "not provided"}`,
          markers.length > 0 ? `Markers: ${markerText}` : "Markers: none extracted; base the plan on the summary and findings.",
          findings.length > 0 ? `Key findings: ${findings.join("; ")}` : "",
          concerns.length > 0 ? `Concerns to address through food choices: ${concerns.join("; ")}` : "",
          args.notes?.trim() ? `The person adds: ${args.notes.trim()}` : "",
          "Rules for the plan:",
          "1. Exactly 7 days, labelled 'Day 1' through 'Day 7'. Each day has breakfast, lunch, dinner and one snack, each with a short name, a one-sentence description (main ingredients and cooking style), and estimated calories. totalCalories is the sum of the four meals.",
          "2. Tailor choices to the labs: where LDL cholesterol, ApoB or triglycerides are high, emphasize soluble fiber (oats, beans, lentils), unsaturated fats (olive oil, nuts, fatty fish if non-veg), plant sterol sources and vegetables, and keep saturated fat low — dailyTargets.saturatedFatMaxG should reflect a cholesterol-conscious target (around 13 g or less). Where blood sugar markers are high, favor high-fiber, lower-glycemic carbs. Where vitamin D, B12 or iron are low, include good food sources of them within the diet preference. Do not claim the plan treats or cures anything.",
          "3. Keep meals realistic and varied — home-style cooking a person in the US can actually make or buy, with some Indian dishes welcome (dal, sabzi, roti) alongside salads, soups, grains and bowls. Avoid repeating the same main dish on consecutive days.",
          "4. dailyTargets: sensible daily targets derived from the labs and the calorie goal; use null only where a target makes no sense.",
          "5. focusAreas: 3-5 short bullets tying plan choices back to specific lab results (name the marker). groceryList: the week's core shopping list, grouped simply as plain item names. lifestyleTips: brief non-food tips that pair with the labs (walking after meals, sleep, re-check timing) without giving medical advice. cautions: include a clear note that this is general nutrition information, not medical advice, and to discuss out-of-range results and any medication questions with their clinician.",
        ]
          .filter(Boolean)
          .join("\n"),
        { schema: mealPlanContentShape, timeout_secs: 240 },
      );
      if (!content) {
        return { plan: null, error: "Couldn't generate a plan this time. Please try again." };
      }
      const result = await db
        .insert(schema.mealPlans)
        .values({
          labReportId: lab.id,
          dietPreference: args.dietPreference,
          title: content.title,
          summary: content.summary,
          planJson: JSON.stringify(content),
        })
        .returning({ id: schema.mealPlans.id });
      const id = result[0]?.id;
      if (!id) throw new Error("generateMealPlan: insert returned no rows");
      const saved = await db.select().from(schema.mealPlans).where(eq(schema.mealPlans.id, id)).limit(1);
      ctx.invalidateQueries();
      return { plan: saved[0] ? mealPlanRowToShape(saved[0]) : null, error: null };
    },
  }),

  deleteMealPlan: defineAction({
    description: "Deletes one generated meal plan by id.",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args): Promise<{ ok: true }> {
      const db = ctx.db<typeof schema>();
      await db.delete(schema.mealPlans).where(eq(schema.mealPlans.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),
} satisfies ActionsModule;
